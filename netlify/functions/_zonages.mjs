// Contrôle des zonages réglementaires d'un terrain : archéologie (ZPPA), 50 pas géométriques, forêt publique (ONF), zone agricole.
// Logique PURE : aucune lecture réseau ici. La route (zonages.mjs) fournit `lire(cleCouche)` ; les tests en fournissent une fausse.
//
// Trois états ne se confondent jamais :
//   present      : la source a répondu, le zonage touche le terrain ;
//   absent       : la source a répondu, rien sur le terrain ;
//   non_releve   : la source n'a pas pu être lue (ce n'est PAS « rien sur le terrain ») ;
// et, pour l'archéologie : arrete_carte = un arrêté existe pour la commune, sa carte n'est pas interrogeable (PDF à lire).
//
// Surfaces : estimées par un semis régulier de points dans le terrain (pas de découpage exact de polygones) — ordre de grandeur,
// affiché « environ ».

import { TERRITOIRES, COUCHES, SERVICES, ARCHEO, REGLES, RESERVES, LARGEUR_50_PAS_M, MARGE_RECHERCHE_M, VERIFIE_LE } from "./_zonages_sources.mjs";

// ── Projections ────────────────────────────────────────────────────────────────────────────────────────────────
const A = 6378137, F = 1 / 298.257222101, K0 = 0.9996, E2 = F * (2 - F), EP2 = E2 / (1 - E2);
export function utmVersGeo(x, y, zone) {
  const e1 = (1 - Math.sqrt(1 - E2)) / (1 + Math.sqrt(1 - E2));
  const mu = (y / K0) / (A * (1 - E2 / 4 - 3 * E2 * E2 / 64 - 5 * E2 ** 3 / 256));
  const p1 = mu + (3 * e1 / 2 - 27 * e1 ** 3 / 32) * Math.sin(2 * mu) + (21 * e1 * e1 / 16 - 55 * e1 ** 4 / 32) * Math.sin(4 * mu) + (151 * e1 ** 3 / 96) * Math.sin(6 * mu) + (1097 * e1 ** 4 / 512) * Math.sin(8 * mu);
  const C1 = EP2 * Math.cos(p1) ** 2, T1 = Math.tan(p1) ** 2, N1 = A / Math.sqrt(1 - E2 * Math.sin(p1) ** 2), R1 = A * (1 - E2) / (1 - E2 * Math.sin(p1) ** 2) ** 1.5, D = (x - 500000) / (N1 * K0);
  const lat = p1 - (N1 * Math.tan(p1) / R1) * (D * D / 2 - (5 + 3 * T1 + 10 * C1 - 4 * C1 * C1 - 9 * EP2) * D ** 4 / 24 + (61 + 90 * T1 + 298 * C1 + 45 * T1 * T1 - 252 * EP2 - 3 * C1 * C1) * D ** 6 / 720);
  const lon = (D - (1 + 2 * T1 + C1) * D ** 3 / 6 + (5 - 2 * C1 + 28 * T1 - 3 * C1 * C1 + 8 * EP2 + 24 * T1 * T1) * D ** 5 / 120) / Math.cos(p1);
  return [(zone * 6 - 183) + lon * 180 / Math.PI, lat * 180 / Math.PI];
}
export function geoVersUtm(lon, lat, zone) {
  const p = lat * Math.PI / 180, l = (lon - (zone * 6 - 183)) * Math.PI / 180;
  const N = A / Math.sqrt(1 - E2 * Math.sin(p) ** 2), T = Math.tan(p) ** 2, C = EP2 * Math.cos(p) ** 2, AA = l * Math.cos(p);
  const M = A * ((1 - E2 / 4 - 3 * E2 * E2 / 64 - 5 * E2 ** 3 / 256) * p - (3 * E2 / 8 + 3 * E2 * E2 / 32 + 45 * E2 ** 3 / 1024) * Math.sin(2 * p) + (15 * E2 * E2 / 256 + 45 * E2 ** 3 / 1024) * Math.sin(4 * p) - (35 * E2 ** 3 / 3072) * Math.sin(6 * p));
  const x = K0 * N * (AA + (1 - T + C) * AA ** 3 / 6 + (5 - 18 * T + T * T + 72 * C - 58 * EP2) * AA ** 5 / 120) + 500000;
  const y = K0 * (M + N * Math.tan(p) * (AA * AA / 2 + (5 - T + 9 * C + 4 * C * C) * AA ** 4 / 24 + (61 - 58 * T + T * T + 600 * C - 330 * EP2) * AA ** 6 / 720));
  return [x, y];
}

export function territoireDe(insee) {
  const c = String(insee || "").trim();
  const cle = c.slice(0, 3);
  return TERRITOIRES[cle] ? cle : "";
}

// ── Géométrie ──────────────────────────────────────────────────────────────────────────────────────────────────
// Polygones d'une géométrie GeoJSON : [ [anneau extérieur, trous…], … ]. Lignes : liste de lignes.
export function polygonesDe(geom) {
  if (!geom) return [];
  if (geom.type === "Polygon") return [geom.coordinates];
  if (geom.type === "MultiPolygon") return geom.coordinates;
  if (geom.type === "GeometryCollection") return (geom.geometries || []).flatMap(polygonesDe);
  return [];
}
export function lignesDe(geom) {
  if (!geom) return [];
  if (geom.type === "LineString") return [geom.coordinates];
  if (geom.type === "MultiLineString") return geom.coordinates;
  if (geom.type === "Polygon") return geom.coordinates;
  if (geom.type === "MultiPolygon") return geom.coordinates.flat();
  if (geom.type === "GeometryCollection") return (geom.geometries || []).flatMap(lignesDe);
  return [];
}
// Ramène une géométrie en longitude / latitude. Les plateformes régionales rendent leurs coordonnées en mètres (UTM), quelle que
// soit la demande : on se fie d'abord aux valeurs elles-mêmes, puis à la projection annoncée.
export function versGeo(geom, crs, territoire) {
  if (!geom) return geom;
  const premier = (function p(c) { return Array.isArray(c) && typeof c[0] === "number" ? c : (Array.isArray(c) && c.length ? p(c[0]) : null); })(geom.coordinates || (geom.geometries && geom.geometries[0] && geom.geometries[0].coordinates));
  if (!premier || (Math.abs(premier[0]) <= 180 && Math.abs(premier[1]) <= 90)) return geom;
  const nom = String(crs || "");
  const zone = /2972/.test(nom) ? 22 : /32620|5490/.test(nom) ? 20 : ((TERRITOIRES[territoire] || {}).zone || 20);
  const conv = (c) => (typeof c[0] === "number" ? utmVersGeo(c[0], c[1], zone) : c.map(conv));
  if (geom.type === "GeometryCollection") return { ...geom, geometries: geom.geometries.map((g) => versGeo(g, crs, territoire)) };
  return { ...geom, coordinates: conv(geom.coordinates) };
}
function boiteDe(coords) {
  let o = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
  (function p(c) { if (typeof c[0] === "number") { if (c[0] < o) o = c[0]; if (c[0] > e) e = c[0]; if (c[1] < s) s = c[1]; if (c[1] > n) n = c[1]; } else c.forEach(p); })(coords);
  return [o, s, e, n];
}
const boitesSeTouchent = (a, b) => a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3];
function dansAnneau(anneau, x, y) {
  let dedans = false;
  for (let i = 0, j = anneau.length - 1; i < anneau.length; j = i++) {
    const xi = anneau[i][0], yi = anneau[i][1], xj = anneau[j][0], yj = anneau[j][1];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) dedans = !dedans;
  }
  return dedans;
}
export function pointDans(polygones, x, y) {
  for (const poly of polygones) {
    if (!poly.length || !dansAnneau(poly[0], x, y)) continue;
    let trou = false;
    for (let k = 1; k < poly.length; k++) if (dansAnneau(poly[k], x, y)) { trou = true; break; }
    if (!trou) return true;
  }
  return false;
}
function surfaceAnneau(a) { let s = 0; for (let i = 0, j = a.length - 1; i < a.length; j = i++) s += (a[j][0] * a[i][1] - a[i][0] * a[j][1]); return Math.abs(s) / 2; }
export function surfaceDe(polygones) { return polygones.reduce((t, p) => t + p.reduce((u, a, k) => u + (k === 0 ? 1 : -1) * surfaceAnneau(a), 0), 0); }
function distanceSegment(px, py, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((px - a[0]) * dx + (py - a[1]) * dy) / l2)) : 0;
  return Math.hypot(px - (a[0] + t * dx), py - (a[1] + t * dy));
}

// Plan local en mètres autour du terrain (projection équirectangulaire : exacte à quelques centimètres à l'échelle d'une parcelle).
function planLocal(lon0, lat0) {
  const kx = Math.cos(lat0 * Math.PI / 180) * 111320, ky = 110574;
  return (c) => [(c[0] - lon0) * kx, (c[1] - lat0) * ky];
}
const projeter = (coords, plan) => (typeof coords[0] === "number" ? plan(coords) : coords.map((c) => projeter(c, plan)));

// Terrain : contour (Polygon / MultiPolygon) ou, à défaut, un point — alors un carré de 20 m de côté, signalé « au point ».
export function terrainDe(geom) {
  if (!geom) return null;
  let au_point = false, g = geom;
  if (geom.type === "Feature") g = geom.geometry;
  if (!g) return null;
  if (g.type === "Point") {
    const [lon, lat] = g.coordinates; if (!Number.isFinite(lon) || !Number.isFinite(lat)) return null;
    const dx = 10 / (Math.cos(lat * Math.PI / 180) * 111320), dy = 10 / 110574;
    g = { type: "Polygon", coordinates: [[[lon - dx, lat - dy], [lon + dx, lat - dy], [lon + dx, lat + dy], [lon - dx, lat + dy], [lon - dx, lat - dy]]] };
    au_point = true;
  }
  const polys = polygonesDe(g); if (!polys.length) return null;
  const boite = boiteDe(polys), plan = planLocal((boite[0] + boite[2]) / 2, (boite[1] + boite[3]) / 2);
  const plans = projeter(polys, plan), surface = surfaceDe(plans);
  if (!(surface > 0)) return null;
  // Semis régulier : environ 900 points dans le terrain.
  const b = boiteDe(plans), pas = Math.max(Math.sqrt(surface / 900), 0.25), points = [];
  for (let x = b[0] + pas / 2; x < b[2]; x += pas) for (let y = b[1] + pas / 2; y < b[3]; y += pas) if (pointDans(plans, x, y)) points.push([x, y]);
  if (!points.length) { const p0 = plans[0][0]; points.push([(p0[0][0] + p0[1][0] + p0[2][0]) / 3, (p0[0][1] + p0[1][1] + p0[2][1]) / 3]); }
  return { au_point, geo: polys, boite, plan, plans, surface, points };
}
// Emprise de recherche (marge autour du terrain) : en degrés et en mètres UTM du territoire.
export function empriseRecherche(terrain, territoire, marge = MARGE_RECHERCHE_M) {
  const [o, s, e, n] = terrain.boite, lat = (s + n) / 2, dx = marge / (Math.cos(lat * Math.PI / 180) * 111320), dy = marge / 110574;
  const geo = [o - dx, s - dy, e + dx, n + dy], zone = (TERRITOIRES[territoire] || {}).zone || 20;
  const a = geoVersUtm(geo[0], geo[1], zone), c = geoVersUtm(geo[2], geo[3], zone);
  return { geo, utm: [Math.floor(a[0]), Math.floor(a[1]), Math.ceil(c[0]), Math.ceil(c[1])] };
}

// Part du terrain couverte par un ensemble de polygones (longitude / latitude). touche : un sommet de l'un est dans l'autre.
function couverture(terrain, geometries) {
  const polys = [];
  for (const g of geometries) for (const p of polygonesDe(g)) if (boitesSeTouchent(boiteDe(p), terrain.boite)) polys.push(projeter(p, terrain.plan));
  if (!polys.length) return { part: 0, touche: false };
  let dedans = 0; for (const pt of terrain.points) if (pointDans(polys, pt[0], pt[1])) dedans++;
  let touche = dedans > 0;
  if (!touche) touche = terrain.plans.some((p) => p[0].some((s) => pointDans(polys, s[0], s[1]))) || polys.some((p) => p[0].some((s) => pointDans(terrain.plans, s[0], s[1])));
  return { part: dedans / terrain.points.length, touche };
}
const garde = (terrain, features) => (features || []).filter((f) => f && f.geometry && couverture(terrain, [f.geometry]).touche);
const mesure = (terrain, c) => ({ surface_m2: c.touche ? Math.max(1, Math.round(terrain.surface * c.part)) : 0, pct: c.touche ? Math.max(c.part > 0 ? 1 : 0, Math.round(c.part * 100)) : 0 });
const uniques = (l) => Array.from(new Set(l.filter(Boolean)));

// ── Contrôle ───────────────────────────────────────────────────────────────────────────────────────────────────
function sourceLue(cle, r) {
  const c = COUCHES[cle], s = SERVICES[c.service];
  return { cle, nom: s.nom, couche: c.couche || "fichier de la DAC", etat: r && r.ok ? "lue" : "non_lue", raison: r && r.ok ? "" : ((r && r.raison) || "source indisponible"), date: VERIFIE_LE };
}

// Rien trouvé, mais une source au moins n'a pas répondu : le zonage n'est PAS « absent ». On dit ce qui a été lu.
function nonReleve(z, src, ok) {
  z.etat = "non_releve";
  const lues = src.filter(ok).map((k) => SERVICES[COUCHES[k].service].nom);
  if (lues.length) z.details.push("Rien relevé dans : " + lues.join(", ") + ". Une autre source n'a pas répondu : le relevé est incomplet.");
}

// lire(cleCouche) → Promise<{ ok:true, features:[{ geometry (lon/lat), properties }] } | { ok:false, raison }>
export async function controler({ terrain: geom, insee, commune }, lire, maintenant = new Date()) {
  const territoire = territoireDe(insee), terrain = terrainDe(geom);
  const quand = maintenant.toISOString();
  if (!territoire) return { couvert: false, raison: "Ce contrôle porte sur la Martinique, la Guadeloupe, la Guyane et Saint-Martin.", releve_le: quand };
  if (!terrain) return { couvert: true, territoire, erreur: "Le contour du terrain n'est pas connu : contrôle impossible.", releve_le: quand };
  const cles = Object.keys(COUCHES).filter((k) => COUCHES[k].territoires.includes(territoire));
  const lus = {};
  await Promise.all(cles.map(async (k) => { try { lus[k] = await lire(k); } catch (e) { lus[k] = { ok: false, raison: "source indisponible" }; } if (!lus[k] || typeof lus[k] !== "object") lus[k] = { ok: false, raison: "réponse illisible" }; }));
  const ok = (k) => !!(lus[k] && lus[k].ok), a = (k) => cles.includes(k);
  const base = (cle) => ({ cle, titre: REGLES[cle].titre, etat: "absent", surface_m2: 0, pct: 0, details: [], regle: "", niveau: "", indicatif: false, sources: [] });
  const zonages = [];

  // 1. Forêt publique
  {
    const z = base("foret"), src = ["foret_ign", "foret_karugeo", "foret_guyane"].filter(a), geoms = [];
    for (const k of src) {
      z.sources.push(sourceLue(k, lus[k])); if (!ok(k)) continue;
      const ch = COUCHES[k].champs;
      for (const f of garde(terrain, lus[k].features)) {
        geoms.push(f.geometry);
        const p = f.properties || {}, nom = String(p[ch.nom] || "").trim();
        const statut = ch.domaniale ? (String(p[ch.domaniale] || "").toUpperCase() === "OUI" ? "forêt domaniale (domaine de l'État)" : "autre forêt publique relevant du régime forestier") : (k === "foret_guyane" ? "domaine forestier permanent" : "forêt relevant du régime forestier");
        z.details.push((nom || "Forêt publique") + " — " + statut);
      }
    }
    z.details = uniques(z.details);
    if (geoms.length) { Object.assign(z, mesure(terrain, couverture(terrain, geoms)), { etat: "present", niveau: REGLES.foret.niveau, regle: REGLES.foret.regle }); }
    else if (!src.every(ok)) nonReleve(z, src, ok);
    zonages.push(z);
  }

  // 2. 50 pas géométriques : délimitation officielle si elle existe (Guadeloupe), sinon bande calculée depuis la limite terre-mer.
  {
    const z = base("pas"); let trouve = false;
    if (a("pas_karugeo")) {
      z.sources.push(sourceLue("pas_karugeo", lus.pas_karugeo));
      if (ok("pas_karugeo")) {
        const ch = COUCHES.pas_karugeo.champs, fs = garde(terrain, lus.pas_karugeo.features);
        if (fs.length) {
          trouve = true;
          Object.assign(z, mesure(terrain, couverture(terrain, fs.map((f) => f.geometry))), { etat: "present", niveau: REGLES.pas.niveau, regle: REGLES.pas.regle });
          z.details = uniques(fs.map((f) => { const p = f.properties || {}; return "Délimitation officielle (DEAL)" + (p[ch.type] ? " — " + p[ch.type] : "") + (p[ch.gestion] ? ", gestion : " + p[ch.gestion] : ""); }));
        }
      }
    }
    if (!trouve) {
      z.sources.push(sourceLue("littoral_ign", lus.littoral_ign));
      if (ok("littoral_ign")) {
        const lignes = (lus.littoral_ign.features || []).flatMap((f) => lignesDe(f.geometry)).map((l) => projeter(l, terrain.plan));
        let dedans = 0, mini = Infinity;
        for (const pt of terrain.points) {
          let d = Infinity;
          for (const l of lignes) for (let i = 1; i < l.length; i++) { const v = distanceSegment(pt[0], pt[1], l[i - 1], l[i]); if (v < d) d = v; }
          if (d < mini) mini = d; if (d <= LARGEUR_50_PAS_M) dedans++;
        }
        z.indicatif = true;
        if (dedans) {
          const part = dedans / terrain.points.length;
          Object.assign(z, { etat: "present", surface_m2: Math.max(1, Math.round(terrain.surface * part)), pct: Math.max(1, Math.round(part * 100)), niveau: REGLES.pas.niveau, regle: REGLES.pas.regle });
          z.details = ["Bande calculée de 81,20 m depuis la limite terre-mer (indicatif) — point du terrain le plus proche du rivage : environ " + Math.round(mini) + " m"];
        } else z.details = [lignes.length ? "Terrain à environ " + Math.round(mini) + " m de la limite terre-mer : hors de la bande calculée de 81,20 m (indicatif)" : "Aucune limite terre-mer à moins de " + MARGE_RECHERCHE_M + " m du terrain (indicatif)"];
      } else if (a("pas_karugeo") && ok("pas_karugeo")) z.details = ["Aucune délimitation officielle des 50 pas sur le terrain (DEAL) ; la bande calculée depuis le rivage n'a pas pu être relevée."];
      else z.etat = "non_releve";
    }
    zonages.push(z);
  }

  // 3. Archéologie
  {
    const z = base("archeo"), ref = ARCHEO[territoire], code = String(insee || "");
    z.lien = ref.page; z.autorite = ref.autorite;
    // Cartes publiées en PDF (arrêté + planches) : celle de la commune du terrain d'abord, puis toutes les autres du territoire.
    const cartes = Object.keys(ref.communes || {}).filter((k) => ref.communes[k].fichier)
      .map((k) => ({ insee: k, commune: ref.communes[k].nom, arrete: ref.communes[k].arrete, url: ref.communes[k].fichier, arrete_url: ref.communes[k].fichier_arrete || "", ici: k === code }))
      .concat(Object.keys(ref.fichiers || {}).map((k) => ({ insee: k, commune: ref.fichiers[k].nom, arrete: k === territoire ? ref.arrete || "" : "", url: ref.fichiers[k].url, arrete_url: "", ici: k === code || k === territoire })));
    if (cartes.length) z.cartes = cartes.filter((c) => c.ici).concat(cartes.filter((c) => !c.ici).sort((x, y) => x.commune.localeCompare(y.commune, "fr")));
    if (ref.documents) z.documents = ref.documents;
    const enZone = (k) => { const fs = garde(terrain, lus[k].features); return fs.length ? { fs, m: mesure(terrain, couverture(terrain, fs.map((f) => f.geometry))) } : null; };
    if (territoire === "972" || territoire === "973") {
      const c = ref.communes[code];
      if (!c) { z.details = [ref.sans_arrete]; z.sources.push({ cle: "arretes", nom: ref.autorite, couche: "liste des arrêtés de zonage", etat: "lue", raison: "", date: VERIFIE_LE }); }
      else if (c.carte === "numerique" && a("zppa_remire")) {
        z.sources.push(sourceLue("zppa_remire", lus.zppa_remire)); z.arrete = c.arrete;
        if (ok("zppa_remire")) {
          const r = enZone("zppa_remire"), ch = COUCHES.zppa_remire.champs;
          if (r) { Object.assign(z, r.m, { etat: "present", niveau: REGLES.archeo.niveau, regle: REGLES.archeo.regle }); z.details = uniques(r.fs.map((f) => { const p = f.properties || {}; return "Zone « " + (p[ch.nom] || "sans nom") + " »" + (p[ch.seuil] != null ? " — dossier transmis à partir de " + Number(p[ch.seuil]).toLocaleString("fr-FR") + " m²" : ""); })).concat(["Arrêté " + c.arrete]); }
          else z.details = ["Terrain hors des zones de l'arrêté " + c.arrete + " (" + c.regle + ")"];
        } else { z.etat = "arrete_carte"; z.niveau = REGLES.archeo.niveau; z.regle = REGLES.archeo.regle; z.details = ["Arrêté " + c.arrete + " : " + c.regle, "La carte numérique n'a pas pu être lue : situer le terrain sur la carte de l'arrêté."]; }
      } else {
        z.etat = "arrete_carte"; z.niveau = REGLES.archeo.niveau; z.regle = REGLES.archeo.regle; z.arrete = c.arrete;
        z.details = ["Arrêté " + c.arrete + " : " + c.regle, c.fichier ? (c.fichier_arrete ? "Carte publiée en PDF, en annexe de l'arrêté : y situer le terrain." : "Carte publiée en PDF, à la suite de l'arrêté : y situer le terrain.") : "Carte publiée en PDF seulement : situer le terrain sur la carte de l'arrêté."];
        z.sources.push({ cle: "arretes", nom: ref.autorite, couche: "liste des arrêtés de zonage", etat: "lue", raison: "", date: VERIFIE_LE });
      }
    } else {
      z.sources.push(sourceLue("zppa_karugeo", lus.zppa_karugeo)); z.indicatif = true;
      const avec = territoire === "978" || (ref.avec_zonage || []).includes(code);
      if (territoire === "978") z.arrete = ref.arrete;
      if (ok("zppa_karugeo")) {
        const r = enZone("zppa_karugeo");
        if (r) { Object.assign(z, r.m, { etat: "present", niveau: REGLES.archeo.niveau, regle: REGLES.archeo.regle }); z.details = ["Zone de forte sensibilité archéologique" + (z.arrete ? " — arrêté " + z.arrete : ""), ref.regle_zonage, ref.carte_note]; }
        else z.details = [avec ? "Terrain hors des zones de forte sensibilité. " + ref.regle_zonage : ref.regle_sans_zonage, ref.carte_note];
      } else if (avec) { z.etat = "arrete_carte"; z.niveau = REGLES.archeo.niveau; z.regle = REGLES.archeo.regle; z.details = [ref.regle_zonage, "La carte numérique n'a pas pu être lue : situer le terrain sur la carte de l'arrêté."]; }
      else z.details = [ref.regle_sans_zonage];
    }
    zonages.push(z);
  }

  // 4. Zone agricole
  {
    const z = base("agricole"), src = ["agri_plu", "agri_rpg", "agri_guyane"].filter(a), geoms = [];
    for (const k of src) {
      z.sources.push(sourceLue(k, lus[k])); if (!ok(k)) continue;
      const ch = COUCHES[k].champs;
      let fs = lus[k].features || [];
      if (k === "agri_plu") fs = fs.filter((f) => String((f.properties || {})[ch.type] || "").toUpperCase() === "A");
      for (const f of garde(terrain, fs)) {
        geoms.push(f.geometry); const p = f.properties || {};
        if (k === "agri_plu") z.details.push("Zone agricole du PLU" + (p[ch.libelle] ? " — " + p[ch.libelle] : "") + (p[ch.libelong] ? " (" + String(p[ch.libelong]).slice(0, 90) + ")" : ""));
        else if (k === "agri_rpg") z.details.push("Parcelle agricole déclarée (registre parcellaire)" + (p[ch.culture] ? " — culture " + p[ch.culture] : "") + (p[ch.surface] ? ", " + String(p[ch.surface]).replace(".", ",") + " ha" : ""));
        else z.details.push("Zone à vocation agricole (DAAF)" + (p[ch.zone] ? " — " + p[ch.zone] : ""));
      }
    }
    z.details = uniques(z.details);
    if (geoms.length) Object.assign(z, mesure(terrain, couverture(terrain, geoms)), { etat: "present", niveau: REGLES.agricole.niveau, regle: REGLES.agricole.regle });
    else if (!src.every(ok)) nonReleve(z, src, ok);
    if (territoire === "978") z.details.push("Saint-Martin : pas de PLU au Géoportail de l'urbanisme, registre parcellaire seul.");
    zonages.push(z);
  }

  // Une source non lue, même si une autre a répondu : le dire sur la ligne (« absent » ne vaut que pour ce qui a été lu).
  for (const z of zonages) { const nl = z.sources.filter((s) => s.etat === "non_lue"); if (nl.length && z.etat !== "non_releve") z.partiel = true; }
  const niveau = zonages.some((z) => z.niveau === "bloquant") ? "bloquant" : zonages.some((z) => z.niveau === "conditions") ? "conditions" : zonages.some((z) => z.etat === "non_releve" || z.partiel) ? "incomplet" : "compatible";
  return { couvert: true, territoire, territoire_nom: TERRITOIRES[territoire].nom, commune: String(commune || ""), insee: String(insee || ""), releve_le: quand, sources_verifiees_le: VERIFIE_LE,
    au_point: terrain.au_point, surface_terrain_m2: Math.round(terrain.surface), niveau, zonages, reserves: RESERVES };
}
