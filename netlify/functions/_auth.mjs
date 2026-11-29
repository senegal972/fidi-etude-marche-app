// Authentification FIDI — JWT maison (HMAC-SHA256) + scrypt, utilisateurs stockés
// dans la base Notion « Utilisateurs FIDI » (source de vérité, une info = un champ).
//
// Env requis : JWT_SECRET (signature des jetons), NOTION_TOKEN (accès base users).
// Le péage s'active via PAYWALL_ENABLED=true ; tant que false, accès libre.

import crypto from "node:crypto";
import {
  DB, jsonResp, queryDatabase, updatePage, createPage,
  P, readText, readNumber, readSelect, readCheckbox,
} from "./_notion.mjs";

export const DEFAULT_QUOTA = 2; // essais de recherche avant édition, pour un utilisateur standard

const JWT_TTL = 60 * 60 * 24 * 7; // 7 jours
const COOKIE = "fidi_session";

export function paywallOn() {
  return String(process.env.PAYWALL_ENABLED || "").toLowerCase() === "true";
}
// Connexion obligatoire pour accéder à l'app/aux services. Implicite si le péage
// est actif ; sinon pilotée par LOGIN_REQUIRED (connexion sans facturation).
export function loginRequired() {
  return paywallOn() || String(process.env.LOGIN_REQUIRED || "").toLowerCase() === "true";
}
export function startCredits() {
  const n = parseInt(process.env.START_CREDITS); return Number.isFinite(n) ? n : 3;
}
export function costEtude() {
  const n = parseInt(process.env.COST_ETUDE); return Number.isFinite(n) ? n : 1;
}
function secret() { return process.env.JWT_SECRET || ""; }

// ─── base64url ────────────────────────────────────────────────────────────────
const b64u  = (buf) => Buffer.from(buf).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const b64ud = (s) => Buffer.from(s.replace(/-/g, "+").replace(/_/g, "/"), "base64");

// ─── JWT HMAC-SHA256 ──────────────────────────────────────────────────────────
export function signJWT(payload, ttl = JWT_TTL) {
  const header = { alg: "HS256", typ: "JWT" };
  const now = Math.floor(Date.now() / 1000);
  const body = { ...payload, iat: now, exp: now + ttl };
  const head = b64u(JSON.stringify(header)) + "." + b64u(JSON.stringify(body));
  const sig = b64u(crypto.createHmac("sha256", secret()).update(head).digest());
  return head + "." + sig;
}

export function verifyJWT(token) {
  if (!token || !secret()) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const head = parts[0] + "." + parts[1];
  const expected = b64u(crypto.createHmac("sha256", secret()).update(head).digest());
  const a = Buffer.from(parts[2]); const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  let body; try { body = JSON.parse(b64ud(parts[1]).toString()); } catch { return null; }
  if (!body.exp || body.exp < Math.floor(Date.now() / 1000)) return null;
  return body;
}

// ─── Mots de passe (scrypt) ───────────────────────────────────────────────────
export function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const dk = crypto.scryptSync(String(pw), salt, 64);
  return `scrypt$${salt.toString("hex")}$${dk.toString("hex")}`;
}
export function verifyPassword(pw, stored) {
  if (!stored || !stored.startsWith("scrypt$")) return false;
  const [, saltHex, hashHex] = stored.split("$");
  if (!saltHex || !hashHex) return false;
  const dk = crypto.scryptSync(String(pw), Buffer.from(saltHex, "hex"), 64);
  const a = Buffer.from(hashHex, "hex");
  return a.length === dk.length && crypto.timingSafeEqual(a, dk);
}

// ─── Utilisateurs (Notion) ────────────────────────────────────────────────────
export function userFromPage(page) {
  const p = page.properties || {};
  return {
    id:         page.id,
    email:      readText(p["Email"]).toLowerCase(),
    nom:        readText(p["Nom"]),
    role:       readSelect(p["Rôle"]) || "Collaborateur",
    statut:     readSelect(p["Statut"]) || "Actif",
    credits:    readNumber(p["Crédits"]) ?? 0,
    hash:       readText(p["Mot de passe"]),
    illimite:   readCheckbox(p["Illimité"]),
    quota:      readNumber(p["Quota recherches"]) ?? DEFAULT_QUOTA,
    recherches: readNumber(p["Recherches utilisées"]) ?? 0,
    derniereRef: readText(p["Dernière réf éditée"]),
    expire:     (p["Expire le"] && p["Expire le"].date && p["Expire le"].date.start) || "",
    fonctions:  lireFonctions(readText(p[PROP_FONCTIONS])),
    public:     /^public$/i.test(readSelect(p["Écosystème"]) || ""),
  };
}

// ── Fonctions déléguées (administrateur secondaire) ─────────────────────────────────────────────────────────────
// Le super-administrateur confie à un compte une ou deux rubriques qu'il est seul à avoir : « comptes » (gestion limitée des comptes)
// et « facturation » (suivi des factures). Propriété Notion « Fonctions déléguées » (texte : clés séparées par des virgules).
// Statistiques, assistance, profils & modules, grilles de tarifs ne se délèguent pas.
export const FONCTIONS = ["comptes", "facturation"];
export const PROP_FONCTIONS = "Fonctions déléguées";
export function lireFonctions(v) {
  const liste = Array.isArray(v) ? v : String(v || "").split(/[\s,;]+/);
  return FONCTIONS.filter((f) => liste.some((x) => String(x).trim().toLowerCase() === f));
}
// found = résultat de currentUser(). L'administrateur a toutes les fonctions ; un autre compte, celles qu'on lui a confiées —
// jamais un compte désactivé, ni un client de l'écosystème public.
export function aFonction(found, fonction) {
  const u = found && found.user;
  if (!u || !FONCTIONS.includes(fonction)) return false;
  if (u.role === "Administrateur") return true;
  if (u.statut === "Désactivé" || u.public) return false;
  return Array.isArray(u.fonctions) && u.fonctions.includes(fonction);
}

// Compte éphémère expiré : rôle « Éphémère » dont la date « Expire le » est dépassée
// (fin de journée). Un tel compte est traité comme désactivé (accès coupé).
export function isExpired(user) {
  if (!user || user.role !== "Éphémère" || !user.expire) return false;
  const end = new Date(String(user.expire) + "T23:59:59");
  return isFinite(end.getTime()) && end.getTime() < Date.now();
}

// Accès illimité : administrateurs + comptes marqués « Illimité » (partenaires).
export function isUnlimited(user) {
  return !!user && (user.role === "Administrateur" || user.illimite);
}

// Compteur d'essais de recherche (cycle courant).
export function setSearches(pageId, n) {
  return updatePage(pageId, { "Recherches utilisées": P.number(Math.max(0, n)) });
}

export async function findUserByEmail(email) {
  const data = await queryDatabase(DB.users, {
    filter: { property: "Email", title: { equals: String(email).trim().toLowerCase() } },
    page_size: 1,
  });
  const page = data.results?.[0];
  return page ? { page, user: userFromPage(page) } : null;
}

export async function setCredits(pageId, value) {
  return updatePage(pageId, { "Crédits": P.number(Math.max(0, value)) });
}

export async function touchLastLogin(pageId) {
  return updatePage(pageId, { "Dernière connexion": P.date(new Date().toISOString()) });
}

export async function createUser({ email, nom, password, role = "Collaborateur", credits = startCredits(), quota = DEFAULT_QUOTA, illimite = false }) {
  return createPage(DB.users, {
    "Email":            P.title(String(email).trim().toLowerCase()),
    "Nom":              P.text(nom || ""),
    "Mot de passe":     P.text(hashPassword(password)),
    "Rôle":             P.select(role),
    "Statut":           P.select("Actif"),
    "Crédits":          P.number(credits),
    "Quota recherches": P.number(quota),
    "Recherches utilisées": P.number(0),
    "Illimité":         P.checkbox(!!illimite),
  });
}

export async function setPassword(pageId, newPassword) {
  const { updatePage } = await import("./_notion.mjs");
  return updatePage(pageId, { "Mot de passe": P.text(hashPassword(newPassword)) });
}

// ─── Cookies / requête ────────────────────────────────────────────────────────
export function sessionCookie(token) {
  return `${COOKIE}=${token}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${JWT_TTL}`;
}
export function clearCookie() {
  return `${COOKIE}=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0`;
}
function readToken(event) {
  const h = event.headers || {};
  const auth = h.authorization || h.Authorization || "";
  if (auth.startsWith("Bearer ")) return auth.slice(7).trim();
  const cookie = h.cookie || h.Cookie || "";
  const m = cookie.match(new RegExp("(?:^|; )" + COOKIE + "=([^;]+)"));
  return m ? decodeURIComponent(m[1]) : null;
}

// Renvoie le payload JWT vérifié, ou null.
export function authPayload(event) {
  return verifyJWT(readToken(event));
}

// Charge l'utilisateur à jour depuis Notion (solde frais). null si absent/désactivé.
export async function currentUser(event) {
  const pl = authPayload(event);
  if (!pl || !pl.email) return null;
  // Un jeton émis pour un autre usage (lien « mot de passe oublié », invitation) n'ouvre jamais de session.
  if (pl.purpose) return null;
  const found = await findUserByEmail(pl.email);
  if (!found || found.user.statut !== "Actif" || isExpired(found.user)) return null;
  // Session liée au mot de passe : dès qu'il change (par l'utilisateur, l'administrateur ou « mot de passe oublié »),
  // les sessions ouvertes ailleurs cessent d'être valables. Les jetons sans « pv » (antérieurs à la 1.35.1) restent admis.
  if (pl.pv && pl.pv !== empreinteMdp(found.user.hash)) return null;
  return found;
}

// Empreinte courte du mot de passe haché (ne permet pas de le retrouver) : sert à lier une session au mot de passe.
export function empreinteMdp(hash) {
  return crypto.createHash("sha256").update(String(hash || "")).digest("hex").slice(0, 16);
}

export const AUTH_HEADERS = {
  "Content-Type": "application/json; charset=utf-8",
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Credentials": "true",
};
export function authResp(status, body, extraHeaders = {}) {
  return { statusCode: status, headers: { ...AUTH_HEADERS, ...extraHeaders }, body: JSON.stringify(body) };
}

export { jsonResp };

// Garde commune des routes qui lisent ou écrivent des dossiers : { found } ou { refus } (401/503).
// Sans JWT_SECRET, aucun jeton n'est valide : la route reste fermée.
export async function sessionRequise(event) {
  try {
    const found = await currentUser(event);
    return found ? { found } : { refus: authResp(401, { error: "Connexion requise.", need_auth: true }) };
  } catch (e) {
    return { refus: authResp(503, { error: "Comptes indisponibles" }) };
  }
}
