// Contrôle des zonages réglementaires : vraie fonction controler() avec de fausses lectures (aucun réseau).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
process.env.JWT_SECRET = process.env.JWT_SECRET || "secret-de-test-suffisamment-long-0123456789";
const Z = await import("../netlify/functions/_zonages.mjs");
const C = await import("../netlify/functions/_zonages_sources.mjs");
const H = await import("../netlify/functions/zonages.mjs");
const lire = (f) => fs.readFileSync(new URL("../" + f, import.meta.url), "utf8");

// Terrain d'essai : carré de 100 m de côté, coin sud-ouest en (x, y) UTM.
const carre = (x, y, cote = 100, zone = 20) => ({ type: "Polygon", coordinates: [[[x, y], [x + cote, y], [x + cote, y + cote], [x, y + cote], [x, y]].map(([a, b]) => Z.utmVersGeo(a, b, zone))] });
const obj = (geometry, properties = {}) => ({ type: "Feature", geometry, properties });
const X = 713700, Y = 1617500;                       // Martinique
const rien = { ok: true, features: [] };
const lecture = (reponses) => async (cle) => (cle in reponses ? reponses[cle] : rien);
const z = (r, cle) => r.zonages.find((v) => v.cle === cle);

test("projection : aller-retour UTM, et point connu (Bellefontaine)", () => {
  const [lon, lat] = Z.utmVersGeo(697500, 1623250, 20);
  assert.ok(Math.abs(lon + 61.16593) < 1e-4 && Math.abs(lat - 14.67562) < 1e-4);
  const [x, y] = Z.geoVersUtm(lon, lat, 20);
  assert.ok(Math.abs(x - 697500) < 0.01 && Math.abs(y - 1623250) < 0.01);
  const g = Z.geoVersUtm(...Z.utmVersGeo(359800, 542200, 22), 22);
  assert.ok(Math.abs(g[0] - 359800) < 0.01 && Math.abs(g[1] - 542200) < 0.01, "Guyane, fuseau 22");
});

test("territoires : 971, 972, 973, 978 seulement", async () => {
  assert.deepEqual(["97209", "97113", "97302", "97801", "31555", ""].map(Z.territoireDe), ["972", "971", "973", "978", "", ""]);
  const r = await Z.controler({ terrain: { type: "Point", coordinates: [1.44, 43.6] }, insee: "31555" }, lecture({}));
  assert.equal(r.couvert, false);
});

test("rien sur le terrain et toutes les sources lues : absent partout, niveau compatible", async () => {
  const r = await Z.controler({ terrain: carre(X, Y), insee: "97213", commune: "Le Lamentin" }, lecture({}));
  assert.deepEqual(r.zonages.map((v) => [v.cle, v.etat]), [["foret", "absent"], ["pas", "absent"], ["archeo", "absent"], ["agricole", "absent"]]);
  assert.equal(r.niveau, "compatible");
  assert.ok(Math.abs(r.surface_terrain_m2 - 10000) < 60, "surface du terrain : " + r.surface_terrain_m2);
  assert.match(z(r, "archeo").details[0], /Aucun arrêté de zonage archéologique publié/);
  assert.ok(r.reserves.length >= 3 && r.zonages.every((v) => v.sources.length && v.sources.every((s) => s.date === C.VERIFIE_LE)), "source et date sur chaque ligne");
});

test("« non relevé » n'est jamais « absent » : une source coupée le dit, avec sa raison", async () => {
  const coupe = { ok: false, raison: "le service n'a pas répondu à temps" };
  const r = await Z.controler({ terrain: carre(X, Y), insee: "97213" }, lecture({ foret_ign: coupe, littoral_ign: coupe, agri_plu: coupe }));
  assert.equal(z(r, "foret").etat, "non_releve");
  assert.equal(z(r, "pas").etat, "non_releve");
  assert.equal(z(r, "agricole").etat, "non_releve", "le registre parcellaire a répondu, pas le PLU : relevé incomplet, donc pas « absent »");
  assert.match(z(r, "agricole").details[0], /Rien relevé dans : Géoplateforme IGN\. Une autre source n'a pas répondu/);
  assert.equal(z(r, "foret").sources[0].raison, "le service n'a pas répondu à temps");
  assert.equal(r.niveau, "incomplet");
  const leve = await Z.controler({ terrain: carre(X, Y), insee: "97213" }, async () => { throw new Error("panne"); });
  assert.deepEqual(leve.zonages.filter((v) => v.cle !== "archeo").map((v) => v.etat), ["non_releve", "non_releve", "non_releve"]);
});

test("forêt publique : présente, mesurée, bloquante ; domaniale ou non selon cdom_frt", async () => {
  const moitie = carre(X + 50, Y);                    // couvre la moitié est du terrain
  const r = await Z.controler({ terrain: carre(X, Y), insee: "97213" }, lecture({ foret_ign: { ok: true, features: [obj(moitie, { llib_frt: "Forêt du Morne", cdom_frt: "NON" })] } }));
  const f = z(r, "foret");
  assert.equal(f.etat, "present"); assert.equal(f.niveau, "bloquant"); assert.equal(r.niveau, "bloquant");
  assert.ok(f.pct >= 47 && f.pct <= 53, "environ la moitié : " + f.pct + " %");
  assert.match(f.details[0], /Forêt du Morne — autre forêt publique/);
  const d = await Z.controler({ terrain: carre(X, Y), insee: "97213" }, lecture({ foret_ign: { ok: true, features: [obj(moitie, { llib_frt: "Forêt du Littoral", cdom_frt: "OUI" })] } }));
  assert.match(z(d, "foret").details[0], /forêt domaniale \(domaine de l'État\)/);
  const loin = await Z.controler({ terrain: carre(X, Y), insee: "97213" }, lecture({ foret_ign: { ok: true, features: [obj(carre(X + 400, Y), { llib_frt: "Ailleurs" })] } }));
  assert.equal(z(loin, "foret").etat, "absent", "une forêt dans la marge de recherche mais hors du terrain ne compte pas");
});

test("50 pas : bande calculée de 81,20 m, toujours dite indicative", async () => {
  const rivage = (x) => ({ ok: true, features: [obj({ type: "LineString", coordinates: [Z.utmVersGeo(x, Y - 300, 20), Z.utmVersGeo(x, Y + 400, 20)] })] });
  const pres = await Z.controler({ terrain: carre(X, Y), insee: "97213" }, lecture({ littoral_ign: rivage(X - 31.2) }));
  const p = z(pres, "pas");
  assert.equal(p.etat, "present"); assert.equal(p.indicatif, true); assert.equal(p.niveau, "conditions");
  assert.ok(p.pct >= 47 && p.pct <= 53, "la bande couvre 50 m sur 100 : " + p.pct + " %");
  assert.match(p.details[0], /indicatif/);
  const loin = await Z.controler({ terrain: carre(X, Y), insee: "97213" }, lecture({ littoral_ign: rivage(X - 120) }));
  assert.equal(z(loin, "pas").etat, "absent"); assert.match(z(loin, "pas").details[0], /hors de la bande calculée/);
});

test("50 pas en Guadeloupe : la délimitation officielle passe avant la bande calculée", async () => {
  const G = [660000, 1792500];
  const officiel = { ok: true, features: [obj(carre(G[0], G[1], 30), { type_de_zone_01: "zone urbaine", gestion: "Agence des 50 pas" })] };
  const r = await Z.controler({ terrain: carre(G[0], G[1]), insee: "97113" }, lecture({ pas_karugeo: officiel, littoral_ign: { ok: false, raison: "coupée" } }));
  const p = z(r, "pas");
  assert.equal(p.etat, "present"); assert.equal(p.indicatif, false);
  assert.match(p.details[0], /Délimitation officielle \(DEAL\) — zone urbaine, gestion : Agence des 50 pas/);
  const sans = await Z.controler({ terrain: carre(G[0], G[1]), insee: "97113" }, lecture({ littoral_ign: { ok: false, raison: "coupée" } }));
  assert.equal(z(sans, "pas").etat, "absent", "la couche officielle a répondu : rien sur le terrain");
  const aucun = await Z.controler({ terrain: carre(G[0], G[1]), insee: "97113" }, lecture({ pas_karugeo: { ok: false }, littoral_ign: { ok: false } }));
  assert.equal(z(aucun, "pas").etat, "non_releve");
});

test("archéologie en Martinique : arrêté existant, carte en PDF à lire", async () => {
  const r = await Z.controler({ terrain: carre(697300, 1623000), insee: "97234", commune: "Bellefontaine" }, lecture({}));
  const a = z(r, "archeo");
  assert.equal(a.etat, "arrete_carte"); assert.equal(a.niveau, "conditions");
  assert.match(a.details[0], /n° 2016-97234-ZPPA du 8 septembre 2016/);
  assert.match(a.lien, /^https:\/\/www\.culture\.gouv\.fr\//);
  assert.equal(r.niveau, "conditions");
});

test("archéologie en Martinique : cartes en PDF de la DAC, celle de la commune d'abord, les cinq toujours proposées", async () => {
  const r = await Z.controler({ terrain: carre(697300, 1623000), insee: "97234", commune: "Bellefontaine" }, lecture({}));
  const c = z(r, "archeo").cartes;
  assert.equal(c.length, 5); assert.equal(c[0].commune, "Bellefontaine"); assert.equal(c[0].ici, true);
  assert.equal(c.filter((x) => x.ici).length, 1);
  for (const x of c) { assert.match(x.url, /^https:\/\/www\.culture\.gouv\.fr\/mc\/content\/download\/\d+\/file\/[^ "<>]+\.pdf\?/); assert.ok(x.arrete); }
  assert.match(z(r, "archeo").details[1], /Carte publiée en PDF, à la suite de l'arrêté/);
  // Commune sans arrêté : aucune carte « ici », mais les cinq zonages de l'île restent accessibles.
  const s = await Z.controler({ terrain: carre(697300, 1623000), insee: "97221", commune: "Rivière-Salée" }, lecture({}));
  const cs = z(s, "archeo").cartes;
  assert.equal(cs.length, 5); assert.equal(cs.filter((x) => x.ici).length, 0);
  assert.deepEqual(cs.map((x) => x.commune), ["Bellefontaine", "Fort-de-France", "Les Anses-d'Arlet", "Les Trois-Îlets", "Saint-Pierre"]);
  // Guadeloupe : un PDF par commune (préfecture), 24 communes ; l'arrêté général pour les communes sans zonage.
  const g = await Z.controler({ terrain: carre(660000, 1792500), insee: "97113" }, lecture({}));
  const cg = z(g, "archeo").cartes;
  assert.equal(cg.length, 24); assert.equal(cg[0].commune, "Le Gosier"); assert.equal(cg[0].ici, true); assert.equal(cg.filter((x) => x.ici).length, 1);
  for (const x of cg) assert.match(x.url, /^https:\/\/www\.guadeloupe\.gouv\.fr\/contenu\/telechargement\/\d+\/\d+\/file\/[^ "<>]+\.pdf$/);
  assert.match(z(g, "archeo").documents[0].titre, /2004-361/);
  const g0 = await Z.controler({ terrain: carre(660000, 1792500), insee: "97109" }, lecture({}));
  assert.equal(z(g0, "archeo").cartes.filter((x) => x.ici).length, 0);
  // Saint-Martin : un seul fichier, celui de la collectivité.
  const sm = await Z.controler({ terrain: carre(660000, 1792500), insee: "97801" }, lecture({}));
  assert.equal(z(sm, "archeo").cartes.length, 1); assert.equal(z(sm, "archeo").cartes[0].ici, true); assert.match(z(sm, "archeo").cartes[0].arrete, /2005-1719/);
  // Guyane : carte en annexe (catalogue GéoGuyane), arrêté à part.
  const gy = await Z.controler({ terrain: carre(350000, 545000), insee: "97302" }, lecture({}));
  const cy = z(gy, "archeo").cartes;
  assert.equal(cy.length, 2); assert.equal(cy[0].commune, "Cayenne"); assert.match(cy[0].url, /catalogue\.geoguyane\.fr.*Annexe1\.pdf$/); assert.match(cy[0].arrete_url, /2019-054_Arrete_ZPPA_Cayenne\.pdf$/);
  const js = await (await import("node:fs/promises")).readFile(new URL("../zonages.js", import.meta.url), "utf8");
  assert.match(js, /function cartesHtml\(z\)/); assert.match(js, /Ouvrir la carte de /);
});

test("archéologie en Guadeloupe et à Saint-Martin : carte numérique indicative, règle selon la commune", async () => {
  const G = [660000, 1792500], zone = { ok: true, features: [obj(carre(G[0], G[1], 40), { prot_objet: "Zone de forte sensibilité archéologique" })] };
  const dans = await Z.controler({ terrain: carre(G[0], G[1]), insee: "97113" }, lecture({ zppa_karugeo: zone }));
  assert.equal(z(dans, "archeo").etat, "present"); assert.equal(z(dans, "archeo").indicatif, true);
  const hors = await Z.controler({ terrain: carre(G[0], G[1]), insee: "97113" }, lecture({}));
  assert.equal(z(hors, "archeo").etat, "absent"); assert.match(z(hors, "archeo").details[0], /assise foncière de plus de 10 000 m²/);
  const sansZonage = await Z.controler({ terrain: carre(G[0], G[1]), insee: "97109" }, lecture({}));
  assert.match(z(sansZonage, "archeo").details[0], /arrêté n° 2004-361 du 23 mars 2004/);
  const panne = await Z.controler({ terrain: carre(G[0], G[1]), insee: "97113" }, lecture({ zppa_karugeo: { ok: false, raison: "coupée" } }));
  assert.equal(z(panne, "archeo").etat, "arrete_carte", "commune à zonage, carte illisible : jamais « absent »");
  const sm = await Z.controler({ terrain: carre(490000, 2000000), insee: "97801" }, lecture({ zppa_karugeo: { ok: true, features: [obj(carre(490000, 2000000, 60))] } }));
  assert.match(z(sm, "archeo").details[0], /arrêté n° 2005-1719 du 6 octobre 2005/);
});

test("archéologie en Guyane : Rémire-Montjoly sur carte, Cayenne en PDF, ailleurs droit commun", async () => {
  const T = [359500, 541900], t = carre(T[0], T[1], 100, 22);
  const zone = { ok: true, features: [obj(carre(T[0], T[1], 100, 22), { nom: "MASSIF DU MAHURY", seuil_m2: 500 })] };
  const rm = await Z.controler({ terrain: t, insee: "97309" }, lecture({ zppa_remire: zone }));
  assert.equal(z(rm, "archeo").etat, "present");
  assert.match(z(rm, "archeo").details[0], /Zone « MASSIF DU MAHURY » — dossier transmis à partir de 500 m²/);
  assert.equal((await Z.controler({ terrain: t, insee: "97309" }, lecture({})).then((r) => z(r, "archeo"))).etat, "absent");
  assert.equal((await Z.controler({ terrain: t, insee: "97302" }, lecture({ zppa_remire: zone })).then((r) => z(r, "archeo"))).etat, "arrete_carte", "Cayenne : la couche de Rémire ne s'applique pas");
  assert.match((await Z.controler({ terrain: t, insee: "97307" }, lecture({})).then((r) => z(r, "archeo"))).details[0], /Aucun arrêté de zonage archéologique trouvé/);
});

test("zone agricole : zone A du PLU (pas AU), parcelle déclarée ; coordonnées en mètres reprojetées", async () => {
  const t = carre(X, Y), plu = (type) => ({ ok: true, features: [obj(t, { typezone: type, libelle: type === "A" ? "A1" : "1AU" })] });
  assert.equal(z(await Z.controler({ terrain: t, insee: "97213" }, lecture({ agri_plu: plu("AU") })), "agricole").etat, "absent", "AU = à urbaniser, pas agricole");
  const a = z(await Z.controler({ terrain: t, insee: "97213" }, lecture({ agri_plu: plu("A"), agri_rpg: { ok: true, features: [obj(t, { code_cultu: "CSA", surf_parc: 1.2 })] } })), "agricole");
  assert.equal(a.etat, "present"); assert.ok(a.pct >= 97);
  assert.deepEqual(a.details.map((d) => d.split(" — ")[0]), ["Zone agricole du PLU", "Parcelle agricole déclarée (registre parcellaire)"]);
  const enMetres = { type: "Polygon", coordinates: [[[X, Y], [X + 100, Y], [X + 100, Y + 100], [X, Y + 100], [X, Y]]] };
  const geo = Z.versGeo(enMetres, "urn:ogc:def:crs:EPSG::32620", "971");
  assert.ok(Math.abs(geo.coordinates[0][0][0] - t.coordinates[0][0][0]) < 1e-9, "géométrie rendue en UTM ramenée en longitude / latitude");
  assert.equal(Z.versGeo(t, "", "971"), t, "déjà en degrés : inchangée");
});

test("sans contour : contrôle au point de l'adresse, signalé", async () => {
  const r = await Z.controler({ terrain: { type: "Point", coordinates: Z.utmVersGeo(X, Y, 20) }, insee: "97213" }, lecture({}));
  assert.equal(r.au_point, true); assert.ok(r.surface_terrain_m2 >= 380 && r.surface_terrain_m2 <= 420);
  assert.match((await Z.controler({ terrain: null, insee: "97213" }, lecture({}))).erreur, /contour du terrain/);
});

test("appels : IGN en sud, ouest, nord, est ; deux formes pour les plateformes régionales", () => {
  assert.match(H.urlIgn("BDTOPO_V3:limite_terre_mer", [-61.2, 14.6, -61.1, 14.7]), /&BBOX=14\.6,-61\.2,14\.7,-61\.1,urn:ogc:def:crs:EPSG::4326$/);
  const u = H.urlsRegion("https://datacarto.karugeo.fr/wfs", "cinquantepasgeometriques", [1, 2, 3, 4], 5490);
  assert.match(u[0], /typeName=cinquantepasgeometriques&.*outputFormat=application\/json&bbox=1,2,3,4,EPSG:5490$/);
  assert.match(u[1], /typeName=ms:cinquantepasgeometriques&.*outputFormat=geojson&srsName=EPSG:5490&bbox=1,2,3,4$/);
});

test("catalogue : données seulement, chaque couche a son service, aucune clé ni adresse e-mail", () => {
  const src = lire("netlify/functions/_zonages_sources.mjs");
  assert.doesNotMatch(src, /\bfunction\b|=>|\bfetch\(|@[a-z0-9-]+\.[a-z]{2,}/i);
  for (const [k, c] of Object.entries(C.COUCHES)) { assert.ok(C.SERVICES[c.service], k); assert.ok(["foret", "pas", "archeo", "agricole"].includes(c.zonage), k); assert.ok(c.territoires.every((t) => C.TERRITOIRES[t]), k); }
  assert.equal(C.ARCHEO["971"].avec_zonage.length, 24);
  assert.deepEqual(Object.keys(C.ARCHEO["972"].communes).sort(), ["97202", "97209", "97225", "97231", "97234"]);
  assert.equal(C.LARGEUR_50_PAS_M, 81.2);
});

test("route : session avant tout, redirection avant la règle générale", () => {
  const js = lire("netlify/functions/zonages.mjs");
  assert.ok(js.indexOf("if (!me) return authResp(401") < js.indexOf("JSON.parse(event.body"), "aucune lecture de la demande sans session");
  const toml = lire("netlify.toml"), ici = toml.indexOf('from   = "/api/zonages"');
  assert.ok(ici > 0 && ici < toml.search(/from\s*=\s*"\/\*"/));
});

test("zonage trouvé alors qu'une autre source est coupée : présent, et la source non lue est signalée", async () => {
  const G = [699500, 1788600], t = carre(G[0], G[1]);
  const r = await Z.controler({ terrain: t, insee: "97110" }, lecture({ foret_ign: { ok: true, features: [obj(t, { llib_frt: "Forêt du Littoral", cdom_frt: "OUI" })] }, foret_karugeo: { ok: false, raison: "le service a répondu 401" } }));
  const f = z(r, "foret");
  assert.equal(f.etat, "present"); assert.equal(f.partiel, true);
  assert.deepEqual(f.sources.map((s) => s.etat), ["lue", "non_lue"]);
});

test("écran : un relevé fait au point n'est pas réutilisé quand le contour est connu ; le rapport dit l'état, la source et les réserves", () => {
  const js = lire("zonages.js");
  assert.match(js, /!\(geometrie && \(d\.zonages\.au_point \|\| \(d\.zonages\.parcelles \|\| 1\) !== t\.parcelles\)\)/);
  const w = {}; new Function("window", "document", js)(w, undefined);
  const html = w.FidiZonages.htmlRapport({ couvert: true, territoire_nom: "Martinique", commune: "Bellefontaine", releve_le: "2026-12-11T10:00:00Z", niveau: "bloquant", surface_terrain_m2: 4900, reserves: ["Contrôle indicatif."],
    zonages: [{ cle: "foret", titre: "Forêt publique (ONF)", etat: "present", surface_m2: 2400, pct: 49, details: ["Forêt du Littoral"], regle: "Aucune emprise sans accord.", niveau: "bloquant", sources: [{ nom: "Géoplateforme IGN", etat: "lue" }] },
      { cle: "pas", titre: "50 pas géométriques", etat: "non_releve", details: [], sources: [{ nom: "Géoplateforme IGN", etat: "non_lue", raison: "le service n'a pas répondu à temps" }] }] });
  for (const attendu of ["Présent", "49 % du terrain", "Non relevé", "non lue : le service n&#39;a pas répondu à temps", "Bloquant", "Contrôle indicatif.", "Source : Géoplateforme IGN"]) assert.ok(html.includes(attendu), attendu);
  assert.equal(w.FidiZonages.htmlRapport({ couvert: false }), "");
  assert.deepEqual(["97209", "97113", "97302", "97801", "31555"].map(w.FidiZonages.couvert), [true, true, true, true, false]);
});
