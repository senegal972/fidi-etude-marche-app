// /api/zonages — contrôle des zonages réglementaires d'un terrain (Martinique, Guadeloupe, Guyane, Saint-Martin) :
// archéologie (ZPPA), 50 pas géométriques, forêt publique (ONF), zone agricole.
//
// Auth : session exigée avant tout le reste (la route interroge des services publics pour le compte de l'utilisateur connecté).
//
// POST { geometrie: <GeoJSON Polygon | MultiPolygon | Point>, insee, commune }
//   → { couvert, territoire, niveau, zonages:[{ cle, titre, etat, surface_m2, pct, details[], regle, niveau, indicatif, sources[] }], reserves[] }
//
// Ici : seulement les lectures réseau. Le catalogue est dans _zonages_sources.mjs, la logique dans _zonages.mjs.
// Une source qui ne répond pas (délai, code d'erreur, XML d'exception) rend { ok:false } : elle sera affichée « non relevé », jamais « absent ».

import { authResp, currentUser } from "./_auth.mjs";
import { getNamedStore } from "./_blobs.mjs";
import { COUCHES, SERVICES, TERRITOIRES } from "./_zonages_sources.mjs";
import { controler, territoireDe, terrainDe, empriseRecherche, versGeo } from "./_zonages.mjs";

const DELAI_MS = 7000, TAILLE_MAX = 400_000, MAX_OBJETS = 2000;
const AGENT = { "User-Agent": "OPTIMMO-DOM-Veille/1.0", "Accept": "application/json" };
const CACHE_STORE = "fidi-zonages", CACHE_JOURS = 7;
let zppaMemoire = null; // { le, features } : le fichier de la DAC Guadeloupe pèse 3,3 Mo, on ne le relit pas à chaque demande

async function lireJson(url, delai = DELAI_MS) {
  const c = new AbortController(), t = setTimeout(() => c.abort(), delai);
  try {
    const r = await fetch(url, { signal: c.signal, headers: AGENT });
    if (!r.ok) return { ok: false, raison: "le service a répondu " + r.status };
    const texte = await r.text();
    let j; try { j = JSON.parse(texte); } catch { return { ok: false, raison: /ExceptionReport/i.test(texte) ? "le service a refusé la demande" : "réponse illisible" }; }
    if (!j || !Array.isArray(j.features)) return { ok: false, raison: "réponse inattendue" };
    return { ok: true, features: j.features, crs: (j.crs && j.crs.properties && j.crs.properties.name) || "" };
  } catch (e) { return { ok: false, raison: e && e.name === "AbortError" ? "le service n'a pas répondu à temps" : "service injoignable" }; }
  finally { clearTimeout(t); }
}

// Adresses d'appel (pures, testées). IGN : emprise en latitude / longitude, ordre sud, ouest, nord, est.
export function urlIgn(couche, geo) {
  return `${SERVICES.ign.url}?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature&TYPENAMES=${encodeURIComponent(couche)}&COUNT=${MAX_OBJETS}&OUTPUTFORMAT=application/json&SRSNAME=EPSG:4326`
    + `&BBOX=${geo[1]},${geo[0]},${geo[3]},${geo[2]},urn:ogc:def:crs:EPSG::4326`;
}
// Plateformes régionales : deux formes selon le serveur ; on garde la première qui rend du JSON.
export function urlsRegion(base, couche, utm, projection) {
  return [
    `${base}?service=WFS&version=1.1.0&request=GetFeature&typeName=${encodeURIComponent(couche)}&maxFeatures=${MAX_OBJETS}&outputFormat=application/json&bbox=${utm.join(",")},EPSG:${projection}`,
    `${base}?service=WFS&version=1.1.0&request=GetFeature&typeName=ms:${encodeURIComponent(couche)}&maxFeatures=${MAX_OBJETS}&outputFormat=geojson&srsName=EPSG:${projection}&bbox=${utm.join(",")}`,
  ];
}

async function lireZppa(event, geo) {
  const frais = (le) => le && (Date.now() - new Date(le).getTime()) < CACHE_JOURS * 86400000;
  if (!(zppaMemoire && frais(zppaMemoire.le))) {
    let store = null; try { store = await getNamedStore(event, CACHE_STORE); } catch {}
    let garde = null; if (store) { try { garde = await store.get("zppa-karugeo", { type: "json" }); } catch {} }
    if (garde && frais(garde.le) && Array.isArray(garde.features)) zppaMemoire = garde;
    else {
      const r = await lireJson(SERVICES.karugeo_zppa.url, 9000);
      if (r.ok) { zppaMemoire = { le: new Date().toISOString(), features: r.features.map((f) => ({ type: "Feature", properties: { prot_objet: (f.properties || {}).prot_objet || "" }, geometry: f.geometry })) };
        if (store) { try { await store.setJSON("zppa-karugeo", zppaMemoire); } catch {} } }
      else if (garde && Array.isArray(garde.features)) zppaMemoire = garde; // copie plus ancienne plutôt que rien
      else return r;
    }
  }
  // Seules les zones proches du terrain partent au contrôle.
  const proche = (g) => { let o = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
    (function p(c) { if (typeof c[0] === "number") { if (c[0] < o) o = c[0]; if (c[0] > e) e = c[0]; if (c[1] < s) s = c[1]; if (c[1] > n) n = c[1]; } else c.forEach(p); })(g.coordinates);
    return o <= geo[2] && geo[0] <= e && s <= geo[3] && geo[1] <= n; };
  return { ok: true, features: zppaMemoire.features.filter((f) => f.geometry && proche(f.geometry)), copie_du: zppaMemoire.le };
}

export function lecteur(event, territoire, emprise) {
  const projection = TERRITOIRES[territoire].projection;
  return async (cle) => {
    const c = COUCHES[cle], s = SERVICES[c.service];
    if (s.type === "fichier") return lireZppa(event, emprise.geo);
    if (s.type === "wfs2") return lireJson(urlIgn(c.couche, emprise.geo));
    let dernier = { ok: false, raison: "source indisponible" };
    for (const url of urlsRegion(s.url, c.couche, emprise.utm, projection)) {
      const r = await lireJson(url, 4500);
      if (r.ok) return { ok: true, features: r.features.map((f) => ({ ...f, geometry: versGeo(f.geometry, r.crs, territoire) })) };
      dernier = r;
    }
    return dernier;
  };
}

export const handler = async (event) => {
  if (event.httpMethod === "OPTIONS") return authResp(200, {});
  if (event.httpMethod !== "POST") return authResp(405, { error: "Méthode non admise." });
  if (!process.env.JWT_SECRET) return authResp(503, { error: "Service non configuré." });
  let me = null;
  try { me = await currentUser(event); } catch { return authResp(503, { error: "Vérification de la connexion impossible, réessayez." }); }
  if (!me) return authResp(401, { error: "Connexion requise.", need_auth: true });
  if ((event.body || "").length > TAILLE_MAX) return authResp(413, { error: "Contour du terrain trop détaillé." });
  let b; try { b = JSON.parse(event.body || "{}"); } catch { return authResp(400, { error: "JSON invalide" }); }
  const insee = String(b.insee || "").trim().slice(0, 5), commune = String(b.commune || "").trim().slice(0, 80);
  const territoire = territoireDe(insee), terrain = terrainDe(b.geometrie);
  try {
    if (!territoire || !terrain) return authResp(200, await controler({ terrain: b.geometrie, insee, commune }, async () => ({ ok: false })));
    return authResp(200, await controler({ terrain: b.geometrie, insee, commune }, lecteur(event, territoire, empriseRecherche(terrain, territoire))));
  } catch (e) { console.error("[zonages]", e.message); return authResp(500, { error: "Le contrôle des zonages n'a pas pu être fait, réessayez." }); }
};
