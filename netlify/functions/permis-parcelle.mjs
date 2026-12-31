// /api/permis-parcelle — autorisations d'urbanisme délivrées sur les parcelles d'une étude (base nationale Sitadel).
//
// Auth : session exigée avant tout le reste.
// POST { insee, parcelles:[{ section, numero }] }
//   → { etat: trouve | aucun | incomplet | indisponible | sans_parcelle | sans_commune, autorisations[], fichiers[], commune, depuis, page }
//
// Ici : seulement les lectures réseau (quatre fichiers, par commune). La logique est dans _permis.mjs.
// Un fichier qui ne répond pas rend { ok:false } : le relevé est alors « incomplet », jamais « aucun permis ».

import { authResp, currentUser } from "./_auth.mjs";
import { cacheGet, cacheSet, cacheTag } from "./_cache.mjs";
import { relever, urlFichier, inseeValide, parcellesDemandees } from "./_permis.mjs";

const DELAI_MS = 16000, TAILLE_MAX = 6000;
const AGENT = { "User-Agent": "OPTIMMO-DOM-Veille/1.0", "Accept": "application/json" };

async function lireFichier(f, insee) {
  const c = new AbortController(), t = setTimeout(() => c.abort(), DELAI_MS);
  try {
    const r = await fetch(urlFichier(f, insee), { signal: c.signal, headers: AGENT });
    if (!r.ok) return { ok: false, raison: "le service a répondu " + r.status };
    const j = await r.json().catch(() => null);
    if (!Array.isArray(j)) return { ok: false, raison: "réponse inattendue" };
    return { ok: true, lignes: j };
  } catch (e) { return { ok: false, raison: e && e.name === "AbortError" ? "le service n'a pas répondu à temps" : "service injoignable" }; }
  finally { clearTimeout(t); }
}

export const handler = async (event) => {
  if (event.httpMethod === "OPTIONS") return authResp(200, {});
  if (event.httpMethod !== "POST") return authResp(405, { error: "Méthode non admise." });
  if (!process.env.JWT_SECRET) return authResp(503, { error: "Service non configuré." });
  let me = null;
  try { me = await currentUser(event); } catch { return authResp(503, { error: "Vérification de la connexion impossible, réessayez." }); }
  if (!me) return authResp(401, { error: "Connexion requise.", need_auth: true });
  if ((event.body || "").length > TAILLE_MAX) return authResp(413, { error: "Demande trop longue." });
  let b; try { b = JSON.parse(event.body || "{}"); } catch { return authResp(400, { error: "JSON invalide" }); }
  const insee = String(b.insee || "").trim().toUpperCase().slice(0, 5), demandees = parcellesDemandees(b.parcelles);
  try {
    const cle = inseeValide(insee) && demandees.length ? cacheTag("permis-parcelle", insee + "|" + demandees.join(",")) : "";
    if (cle) { const garde = await cacheGet(cle); if (garde && garde.etat) return authResp(200, { ...garde, en_cache: true }); }
    const r = await relever({ insee, parcelles: b.parcelles }, (f) => lireFichier(f, insee));
    r.releve_le = new Date().toISOString();
    if (cle && (r.etat === "trouve" || r.etat === "aucun") && !r.incomplet) await cacheSet(cle, r);
    return authResp(200, r);
  } catch (e) { console.error("[permis-parcelle]", e.message); return authResp(500, { error: "La recherche des permis n'a pas pu être faite, réessayez." }); }
};
