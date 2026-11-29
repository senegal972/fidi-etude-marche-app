// Netlify Function — Console admin (comptes). POST /api/admin/users { action, ... }
// Réservé au rôle Administrateur.
import { DB, queryDatabase, updatePage, archivePage, ensureProperty, P, hasToken } from "./_notion.mjs";

// Lit un champ Réseau qu'il soit stocké en rich_text (nouveau) ou select (ancien).
function readReseau(props) {
  const p = props["Réseau"];
  if (!p) return "";
  if (Array.isArray(p.rich_text)) return p.rich_text.map((t) => t.plain_text || "").join("");
  if (p.select) return p.select.name || "";
  return "";
}
import { authResp, currentUser, createUser, setCredits, userFromPage, aFonction, lireFonctions, PROP_FONCTIONS } from "./_auth.mjs";
import { envoyerBienvenue } from "./_bienvenue.mjs";
import { identiteCompte } from "./_identite.mjs";
import { lirePartage, assainirPartage, compteDePage, chargerComptes, lireEcosysteme, LIBELLE_ECOSYSTEME } from "./_documents.mjs";
import { ecrirePartage } from "./documents.mjs";

// Mot de passe fort auto-généré : 16 chars mixed (majuscules + minuscules + chiffres + symboles)
// avec au moins 1 de chaque catégorie garanti. Style Chrome/Google auto-generate.
function genPassword() {
  const upper = "ABCDEFGHJKLMNPQRSTUVWXYZ"; // I/O exclus (ambigus)
  const lower = "abcdefghijkmnpqrstuvwxyz"; // l/o exclus
  const digit = "23456789";                  // 0/1 exclus
  const symbol = "!@#$%&*+-=?";
  const all = upper + lower + digit + symbol;
  const rand = (s) => s[Math.floor(Math.random() * s.length)];
  let pw = [rand(upper), rand(lower), rand(digit), rand(symbol)];
  for (let i = 0; i < 12; i++) pw.push(rand(all));
  // Shuffle Fisher-Yates
  for (let i = pw.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pw[i], pw[j]] = [pw[j], pw[i]];
  }
  return pw.join("");
}

// Super-admin : seul le compte désigné par la variable Netlify SUPER_ADMIN_EMAIL peut supprimer, promouvoir
// Administrateur, changer les réseaux. Les autres Administrateurs peuvent gérer crédits/statut.
// Aucune adresse dans le code (dépôt public) : sans la variable, personne n'a ces droits.
const SUPER_ADMIN_EMAIL = String(process.env.SUPER_ADMIN_EMAIL || "").trim().toLowerCase();
function isSuperAdmin(email) { return !!SUPER_ADMIN_EMAIL && String(email || "").trim().toLowerCase() === SUPER_ADMIN_EMAIL; }

// Gestion des comptes déléguée : ce qu'un délégué peut demander, et les seuls champs qu'il peut poser (pur, testé).
export const ACTIONS_DELEGUE = ["list", "create", "update_account", "set_status", "set_nom", "set_reseau", "bienvenue", "reset_password"];
const CHAMPS_DELEGUE = {
  create: ["email", "nom", "password", "role", "reseau", "partage", "sans_email"],
  update_account: ["email", "nom", "statut", "reseau", "partage", "partage_avec"],
  set_status: ["email", "statut"], set_nom: ["email", "nom"], set_reseau: ["email", "reseau"], bienvenue: ["email"], reset_password: ["email"], list: [],
};
export function assainirPourDelegue(action, corps) {
  const garde = { action };
  for (const k of CHAMPS_DELEGUE[action] || []) if (corps && corps[k] !== undefined) garde[k] = corps[k];
  // Ni administrateur, ni crédits, ni accès illimité, ni grille, ni écosystème, ni profil : un compte collaborateur ou de test, aux valeurs par défaut.
  if (action === "create") garde.role = garde.role === "Test" ? "Test" : "Collaborateur";
  return garde;
}
// Un délégué n'agit pas sur ces comptes.
export function intouchablePourDelegue(cible, moi) {
  return !cible || cible.role === "Administrateur" || (cible.fonctions || []).length > 0 || !!cible.public || cible.email === String(moi || "").toLowerCase();
}

export const handler = async (event) => {
  if (event.httpMethod === "OPTIONS") return authResp(200, {});
  if (event.httpMethod !== "POST") return authResp(405, { error: "POST requis" });
  if (!process.env.JWT_SECRET) return authResp(503, { error: "Authentification non configurée." });
  if (!hasToken()) return authResp(503, { error: "Notion non configuré." });

  const me = await currentUser(event);
  if (!me) return authResp(401, { error: "Connexion requise." });
  // Administrateur, ou compte à qui le super-administrateur a confié la gestion des comptes (aFonction). Le délégué n'a qu'une partie
  // des actions, sur des champs limités, et jamais sur un administrateur, un autre délégué, un client public ni lui-même.
  const admin = me.user.role === "Administrateur";
  const delegue = !admin && aFonction(me, "comptes");
  if (!admin && !delegue) return authResp(403, { error: "Réservé aux administrateurs." });

  let b; try { b = JSON.parse(event.body || "{}"); } catch { return authResp(400, { error: "Corps JSON invalide" }); }
  const action = String(b.action || "").toLowerCase();
  if (delegue) {
    if (!ACTIONS_DELEGUE.includes(action)) return authResp(403, { error: "Cette action est réservée à l'administrateur." });
    b = assainirPourDelegue(action, b);
  }

  try {
    if (action === "list") {
      const data = await queryDatabase(DB.users, { page_size: 100 });
      const users = (data.results || []).map((pg) => {
        const u = userFromPage(pg);
        const props = pg.properties || {};
        // Champs additionnels : Réseau, Grille tarifaire, facturation FIDI (facultatifs)
        const reseau = readReseau(props);
        const tarifGroup = props["Grille tarifaire"]?.select?.name || "";
        const fidiEncaisse = !!(props["FIDI encaisse"]?.checkbox);
        const commission = props["Commission FIDI %"]?.number ?? 25;
        const expire = props["Expire le"]?.date?.start || "";
        const template = props["Template"]?.select?.name || "";
        return { email: u.email, nom: u.nom, role: u.role, statut: u.statut, credits: u.credits,
                 illimite: u.illimite, quota: u.quota, recherches: u.recherches,
                 reseau, tarifGroup, fidi_encaisse: fidiEncaisse, commission, expire, template,
                 partage: lirePartage(props).mode, partage_avec: lirePartage(props).avec, ecosysteme: lireEcosysteme(props), fonctions: u.fonctions || [] };
      });
      // L'adresse du super-administrateur n'est donnée qu'aux administrateurs.
      return authResp(200, { ok: true, users, super_admin: admin ? SUPER_ADMIN_EMAIL : "", me: me.user.email, delegue, peut_deleguer: isSuperAdmin(me.user.email) });
    }

    // Les autres actions ciblent un utilisateur par e-mail.
    const email = String(b.email || "").trim().toLowerCase();
    if (!email) return authResp(400, { error: "email requis" });

    if (action === "create") {
      const existing = await queryDatabase(DB.users, {
        filter: { property: "Email", title: { equals: email } }, page_size: 1,
      });
      if (existing.results?.length) return authResp(409, { error: "Un compte existe déjà pour cet e-mail." });
      // Rôle Administrateur : réservé super-admin. Rôle Test : compte jetable.
      const wantsAdmin = b.role === "Administrateur";
      if (wantsAdmin && !isSuperAdmin(me.user.email)) return authResp(403, { error: "Seul le super-admin peut créer un compte Administrateur." });
      const password = b.password ? String(b.password) : genPassword();
      const role = wantsAdmin ? "Administrateur"
        : (b.role === "Test" ? "Test" : (b.role === "Éphémère" ? "Éphémère" : "Collaborateur"));
      // Champ vide ou absent → valeur par défaut (crédits de départ, 2 essais). Number("") vaut 0 : un champ vide créait un compte à 0 essai.
      const nombre = (v) => (v === "" || v == null || !Number.isFinite(+v) || +v < 0 ? undefined : Math.floor(+v));
      const credits = nombre(b.credits);
      const quota = nombre(b.quota);
      const createdPage = await createUser({ email, nom: b.nom || "", password, role,
        ...(credits != null ? { credits } : {}), ...(quota != null ? { quota } : {}), illimite: !!b.illimite });
      // Champs additionnels post-création (Réseau, Grille tarifaire, Expiration) si fournis
      const extra = {};
      if (b.reseau) { await ensureProperty(DB.users, "Réseau", { rich_text: {} }); extra["Réseau"] = P.text(String(b.reseau).slice(0, 100)); }
      if (b.tarifGroup) { await ensureProperty(DB.users, "Grille tarifaire", { select: {} }); extra["Grille tarifaire"] = P.select(String(b.tarifGroup).slice(0, 100)); }
      if (b.expire) { await ensureProperty(DB.users, "Expire le", { date: {} }); extra["Expire le"] = P.date(String(b.expire)); }
      if (Object.keys(extra).length && createdPage?.id) {
        try { await updatePage(createdPage.id, extra); } catch {}
      }
      // Écosystème : « public » = client qui a acheté une prestation (l'administrateur n'accède pas à ses données) ; sinon cercle interne.
      if (createdPage?.id && b.ecosysteme === "public") {
        await ensureProperty(DB.users, "Écosystème", { select: {} });
        await updatePage(createdPage.id, { "Écosystème": P.select(LIBELLE_ECOSYSTEME.public) });
      }
      // Confidentialité des documents : l'administrateur fixe dès la création qui verra les documents du compte (privé par défaut).
      if (createdPage?.id && (b.partage === "groupe" || b.partage === "prive")) {
        try { if (b.partage === "prive" || b.reseau) await ecrirePartage(createdPage.id, { mode: b.partage, avec: [] }); } catch {}
      }
      // E-mail de bienvenue (lien de l'application, installation, choix du mot de passe). Jamais bloquant ; pas pour un compte de test.
      let bienvenue = "non_envoye";
      if (role !== "Test" && b.sans_email !== true) {
        let hash = ""; try { hash = userFromPage(createdPage).hash || ""; } catch {}
        if (!hash) { // la page rendue à la création ne porte pas toujours ses propriétés : relecture
          try { const r = await queryDatabase(DB.users, { filter: { property: "Email", title: { equals: email } }, page_size: 1 }); hash = userFromPage(r.results[0]).hash || ""; } catch {}
        }
        bienvenue = await envoyerBienvenue({ event, email, nom: b.nom || "", hash, choisirMotDePasse: true, copie: me.user.email, identite: await identiteCompte(event, me) });
      }
      return authResp(200, { ok: true, created: email, temp_password: b.password ? undefined : password, email_bienvenue: bienvenue });
    }

    // Recherche de la page cible pour les mises à jour.
    const found = await queryDatabase(DB.users, {
      filter: { property: "Email", title: { equals: email } }, page_size: 1,
    });
    const page = found.results?.[0];
    if (!page) return authResp(404, { error: "Utilisateur introuvable." });
    if (delegue && intouchablePourDelegue(userFromPage(page), me.user.email)) return authResp(403, { error: "Ce compte ne se modifie que par l'administrateur." });

    // Fonctions déléguées : seul le super-administrateur en confie ou en retire, jamais à un administrateur ni à un client public.
    if (action === "set_fonctions") {
      if (!isSuperAdmin(me.user.email)) return authResp(403, { error: "Seul le super-administrateur confie des fonctions." });
      const cible = userFromPage(page), fonctions = lireFonctions(b.fonctions);
      if (fonctions.length && cible.role === "Administrateur") return authResp(400, { error: "Un administrateur a déjà toutes les fonctions." });
      if (fonctions.length && cible.public) return authResp(400, { error: "Un client de l'écosystème public ne peut pas recevoir de fonctions." });
      await ensureProperty(DB.users, PROP_FONCTIONS, { rich_text: {} });
      await updatePage(page.id, { [PROP_FONCTIONS]: P.text(fonctions.join(", ")) });
      return authResp(200, { ok: true, email, fonctions });
    }

    // ── Mise à jour GLOBALE d'une fiche compte en un seul appel (bouton « Modifier ») ──
    if (action === "update_account") {
      const patch = {};
      if (b.nom != null) patch["Nom"] = P.text(String(b.nom).slice(0, 200));
      if (b.role != null) {
        if (email === me.user.email) return authResp(400, { error: "Vous ne pouvez pas modifier votre propre rôle." });
        var r = b.role;
        if (r === "Administrateur" && !isSuperAdmin(me.user.email)) return authResp(403, { error: "Seul le super-admin peut promouvoir Administrateur." });
        if (["Collaborateur", "Administrateur", "Test", "Éphémère"].indexOf(r) < 0) r = "Collaborateur";
        patch["Rôle"] = P.select(r);
      }
      if (b.statut != null) {
        if (email === me.user.email) return authResp(400, { error: "Vous ne pouvez pas modifier votre propre statut." });
        patch["Statut"] = P.select(b.statut === "Désactivé" ? "Désactivé" : "Actif");
      }
      if (b.credits != null && b.credits !== "") { const v = parseInt(b.credits); if (Number.isFinite(v)) patch["Crédits"] = P.number(Math.max(0, v)); }
      if (b.illimite != null) patch["Illimité"] = P.checkbox(!!b.illimite);
      if (b.quota != null && b.quota !== "") { const q = parseInt(b.quota); if (Number.isFinite(q) && q >= 0) patch["Quota recherches"] = P.number(q); }
      if (b.reseau != null) { await ensureProperty(DB.users, "Réseau", { rich_text: {} }); patch["Réseau"] = P.text(String(b.reseau).slice(0, 100)); }
      // Écosystème du compte (interne = cercle de l'administrateur ; public = client, données inaccessibles à l'administrateur).
      if (b.ecosysteme != null) {
        if (email === me.user.email && b.ecosysteme === "public") return authResp(400, { error: "Le compte administrateur reste dans l'écosystème interne." });
        await ensureProperty(DB.users, "Écosystème", { select: {} });
        patch["Écosystème"] = P.select(LIBELLE_ECOSYSTEME[b.ecosysteme === "public" ? "public" : "interne"]);
      }
      // Confidentialité des documents du compte : privé, groupe, ou personnes choisies du même groupe (_documents.mjs).
      if (b.partage != null) {
        const cible = compteDePage(page);
        if (b.ecosysteme != null) cible.ecosysteme = b.ecosysteme === "public" ? "public" : "interne";
        if (b.reseau != null) cible.groupe = String(b.reseau).trim();
        const r = assainirPartage(cible, { mode: b.partage, avec: Array.isArray(b.partage_avec) ? b.partage_avec : String(b.partage_avec || "").split(/[\s,;]+/).filter(Boolean) }, await chargerComptes());
        if (!r.ok) return authResp(400, { error: r.erreur });
        await ecrirePartage(page.id, r.valeur);
      }
      if (b.tarifGroup != null) {
        await ensureProperty(DB.users, "Grille tarifaire", { select: {} });
        patch["Grille tarifaire"] = b.tarifGroup ? P.select(String(b.tarifGroup).slice(0, 100)) : { select: null };
      }
      if (b.template != null) {
        await ensureProperty(DB.users, "Template", { select: {} });
        patch["Template"] = b.template ? P.select(String(b.template).slice(0, 100)) : { select: null };
      }
      if (b.fidi_encaisse != null || b.commission != null) {
        await ensureProperty(DB.users, "FIDI encaisse", { checkbox: {} });
        await ensureProperty(DB.users, "Commission FIDI %", { number: {} });
        if (b.fidi_encaisse != null) patch["FIDI encaisse"] = P.checkbox(!!b.fidi_encaisse);
        if (b.commission != null && b.commission !== "") { const pct = parseFloat(b.commission); if (Number.isFinite(pct) && pct >= 0 && pct <= 100) patch["Commission FIDI %"] = P.number(pct); }
      }
      if (b.expire !== undefined) {
        await ensureProperty(DB.users, "Expire le", { date: {} });
        patch["Expire le"] = b.expire ? P.date(String(b.expire)) : { date: null };
      }
      if (!Object.keys(patch).length) return authResp(400, { error: "Rien à mettre à jour." });
      await updatePage(page.id, patch);
      return authResp(200, { ok: true, email, updated: Object.keys(patch) });
    }

    if (action === "set_credits") {
      const v = parseInt(b.credits);
      if (!Number.isFinite(v)) return authResp(400, { error: "credits (nombre) requis" });
      await setCredits(page.id, v);
      return authResp(200, { ok: true, email, credits: Math.max(0, v) });
    }
    if (action === "add_credits") {
      const cur = userFromPage(page).credits;
      const v = parseInt(b.credits) || 0;
      await setCredits(page.id, cur + v);
      return authResp(200, { ok: true, email, credits: Math.max(0, cur + v) });
    }
    if (action === "set_status") {
      if (email === me.user.email) return authResp(400, { error: "Vous ne pouvez pas modifier votre propre statut." });
      const s = b.statut === "Désactivé" ? "Désactivé" : "Actif";
      await updatePage(page.id, { "Statut": P.select(s) });
      return authResp(200, { ok: true, email, statut: s });
    }
    if (action === "set_role") {
      if (email === me.user.email) return authResp(400, { error: "Vous ne pouvez pas modifier votre propre rôle." });
      const r = b.role === "Administrateur" ? "Administrateur" : "Collaborateur";
      await updatePage(page.id, { "Rôle": P.select(r) });
      return authResp(200, { ok: true, email, role: r });
    }
    if (action === "set_illimite") {
      await updatePage(page.id, { "Illimité": P.checkbox(!!b.illimite) });
      return authResp(200, { ok: true, email, illimite: !!b.illimite });
    }
    if (action === "set_quota") {
      const q = parseInt(b.quota);
      if (!Number.isFinite(q) || q < 0) return authResp(400, { error: "quota (nombre) requis" });
      await updatePage(page.id, { "Quota recherches": P.number(q) });
      return authResp(200, { ok: true, email, quota: q });
    }
    if (action === "set_reseau") {
      if (!isSuperAdmin(me.user.email)) return authResp(403, { error: "Réservé au super-admin." });
      const nm = String(b.reseau || "").slice(0, 100);
      // Auto-crée la propriété « Réseau » (rich_text = texte libre) si absente.
      const okProp = await ensureProperty(DB.users, "Réseau", { rich_text: {} });
      if (!okProp) return authResp(500, { error: "Impossible de créer la propriété « Réseau » dans Notion (droits d'intégration ?). Ajoutez-la manuellement (type Texte)." });
      await updatePage(page.id, { "Réseau": P.text(nm) });
      return authResp(200, { ok: true, email, reseau: nm });
    }
    if (action === "set_tarif_group") {
      const g = String(b.tarifGroup || "").slice(0, 100);
      await ensureProperty(DB.users, "Grille tarifaire", { select: {} });
      await updatePage(page.id, g ? { "Grille tarifaire": P.select(g) } : { "Grille tarifaire": { select: null } });
      return authResp(200, { ok: true, email, tarifGroup: g });
    }
    if (action === "set_nom") {
      const nom = String(b.nom || "").slice(0, 200);
      await updatePage(page.id, { "Nom": P.text(nom) });
      return authResp(200, { ok: true, email, nom });
    }
    if (action === "set_commission") {
      // Commission FIDI (%) si FIDI encaisse pour ce compte. 0 = aucune (agent encaisse lui-même).
      const pct = parseFloat(b.commission);
      if (!Number.isFinite(pct) || pct < 0 || pct > 100) return authResp(400, { error: "commission (0-100) requis" });
      await updatePage(page.id, {
        "FIDI encaisse": P.checkbox(!!b.fidi_encaisse),
        "Commission FIDI %": P.number(pct),
      });
      return authResp(200, { ok: true, email, fidi_encaisse: !!b.fidi_encaisse, commission: pct });
    }
    // Renvoi de l'e-mail de bienvenue (lien de l'application + choix du mot de passe) à un compte existant.
    if (action === "bienvenue") {
      const u = userFromPage(page);
      if (u.role === "Administrateur" && !isSuperAdmin(me.user.email)) return authResp(403, { error: "Seul le super-administrateur peut envoyer ce lien à un administrateur." });
      const etat = await envoyerBienvenue({ event, email, nom: u.nom, hash: u.hash, choisirMotDePasse: true, copie: me.user.email, identite: await identiteCompte(event, me) });
      if (etat === "non_configure") return authResp(503, { error: "L'envoi d'e-mails n'est pas réglé (RESEND_API_KEY, RESEND_FROM)." });
      if (etat !== "envoye") return authResp(502, { error: "L'e-mail n'a pas pu partir. Réessayez." });
      return authResp(200, { ok: true, email_bienvenue: etat });
    }

    if (action === "reset_password") {
      // Le mot de passe d'un administrateur ne se change que par le super-administrateur : sinon tout administrateur
      // pourrait prendre la main sur le compte principal.
      const roleCible = page.properties?.["Rôle"]?.select?.name || "";
      if (roleCible === "Administrateur" && !isSuperAdmin(me.user.email)) {
        return authResp(403, { error: "Seul le super-administrateur peut changer le mot de passe d'un administrateur." });
      }
      if (b.password && String(b.password).length < 10) return authResp(400, { error: "Mot de passe : 10 caractères au moins." });
      const newPwd = b.password ? String(b.password) : genPassword();
      // Utilise setCredits-like helper : mettre à jour le hash via createUser en mode update
      // Simple : archivage puis recréation n'est pas propre. On appelle un endpoint dédié via _auth.
      // Fallback : on met à jour "Mot de passe (hash)" via helper _auth. Ici on renvoie le pwd + indique
      // que le collaborateur doit ré-authentifier (backend _auth attendu à implémenter setPassword).
      // Pour l'instant : documenté, mais retourne 501 si helper absent.
      try {
        const { setPassword } = await import("./_auth.mjs");
        if (typeof setPassword === "function") {
          await setPassword(page.id, newPwd);
          return authResp(200, { ok: true, email, new_password: newPwd });
        }
      } catch {}
      return authResp(501, { error: "reset_password nécessite setPassword() dans _auth.mjs" });
    }
    if (action === "delete") {
      if (!isSuperAdmin(me.user.email)) return authResp(403, { error: "Suppression réservée au super-admin." });
      if (email === me.user.email) return authResp(400, { error: "Vous ne pouvez pas supprimer votre propre compte." });
      if (isSuperAdmin(email)) return authResp(400, { error: "Le compte super-admin ne peut pas être supprimé." });
      const roleCible = userFromPage(page).role;
      let facturesPurgees = 0;
      // Compte de rôle « Test » : purge aussi TOUTES ses factures (email client = email compte)
      if (roleCible === "Test") {
        try {
          const qf = await queryDatabase(DB.facture, {
            filter: { property: "Email client", email: { equals: email } }, page_size: 100,
          });
          for (const pf of (qf.results || [])) {
            try { await archivePage(pf.id); facturesPurgees++; } catch {}
          }
        } catch {}
      }
      // Notion : pas de vraie suppression, on archive (mise en corbeille)
      try { await archivePage(page.id); }
      catch { await updatePage(page.id, { "Statut": P.select("Désactivé") }); }
      return authResp(200, { ok: true, deleted: email, role: roleCible, factures_purgees: facturesPurgees });
    }

    return authResp(400, { error: "Action inconnue : " + action });
  } catch (e) {
    return authResp(e.status || 500, { error: e.message });
  }
};
