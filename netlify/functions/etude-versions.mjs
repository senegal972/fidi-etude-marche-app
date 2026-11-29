// /api/etude-versions — copies d'une étude de marché gardées avant qu'une relance n'en remplace le contenu.
//
// Une étude rouverte puis relancée garde sa référence : l'enregistrement suivant écrase son dossier. Avant cela, le navigateur dépose
// ici ce qui était à l'écran. Netlify Blobs, store « fidi-etudes-versions », clé v/<référence>/<horodatage> ; métadonnées = résumé.
//
// Auth : session exigée avant tout le reste. Les droits sont ceux du dossier (_documents.mjs) : lire une copie = pouvoir voir l'étude ;
// en garder ou en retirer une = pouvoir la modifier. Une étude jamais enregistrée n'a pas de copie (404).
//
// GET  ?ref=R            → { ref, versions:[{ id, ts, motif, adresse, type, surface, estimation, par }] }   la plus récente d'abord
// GET  ?ref=R&id=ID      → { ref, id, data }                 data = { data, inputs } tel que déposé
// POST { action:"garder", ref, data:{ data, inputs }, motif }  → { ok, id, versions:n }
// POST { action:"supprimer", ref, id }

import { DB, hasToken } from "./_notion.mjs";
import { authResp, currentUser } from "./_auth.mjs";
import { getNamedStore } from "./_blobs.mjs";
import { lecteurDe, pageParRef, accesDossier } from "./_documents.mjs";

export const VERSIONS_STORE = "fidi-etudes-versions";
export const VERSIONS_MAX = 10;          // par étude : les plus anciennes sont retirées
export const TAILLE_MAX = 4_500_000;     // octets
const REF_VALIDE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/;
const ID_VALIDE = /^\d{13}$/;
const MOTIFS = ["relance", "reprise"];

const texte = (v, max) => String(v == null ? "" : v).replace(/[\u0000-\u001f]/g, " ").trim().slice(0, max);
const nombre = (v) => (Number.isFinite(Number(v)) && v !== null && v !== "" ? Math.round(Number(v)) : null);
const prefixe = (ref) => `v/${ref}/`;

// Résumé montré dans la liste : lu dans la copie elle-même, jamais fourni à part par le navigateur.
export function resumeVersion(copie) {
  const d = (copie && copie.data) || {}, i = (copie && copie.inputs) || {}, loc = d.localisation || {}, est = d.estimation || {};
  return { adresse: texte(i.adresse || loc.label, 160), type: texte(i.typeBien || d.type_bien, 40), surface: nombre(i.surface), estimation: nombre(est.valeur_med) };
}

async function lister(store, ref) {
  const { blobs } = await store.list({ prefix: prefixe(ref) });
  return blobs.map((b) => ({ cle: b.key, id: b.key.slice(prefixe(ref).length) })).filter((v) => ID_VALIDE.test(v.id)).sort((a, b) => (a.id < b.id ? 1 : -1));
}

// acces(ref) → { voir, modifier } | null (étude inconnue). Injecté pour les tests.
export async function traiter(event, me, store, acces) {
  const q = event.queryStringParameters || {};
  let corps = {};
  if (event.httpMethod === "POST") {
    if ((event.body || "").length > TAILLE_MAX) return authResp(413, { error: "Étude trop volumineuse pour en garder une copie." });
    try { corps = JSON.parse(event.body || "{}"); } catch { return authResp(400, { error: "JSON invalide" }); }
  } else if (event.httpMethod !== "GET") return authResp(405, { error: "Méthode non admise." });

  const ref = String((event.httpMethod === "GET" ? q.ref : corps.ref) || "").trim();
  if (!REF_VALIDE.test(ref)) return authResp(400, { error: "Référence invalide." });
  const droit = await acces(ref);
  // Même réponse qu'une étude absente quand le lecteur n'y a pas droit : rien n'est révélé.
  if (!droit || !droit.voir) return authResp(404, { error: "Étude introuvable." });

  if (event.httpMethod === "GET") {
    if (q.id) {
      if (!ID_VALIDE.test(String(q.id))) return authResp(400, { error: "Version invalide." });
      const data = await store.get(prefixe(ref) + q.id, { type: "json" });
      if (!data) return authResp(404, { error: "Version introuvable." });
      return authResp(200, { ref, id: String(q.id), data });
    }
    const versions = await Promise.all((await lister(store, ref)).map(async (v) => {
      let m = {}; try { m = (await store.getMetadata(v.cle))?.metadata || {}; } catch {}
      return { id: v.id, ts: Number(v.id), motif: m.motif || "relance", adresse: m.adresse || "", type: m.type || "", surface: m.surface ?? null, estimation: m.estimation ?? null, par: m.par || "" };
    }));
    return authResp(200, { ref, versions });
  }

  if (!droit.modifier) return authResp(403, { error: "Cette étude est en lecture seule pour vous." });

  if (corps.action === "garder") {
    const copie = corps.data;
    if (!copie || typeof copie !== "object" || Array.isArray(copie) || !copie.data || typeof copie.data !== "object") return authResp(400, { error: "Copie invalide." });
    const id = String(Date.now()).padStart(13, "0");
    await store.set(prefixe(ref) + id, JSON.stringify({ data: copie.data, inputs: copie.inputs && typeof copie.inputs === "object" ? copie.inputs : {} }), {
      metadata: { ...resumeVersion(copie), motif: MOTIFS.includes(corps.motif) ? corps.motif : "relance", par: texte(me.user.nom || "", 80) },
    });
    const toutes = await lister(store, ref);
    await Promise.all(toutes.slice(VERSIONS_MAX).map((v) => store.delete(v.cle)));
    return authResp(200, { ok: true, ref, id, versions: Math.min(toutes.length, VERSIONS_MAX) });
  }
  if (corps.action === "supprimer") {
    if (!ID_VALIDE.test(String(corps.id || ""))) return authResp(400, { error: "Version invalide." });
    await store.delete(prefixe(ref) + corps.id);
    return authResp(200, { ok: true, ref, id: String(corps.id) });
  }
  return authResp(400, { error: "Action inconnue." });
}

export const handler = async (event) => {
  if (event.httpMethod === "OPTIONS") return authResp(200, {});
  if (!process.env.JWT_SECRET) return authResp(503, { error: "Service non configuré." });
  let me = null;
  try { me = await currentUser(event); } catch { return authResp(503, { error: "Vérification de la connexion impossible, réessayez." }); }
  if (!me) return authResp(401, { error: "Connexion requise.", need_auth: true });
  if (!hasToken()) return authResp(503, { error: "Dossiers indisponibles." });
  let store;
  try { store = await getNamedStore(event, VERSIONS_STORE); }
  catch (e) { console.error("[etude-versions]", e.message); return authResp(503, { error: "Stockage indisponible, réessayez.", blobs_error: true }); }
  const lecteur = lecteurDe(me);
  const acces = async (ref) => {
    const page = await pageParRef(DB.etude, ref);
    if (!page) return null;
    const a = await accesDossier(lecteur, page);
    return { voir: !!a.voir, modifier: !!a.modifier };
  };
  try { return await traiter(event, me, store, acces); }
  catch (e) { console.error("[etude-versions]", e.message); return authResp(503, { error: "Stockage indisponible, réessayez.", blobs_error: true }); }
};
