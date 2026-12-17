// Carte interactive des aléas (PPRN Martinique) et contrôle des zonages sur toutes les parcelles du terrain.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { geoVersUtm as utmServeur } from "../netlify/functions/_zonages.mjs";

const lire = (f) => readFileSync(new URL("../" + f, import.meta.url), "utf8");
function charger(fichier, nom) { const w = {}; new Function("window", "document", lire(fichier))(w, undefined); return w[nom]; }
const C = charger("carte-aleas.js", "FidiCarteAleas");
const Z = charger("zonages.js", "FidiZonages");

test("carte des aléas : la conversion en UTM est la même que celle du serveur", () => {
  for (const [lon, lat] of [[-60.971, 14.531], [-61.07, 14.61], [-60.88, 14.78]]) {
    const a = C.geoVersUtm(lon, lat, 20), b = utmServeur(lon, lat, 20);
    assert.ok(Math.abs(a[0] - b[0]) < 0.001 && Math.abs(a[1] - b[1]) < 0.001);
  }
});

test("carte des aléas : une dalle tournée par rapport à la grille UTM est recalée sur ses quatre coins", () => {
  // Dalle de 256 px, 300 m de côté, tournée de 0,5° (ordre de grandeur de la Martinique).
  const a = 0.5 * Math.PI / 180, cote = 300, no = [718000, 1607300];
  const ne = [no[0] + cote * Math.cos(a), no[1] + cote * Math.sin(a)], so = [no[0] + cote * Math.sin(a), no[1] - cote * Math.cos(a)];
  const se = [ne[0] + so[0] - no[0], ne[1] + so[1] - no[1]];
  const c = C.calage([no, ne, so, se], 256);
  assert.ok(c.bbox[0] <= Math.min(no[0], so[0]) && c.bbox[2] >= Math.max(ne[0], se[0]) && c.bbox[1] <= Math.min(so[1], se[1]) && c.bbox[3] >= Math.max(no[1], ne[1]));
  const versDalle = ([e, n]) => { const u = (e - c.bbox[0]) / (c.bbox[2] - c.bbox[0]) * c.largeur, v = (c.bbox[3] - n) / (c.bbox[3] - c.bbox[1]) * c.hauteur;
    return [c.t[0] * u + c.t[2] * v + c.t[4], c.t[1] * u + c.t[3] * v + c.t[5]]; };
  for (const [coin, attendu] of [[no, [0, 0]], [ne, [256, 0]], [so, [0, 256]], [se, [256, 256]]]) {
    const p = versDalle(coin); assert.ok(Math.abs(p[0] - attendu[0]) < 0.01 && Math.abs(p[1] - attendu[1]) < 0.01, JSON.stringify(p));
  }
  // Sans recalage, le coin nord-est serait décalé de plus de 2 m : c'est ce que la transformation corrige.
  assert.ok(Math.abs(ne[1] - no[1]) > 2);
});

test("carte des aléas : images demandées au service officiel, en UTM 20, avec transparence", () => {
  const u = C.urlImage("zone_reglementaire", { bbox: [1, 2, 3, 4], largeur: 260, hauteur: 258 });
  assert.match(u, /^https:\/\/mapserv\.pprn972\.fr\//); assert.match(u, /CRS=EPSG:32620&BBOX=1,2,3,4&WIDTH=260&HEIGHT=258/); assert.match(u, /TRANSPARENT=true/);
  assert.equal(C.COUCHES[0].cle, "zone_reglementaire"); assert.equal(C.COUCHES.filter((c) => c.actif).length, 1);
  assert.ok(C.enMartinique(14.53, -60.97)); assert.ok(!C.enMartinique(16.25, -61.55));
});

test("carte des aléas : mêmes fonds et calques que la carte de l'étude, branchée dans l'écran", () => {
  const js = lire("carte-aleas.js"), html = lire("index.html");
  for (const nom of ["'Plan OSM'", "'Plan IGN'", "'Photo aérienne'", "'Cadastre'", "'Zonage PLU (urbanisme)'"]) { assert.ok(js.includes(nom), nom); assert.ok(html.includes(nom), nom); }
  assert.match(html, /<script src="\/carte-aleas\.js" defer><\/script>/); assert.match(html, /href="\/carte-aleas\.css"/);
  assert.match(html, /FidiCarteAleas\.monter\(document\.getElementById\('aleasCarte'\)/);
  assert.match(html, /FidiCarteAleas\.htmlImpression\(_ap/);          // le récapitulatif imprimé garde l'image fixe
  assert.ok(html.indexOf("/carte-aleas.css") < html.indexOf("/mobile.css"));
  assert.match(lire("mobile.css"), /\.al-carte\{height:300px;\}/);
  // Contours du terrain non cliquables : ils ne doivent pas capter les clics de la carte.
  assert.equal((js.match(/interactive: false/g) || []).length >= 3, true);
});

test("zonages : le contrôle porte sur la parcelle principale et les parcelles ajoutées", () => {
  const carre = (x, y) => ({ type: "Polygon", coordinates: [[[x, y], [x + 1, y], [x + 1, y + 1], [x, y + 1], [x, y]]] });
  const seul = Z.terrainComplet(carre(0, 0), []);
  assert.equal(seul.parcelles, 1); assert.equal(seul.geometrie.type, "Polygon");
  const t = Z.terrainComplet(carre(0, 0), [{ type: "Feature", geometry: carre(2, 0) }, { type: "Feature", geometry: { type: "MultiPolygon", coordinates: [carre(4, 0).coordinates, carre(6, 0).coordinates] } }, { type: "Feature", geometry: null }]);
  assert.equal(t.parcelles, 3); assert.equal(t.sans_contour, 1);
  assert.equal(t.geometrie.type, "MultiPolygon"); assert.equal(t.geometrie.coordinates.length, 4);
  assert.equal(Z.terrainComplet(null, [{ geometry: carre(1, 1) }]).parcelles, 0);     // sans parcelle principale : contrôle au point
  assert.match(Z.portee({ parcelles: 3, surface_terrain_m2: 2400 }), /sur le contour des 3 parcelles du terrain, environ 2.400 m²/);
  assert.match(Z.portee({ parcelles: 2, sans_contour: 1, surface_terrain_m2: 10 }), /1 parcelle ajoutée non contrôlée/);
  assert.match(Z.portee({ surface_terrain_m2: 10 }), /sur le contour de la parcelle,/);
  assert.match(lire("index.html"), /feats\.length && _zg\.parcelleGeom && window\.FidiZonages/);
});

test("carte des aléas : le document imprimé reprend la carte affichée, sa légende et dit ce qu'elle montre", () => {
  const vue = { image: "data:image/jpeg;base64,AAAA", fond: "Plan IGN", calques: ["Zonage réglementaire PPRN", "Cadastre"], contours: 2,
    legendes: [{ nom: "Zonage réglementaire PPRN", url: C.urlLegende("zone_reglementaire") }] };
  const t = C.texteVue(vue);
  assert.match(t, /fond : Plan IGN/); assert.match(t, /Zonage réglementaire PPRN, Cadastre/); assert.match(t, /rose/); assert.match(t, /violet/);
  assert.doesNotMatch(C.texteVue({ ...vue, contours: 1 }), /violet/); assert.doesNotMatch(C.texteVue({ ...vue, contours: 0 }), /rose/);
  const h = C.htmlVue(vue);
  assert.match(h, /class="al-vue" src="data:image\/jpeg/); assert.match(h, /GetLegendGraphic&amp;LAYER=zone_reglementaire/);
  assert.doesNotMatch(h, /loading="lazy"/);   // une image différée ne se charge pas dans une fenêtre d'impression
  assert.doesNotMatch(C.htmlVue(vue, { sansLegende: true }), /al-vue-legende"/);
  assert.equal(C.htmlVue(null), ""); assert.equal(C.htmlVue({}), "");
  // Sans copie possible, l'image fixe du service reste le repli ; les trois documents sont branchés sur la vue de l'écran.
  const src = lire("carte-aleas.js");
  assert.match(src, /img\.crossOrigin = 'anonymous'/); assert.equal((src.match(/crossOrigin: 'anonymous'/g) || []).length, 5);
  assert.match(src, /else if \(image\) zone\.innerHTML/);
  assert.match(lire("rapport-a4.js"), /FidiCarteAleas\.vue\(\)/); assert.match(lire("avis-valeur.js"), /FidiCarteAleas\.vue\(\{ largeur: 900/);
});
