// Secteurs contraints du terrain (PPRN), zone restante, choix de l'implantation, références cadastrales, carte des aléas hors Martinique.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const lire = (f) => readFileSync(new URL("../" + f, import.meta.url), "utf8");
function charger(fichier, nom) { const w = {}; new Function("window", "document", lire(fichier))(w, undefined); return w[nom]; }
const C = charger("carte-aleas.js", "FidiCarteAleas");
const S = charger("secteurs.js", "FidiSecteurs");
globalThis.window = globalThis.window || {};
await import("../implantation.js");
const I = globalThis.window.FidiImplantation;

// Rectangle de 100 m × 60 m en Martinique.
const k = 111320 * Math.cos(14.5 * Math.PI / 180), dx = 100 / k, dy = 60 / 110540;
const terrain = { type: "Polygon", coordinates: [[[-61, 14.5], [-61 + dx, 14.5], [-61 + dx, 14.5 + dy], [-61, 14.5 + dy], [-61, 14.5]]] };
const ouest40 = { type: "Polygon", coordinates: [[[-61.001, 14.49], [-61 + dx * 0.4, 14.49], [-61 + dx * 0.4, 14.51], [-61.001, 14.51]]] };
const base = { geoms: [terrain], emprisePct: 30, reculVoie: 3, reculLimites: 3, niveaux: 2 };

test("UTM vers degrés : inverse exact de la conversion de la carte", () => {
  for (const [lon, lat] of [[-61.07067, 14.60259], [-60.9712, 14.5301], [-60.85, 14.78]]) {
    const u = C.geoVersUtm(lon, lat, 20), g = S.utmVersGeo(u[0], u[1], 20);
    assert.ok(Math.abs(g[0] - lon) < 1e-7 && Math.abs(g[1] - lat) < 1e-7);
  }
});

test("lecture du GML : polygones avec trous ; une erreur du service n'est jamais « aucun contour »", () => {
  const gml = '<wfs:FeatureCollection><gml:featureMember><gml:Polygon srsName="EPSG:32620"><gml:exterior><gml:LinearRing><gml:posList srsDimension="2">718000 1607000 718100 1607000 718100 1607100 718000 1607100 718000 1607000</gml:posList></gml:LinearRing></gml:exterior>' +
    '<gml:interior><gml:LinearRing><gml:posList srsDimension="2">718040 1607040 718060 1607040 718060 1607060 718040 1607040</gml:posList></gml:LinearRing></gml:interior></gml:Polygon></gml:featureMember></wfs:FeatureCollection>';
  const p = S.lireGml(gml, 20);
  assert.equal(p.length, 1); assert.equal(p[0].length, 2); assert.equal(p[0][0].length, 5);
  assert.ok(p[0][0][0][0] < -60.9 && p[0][0][0][0] > -61.1 && p[0][0][0][1] > 14.5 && p[0][0][0][1] < 14.6);
  assert.deepEqual(S.lireGml("<wfs:FeatureCollection></wfs:FeatureCollection>", 20), []);
  assert.equal(S.lireGml("<ows:ExceptionReport>…</ows:ExceptionReport>", 20), null);
  assert.equal(S.lireGml("", 20), null);
});

test("codes du PPRN : rouge, violet et orange retirés d'office, jaune et gris gardés ; requête filtrée par code", () => {
  const effet = Object.fromEntries(S.CODES_PPRN.map((c) => [c.code, c.effet]));
  for (const c of ["3", "4", "2", "55", "77", "88", "99"]) assert.equal(effet[c], "retire", c);
  for (const c of ["1", "22"]) assert.notEqual(effet[c], "retire", c);
  assert.ok(S.CODES_PPRN.filter((c) => c.sousConditions).every((c) => /orange/.test(c.nom)));
  const u = decodeURIComponent(S.urlPprn("3", [717900, 1607000, 718700, 1607500]));
  assert.match(u, /SERVICE=WFS/); assert.match(u, /<Literal>3<\/Literal>/); assert.match(u, /717900\.0,1607000\.0 718700\.0,1607500\.0/);
  assert.equal(S.enMartinique(S.emprise([terrain])), true);
  assert.equal(S.enMartinique([4.35, 43.83, 4.36, 43.84]), false);
});

test("secteur retiré : ôté du terrain, l'emprise et le plancher portent sur le reste, aucun bâtiment dedans", () => {
  const sans = I.compute(base);
  const avec = I.compute({ ...base, secteurs: [{ cle: "pprn-3", nom: "Zone rouge", retire: true, geom: ouest40 }] });
  assert.equal(Math.round(sans.surface), 6000); assert.equal(sans.retire_m2, 0); assert.equal(Math.round(sans.restant_m2), 6000);
  assert.ok(Math.abs(avec.retire_m2 - 2400) < 60, String(avec.retire_m2));
  assert.ok(Math.abs(avec.restant_m2 - 3600) < 60);
  assert.ok(Math.abs(avec.emprise_max_m2 - avec.restant_m2 * 0.3) < 1e-6);
  assert.ok(avec.constructible_m2 < sans.constructible_m2 && avec.sdp < sans.sdp && avec.nb < sans.nb && avec.nb > 0);
  // Les bâtiments restent à l'est de la limite du secteur (40 m depuis le bord ouest).
  const cos = Math.cos(avec.angle), sin = Math.sin(avec.angle);
  avec.batiments.forEach((b) => [[b.i, b.j], [b.i + b.w, b.j + b.h]].forEach(([i, j]) => {
    const u = avec.origine[0] + i * avec.cell, v = avec.origine[1] + j * avec.cell, x = u * cos - v * sin;
    assert.ok(x > -50 + 40 - 1, "bâtiment dans le secteur retiré : x=" + x);
  }));
  assert.equal(avec.secteurs.length, 1); assert.ok(avec.secteurs[0].runs.length > 0);
});

test("secteur gardé : mesuré et dessiné, sans effet sur le potentiel ; secteur hors du terrain : ignoré", () => {
  const sans = I.compute(base);
  const garde = I.compute({ ...base, secteurs: [{ cle: "pprn-1", nom: "Zone jaune", retire: false, geom: ouest40 }] });
  assert.equal(garde.retire_m2, 0); assert.equal(garde.nb, sans.nb); assert.equal(garde.sdp, sans.sdp);
  assert.ok(Math.abs(garde.secteurs[0].m2 - 2400) < 60);
  const loin = { type: "Polygon", coordinates: [[[-60.9, 14.6], [-60.89, 14.6], [-60.89, 14.61], [-60.9, 14.61]]] };
  const hors = I.compute({ ...base, secteurs: [{ cle: "x", retire: true, geom: loin }] });
  assert.equal(hors.secteurs.length, 0); assert.equal(hors.retire_m2, 0); assert.equal(hors.nb, sans.nb);
});

test("implantation non appliquée : surfaces gardées, ni bâtiment, ni voirie, ni stationnement", () => {
  const oui = I.compute({ ...base, voirie: true }), non = I.compute({ ...base, voirie: true, implanter: false });
  assert.equal(oui.implantation, true); assert.ok(oui.nb > 0 && oui.voirie);
  assert.equal(non.implantation, false); assert.equal(non.nb, 0); assert.equal(non.batiments.length, 0); assert.equal(non.voirie, null); assert.equal(non.places, 0);
  assert.equal(non.constructible_m2, oui.constructible_m2); assert.ok(non.sdp > 0);
  const t = I.agreger([oui, non]);
  assert.equal(t.implantation, false); assert.equal(Math.round(t.restant_m2), 12000);
});

test("schéma : référence et contenance toujours écrites, parcelles voisines nommées, secteur dessiné", () => {
  const voisine = { ref: "B 324", geom: { type: "Polygon", coordinates: [[[-61 + dx, 14.5], [-61 + 1.07 * dx, 14.5], [-61 + 1.07 * dx, 14.5 + dy], [-61 + dx, 14.5 + dy]]] } };
  const r = I.compute({ ...base, noms: ["B 0128"], contenances: [6000], voisines: [voisine], secteurs: [{ cle: "pprn-3", nom: "Zone rouge", couleur: "#e03131", retire: true, geom: ouest40 }] });
  const s = I.svg(r);
  assert.ok(s.includes(">B 0128<"), "référence"); assert.ok(/>6.000 m²</.test(s), "contenance"); assert.ok(s.includes(">B 324<"), "voisine");
  assert.ok(s.includes('fill="#e03131" fill-opacity=".6"'), "secteur");
});

test("écran : bouton d'implantation, cases des secteurs, états de lecture distincts, module chargé", () => {
  const js = lire("implantation.js"), html = lire("index.html");
  assert.match(js, /data-impl-implanter/); assert.match(js, /impl-secteur/);
  for (const e of ["'attente'", "'echec'", "'partiel'", "'hors'"]) assert.ok(js.includes("e === " + e), e);
  assert.match(js, /ne tient pas compte des zones de risque/);
  assert.match(html, /<script src="\/secteurs\.js" defer>/);
  assert.ok(html.indexOf("/carte-aleas.js") < html.indexOf("/secteurs.js"));
});

test("carte des aléas hors Martinique : couches Géorisques selon le territoire, branchée dans le repli", () => {
  const fr = C.couchesGeorisques("30189").map((c) => c.cle), gy = C.couchesGeorisques("97302").map((c) => c.cle);
  assert.ok(fr.includes("SUPGPU") && fr.includes("ALEA_SYNT_01_02MOY_FXX") && fr.includes("ALEARG"));
  assert.ok(gy.includes("ALEA_SYNT_03_02MOY_GUY") && !gy.some((c) => /ALEA_SYNT_01/.test(c)));
  assert.ok(!fr.some((c) => c.includes("{T}")));
  assert.equal(C.couchesGeorisques("30189").filter((c) => c.actif).length, 1);
  assert.match(C.urlLegende("ALEARG", true), /^https:\/\/www\.georisques\.gouv\.fr\/services\?SERVICE=WMS/);
  assert.match(C.urlLegende("alea_inondation"), /mapserv\.pprn972\.fr/);
  const html = lire("index.html"), i = html.indexOf("async function renderAleasGeorisques");
  const bloc = html.slice(i, i + 9000);
  assert.ok(bloc.includes("FidiCarteAleas.monter(") && bloc.includes("source:'georisques'") && bloc.includes('id="aleasCarte"'), "carte non branchée hors Martinique");
});
