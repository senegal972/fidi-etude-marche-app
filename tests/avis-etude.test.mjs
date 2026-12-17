// Avis de valeur — reprise du travail de l'étude (1.70.0) : cellules vides complétées sans écraser une saisie,
// champs remplis d'office, terrain (abattement de contenance partagé par les deux rubriques, pas de construction fictive),
// bien bâti sans valeur de terrain (« Sol + construction » non utilisée).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

function charger() {
  const memoire = new Map();
  const localStorage = {
    getItem: (k) => (memoire.has(k) ? memoire.get(k) : null), setItem: (k, v) => memoire.set(k, String(v)),
    removeItem: (k) => memoire.delete(k), key: (i) => [...memoire.keys()][i] ?? null, get length() { return memoire.size; },
  };
  const noeud = () => ({ addEventListener() {}, appendChild() {}, setAttribute() {}, style: {}, classList: { add() {}, remove() {}, toggle() {} } });
  const document = { addEventListener() {}, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [],
    createElement: noeud, body: noeud(), head: noeud(), documentElement: noeud() };
  const window = { localStorage, document, addEventListener() {}, location: { search: "", hash: "", href: "http://localhost/" }, navigator: { userAgent: "test" } };
  window.window = window;
  const ctx = vm.createContext({ window, document, localStorage, navigator: window.navigator, location: window.location,
    console, setTimeout, clearTimeout, setInterval() {}, clearInterval() {}, fetch: () => Promise.reject(new Error("réseau coupé")) });
  vm.runInContext(readFileSync(new URL("../avis-valeur.js", import.meta.url), "utf8"), ctx, { filename: "avis-valeur.js" });
  return window.AvisValeur;
}
const AV = charger();

test("cellules vides complétées depuis l'étude, saisies conservées", () => {
  const actuel = AV._defaut(), neuf = AV._defaut();
  actuel.marche.commentaire = "Mon commentaire";
  actuel.cadastre.shobAutorisee = "999";
  actuel.bien.statut = "libre";
  Object.assign(neuf.marche, { moyenneMoyen: 250, commentaire: "Texte de l'étude" });
  Object.assign(neuf.cadastre, { shobAutorisee: "733", zonage: "U — UVB2" });
  Object.assign(neuf.bien, { prixVente: 500000, statut: "occupe", commune: "Fort-de-France" });
  neuf.metadata.client = "Autre client";
  const n = AV._completer(actuel, neuf);
  assert.equal(actuel.marche.moyenneMoyen, 250, "cellule vide complétée");
  assert.equal(actuel.cadastre.zonage, "U — UVB2");
  assert.equal(actuel.bien.commune, "Fort-de-France");
  assert.equal(actuel.marche.commentaire, "Mon commentaire", "une saisie n'est jamais remplacée");
  assert.equal(actuel.cadastre.shobAutorisee, "999");
  assert.ok(!actuel.bien.prixVente, "le prix de cession n'est jamais pré-rempli");
  assert.equal(actuel.bien.statut, "libre", "l'occupation reste celle choisie à l'accueil");
  assert.notEqual(actuel.metadata.client, "Autre client");
  assert.equal(n, 3);
  assert.equal(AV._completer(actuel, neuf), 0, "un second passage ne change rien");
});

test("champ rempli d'office : suit l'étude tant qu'il n'est pas modifié", () => {
  const o = {};
  AV._poserAuto(o, "shob", 500); assert.equal(o.shob, "500");
  AV._poserAuto(o, "shob", 733); assert.equal(o.shob, "733", "valeur d'office mise à jour");
  o.shob = "999";
  AV._poserAuto(o, "shob", 800); assert.equal(o.shob, "999", "valeur saisie gardée");
  const p = { shob: "120" };
  AV._poserAuto(p, "shob", 733, [120]); assert.equal(p.shob, "733", "ancienne valeur d'office reconnue");
  AV._poserAuto(p, "x", ""); assert.equal(p.x, undefined, "rien à poser : rien n'est écrit");
});

function terrain(over) {
  const d = AV._defaut();
  Object.assign(d.bien, { type: "Terrain à bâtir", cp: "97200", commune: "Fort-de-France", surfaceCarrez: 12000, statut: "libre" });
  d.cadastre.mode = "multiple";
  d.cadastre.parcelles = [{ section: "BC", numero: "1533", contenance: 10405 }, { section: "BC", numero: "1534", contenance: 1595 }];
  d.cadastre.shobAutorisee = "733"; d.cadastre.shonAutorisee = "350";
  d.marche.moyenneBas = 213; d.marche.moyenneMoyen = 250; d.marche.moyenneHaut = 288;
  d.acm.prixM2Manuel = 200;
  if (over) over(d);
  return d;
}

test("terrain de plusieurs parcelles : la surface est le total, le prix au m² est abattu pour un grand terrain", () => {
  const d = terrain(), A = AV._abattement(d);
  assert.equal(A.surface, 12000);
  assert.equal(A.on, true);
  const attendu = 200 * Math.pow(1000 / 12000, A.alpha);
  assert.ok(Math.abs(A.brut(200) - attendu) < 1e-9);
  assert.ok(A.brut(200) < 200);
  assert.equal(AV._abattement(terrain((x) => { x.strategie.abattementContenanceOn = "false"; })).brut(200), 200, "abattement désactivé");
});

test("terrain : « Valeur vénale retenue » et la fourchette appliquent le même prix au m²", () => {
  const d = terrain(), A = AV._abattement(d), c = AV._compute(d), F = AV._synthese(d);
  const attendu = A.prix(200) * 12000;
  assert.ok(Math.abs(c.valComparaison - attendu) <= attendu * 0.01, "comparaison abattue : " + c.valComparaison + " contre " + attendu);
  assert.ok(Math.abs(F.brut.comparaison.central - c.valComparaison) <= attendu * 0.01, "fourchette : " + F.brut.comparaison.central);
  assert.ok(c.valComparaison < 200 * 12000, "sans abattement la valeur serait surestimée");
});

test("terrain nu : aucune construction ajoutée à sa valeur", () => {
  const i = AV._v2(terrain());
  assert.equal(i.shob, 0);
  assert.equal(i.shon, 0);
});

test("bien bâti sans valeur de terrain : « Sol + construction » n'est pas utilisée", () => {
  const d = AV._defaut();
  Object.assign(d.bien, { type: "Maison", cp: "97200", commune: "Fort-de-France", surfaceCarrez: 95, statut: "libre" });
  d.cadastre.shobAutorisee = "95";
  d.marche.moyenneMoyen = 2800;
  let i = AV._v2(d);
  assert.equal(i.methodes.solConstruction, false);
  assert.equal(i.methodes.comparaison, true, "la comparaison part du prix du marché de l'étude");
  d.methodesV2.solConstruction.chargeFonciere = { bas: 60000, central: 70000, haut: 80000 };
  i = AV._v2(d);
  assert.equal(i.methodes.solConstruction, true, "valeur du terrain saisie : la méthode est utilisée");
});

test("avis rouvert depuis « Mes avis » : complété seulement si son étude est à l'écran (1.72.0)", () => {
  const d = AV._defaut();
  assert.equal(AV._completerSiMemeEtude(d), 0, "aucune étude à l'écran : rien n'est touché");
  assert.equal(AV._completerSiMemeEtude(null), 0);
  const source = readFileSync(new URL("../avis-valeur.js", import.meta.url), "utf8");
  assert.match(source, /data\.__srcKey !== cle\) return 0/, "une autre étude à l'écran ne complète pas l'avis");
  assert.match(source, /var completees = opts\.completer \? completerSiMemeEtude\(state\.data\) : 0;/);
  assert.match(readFileSync(new URL("../avis-dossiers.js", import.meta.url), "utf8"), /completer: !!d\.aMoi/, "jamais sur l'avis d'un autre compte");
});
