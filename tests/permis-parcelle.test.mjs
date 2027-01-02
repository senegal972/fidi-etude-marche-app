// Permis et autorisations d'urbanisme d'une parcelle : logique pure (_permis.mjs), route (session exigée) et module d'écran.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import * as P from "../netlify/functions/_permis.mjs";

const lire = (f) => readFileSync(new URL("../" + f, import.meta.url), "utf8");

// Ligne réelle de la base (Rivière-Salée, relevée le 31/12/2026), réduite aux colonnes demandées.
const LIGNE = { COMM: "97221", TYPE_DAU: "PC", NUM_DAU: "97222112BR069", ETAT_DAU: 2, AN_DEPOT: 2012, DATE_REELLE_AUTORISATION: "2013-02-18", DATE_REELLE_DOC: null, DATE_REELLE_DAACT: null,
  DENOM_DEM: null, ADR_NUM_TER: null, ADR_LIBVOIE_TER: "HABITATION CALVETTE", ADR_LIEUDIT_TER: null, SUPERFICIE_TERRAIN: 1533, NATURE_PROJET_DECLAREE: 2, NB_LGT_TOT_CREES: 2, SURF_HAB_CREEE: 83,
  SEC_CADASTRE1: "D", NUM_CADASTRE1: "1349", SEC_CADASTRE2: "D", NUM_CADASTRE2: "1352", SEC_CADASTRE3: "D", NUM_CADASTRE3: "891" };
const lecteur = (parFichier) => async (f) => (parFichier[f.cle] === undefined ? { ok: true, lignes: [] } : parFichier[f.cle]);

test("références cadastrales : zéros de tête, casse et espaces ignorés", () => {
  assert.equal(P.cleParcelle("0d", "0891"), "D 891");
  assert.equal(P.cleParcelle(" ab ", "12"), "AB 12");
  assert.equal(P.cleParcelle("", "12"), "");
  assert.deepEqual(P.parcellesDemandees([{ section: "D", numero: "0891" }, { section: "d", numero: "891" }, { section: "D" }, null]), ["D 891"]);
  assert.deepEqual(P.parcellesDeLigne(LIGNE), ["D 1349", "D 1352", "D 891"]);
});

test("accents abîmés de la base réparés, texte sain laissé tel quel", () => {
  const abime = (t) => Buffer.from(t, "utf8").toString("latin1");
  assert.equal(P.reparerAccents(abime("ALLÉE DES IXORAS")), "ALLÉE DES IXORAS");
  assert.equal(P.reparerAccents(abime(abime("ALLÉE DES IXORAS"))), "ALLÉE DES IXORAS");
  assert.equal(P.reparerAccents("RUE DE L'ÉGLISE"), "RUE DE L'ÉGLISE");
  assert.equal(P.reparerAccents("CAFÃ"), "CAFÃ");
  assert.equal(P.reparerAccents(null), "");
});

test("adresse d'appel : commune filtrée, colonnes de chaque fichier, 25 références cadastrales", () => {
  for (const f of P.FICHIERS) {
    const u = P.urlFichier(f, "97221");
    assert.ok(u.startsWith("https://data.statistiques.developpement-durable.gouv.fr/dido/api/v1/datafiles/" + f.rid + "/json?COMM=eq:97221&columns="));
    assert.ok(u.includes(f.num) && u.includes(f.etat) && u.includes("NUM_CADASTRE25") && !u.includes("NUM_CADASTRE26"));
  }
  assert.ok(P.urlFichier(P.FICHIERS[2], "97221").includes("NUM_PA") && !P.urlFichier(P.FICHIERS[2], "97221").includes("TYPE_DAU"));
  assert.ok(P.inseeValide("97221") && P.inseeValide("2A004") && !P.inseeValide("9722") && !P.inseeValide("97221&x=1"));
});

test("permis trouvé par une référence citée en troisième position ; libellés du dictionnaire officiel", async () => {
  const r = await P.relever({ insee: "97221", parcelles: [{ section: "D", numero: "0891" }] }, lecteur({ logements: { ok: true, lignes: [LIGNE, { ...LIGNE, NUM_DAU: "X", SEC_CADASTRE3: "E" , SEC_CADASTRE1: "E", SEC_CADASTRE2: "E" }] } }));
  assert.equal(r.etat, "trouve"); assert.equal(r.incomplet, false); assert.equal(r.commune, 2);
  assert.equal(r.autorisations.length, 1);
  const a = r.autorisations[0];
  assert.equal(a.type_libelle, "Permis de construire"); assert.equal(a.numero, "97222112BR069");
  assert.equal(a.etat_libelle, "Autorisé"); assert.equal(a.date_autorisation, "2013-02-18");
  assert.equal(a.nature, "Travaux sur construction existante"); assert.equal(a.logements, 2); assert.equal(a.surface_m2, 83); assert.equal(a.terrain_m2, 1533);
  assert.equal(a.adresse, "HABITATION CALVETTE"); assert.deepEqual(a.sur, ["D 891"]);
});

test("« aucun » exige les quatre fichiers ; un fichier coupé = relevé incomplet ; tous coupés = indisponible", async () => {
  const q = { insee: "97221", parcelles: [{ section: "ZZ", numero: "1" }] };
  assert.equal((await P.relever(q, lecteur({ logements: { ok: true, lignes: [LIGNE] } }))).etat, "aucun");
  const coupe = await P.relever(q, lecteur({ demolir: { ok: false, raison: "le service n'a pas répondu à temps" } }));
  assert.equal(coupe.etat, "incomplet"); assert.equal(coupe.incomplet, true);
  assert.equal(coupe.fichiers.find((f) => f.cle === "demolir").raison, "le service n'a pas répondu à temps");
  const ko = { ok: false, raison: "service injoignable" };
  assert.equal((await P.relever(q, lecteur({ logements: ko, locaux: ko, amenager: ko, demolir: ko }))).etat, "indisponible");
  // Une lecture qui lève une erreur ne fait pas tomber le relevé.
  assert.equal((await P.relever(q, async () => { throw new Error("x"); })).etat, "indisponible");
  // Trouvé dans un fichier alors qu'un autre est coupé : trouvé, mais marqué incomplet.
  const t = await P.relever({ insee: "97221", parcelles: [{ section: "D", numero: "1349" }] }, lecteur({ logements: { ok: true, lignes: [LIGNE] }, amenager: ko }));
  assert.equal(t.etat, "trouve"); assert.equal(t.incomplet, true);
});

test("sans parcelle ou sans commune : aucune lecture ; lignes d'une autre commune écartées ; doublon entre fichiers retiré", async () => {
  let appels = 0; const compte = async () => { appels++; return { ok: true, lignes: [] }; };
  assert.equal((await P.relever({ insee: "97221", parcelles: [] }, compte)).etat, "sans_parcelle");
  assert.equal((await P.relever({ insee: "abc", parcelles: [{ section: "D", numero: "1" }] }, compte)).etat, "sans_commune");
  assert.equal(appels, 0);
  const q = { insee: "97221", parcelles: [{ section: "D", numero: "1349" }] };
  assert.equal((await P.relever(q, lecteur({ logements: { ok: true, lignes: [{ ...LIGNE, COMM: "97209" }] } }))).etat, "aucun");
  const r = await P.relever(q, lecteur({ logements: { ok: true, lignes: [LIGNE] }, locaux: { ok: true, lignes: [LIGNE] } }));
  assert.equal(r.autorisations.length, 1);
});

test("permis d'aménager et de démolir : colonnes propres, tri du plus récent au plus ancien", async () => {
  const pa = { COMM: "97221", NUM_PA: "PA1", ETAT_PA: 6, DATE_REELLE_AUTORISATION: "2020-05-04", DATE_REELLE_DAACT: "2022-01-10", DENOM_DEM: "SCI EXEMPLE", SEC_CADASTRE1: "D", NUM_CADASTRE1: "1349" };
  const pd = { COMM: "97221", NUM_PD: "PD1", ETAT_PD: 4, DATE_REELLE_AUTORISATION: "2016-03-01", SEC_CADASTRE1: "D", NUM_CADASTRE1: "1349" };
  const r = await P.relever({ insee: "97221", parcelles: [{ section: "D", numero: "1349" }] }, lecteur({ logements: { ok: true, lignes: [LIGNE] }, amenager: { ok: true, lignes: [pa] }, demolir: { ok: true, lignes: [pd] } }));
  assert.deepEqual(r.autorisations.map((a) => a.numero), ["PA1", "PD1", "97222112BR069"]);
  assert.equal(r.autorisations[0].type_libelle, "Permis d'aménager"); assert.equal(r.autorisations[0].etat_libelle, "Travaux terminés"); assert.equal(r.autorisations[0].demandeur, "SCI EXEMPLE");
  assert.equal(r.autorisations[1].type_libelle, "Permis de démolir"); assert.equal(r.autorisations[1].etat_libelle, "Annulé");
});

test("route : session exigée avant toute lecture ; redirection déclarée avant la règle générale", async () => {
  const src = lire("netlify/functions/permis-parcelle.mjs");
  assert.ok(src.indexOf("currentUser(event)") < src.indexOf("relever("), "la session est vérifiée avant le relevé");
  assert.ok(src.indexOf("need_auth") < src.indexOf("JSON.parse"), "401 avant de lire le corps");
  process.env.JWT_SECRET = process.env.JWT_SECRET || "secret-de-test-secret-de-test-0000";
  const { handler } = await import("../netlify/functions/permis-parcelle.mjs");
  const rep = await handler({ httpMethod: "POST", headers: {}, body: JSON.stringify({ insee: "97221", parcelles: [{ section: "D", numero: "1" }] }) });
  assert.equal(rep.statusCode, 401);
  const toml = lire("netlify.toml");
  assert.ok(toml.includes('from   = "/api/permis-parcelle"'));
  assert.ok(toml.indexOf('from   = "/api/permis-parcelle"') < toml.indexOf('from = "/*"') || toml.indexOf('from   = "/api/permis-parcelle"') < toml.lastIndexOf("/*"));
});

test("écran : textes selon l'état, parcelles de l'étude, branchements", () => {
  const require = createRequire(import.meta.url);
  globalThis.window = {}; require("../permis-parcelle.js"); const M = globalThis.window.FidiPermisParcelle; delete globalThis.window;
  assert.deepEqual(M.parcelles({ section: "D", numero: "1349" }, [{ properties: { section: "D", numero: "1352" } }, { properties: { section: "d", numero: "1349" } }, { properties: {} }]),
    [{ section: "D", numero: "1349" }, { section: "D", numero: "1352" }]);
  const base = { depuis: 2013, parcelles: ["D 1349"], fichiers: [], autorisations: [] };
  assert.match(M.resume({ ...base, etat: "aucun" }), /ne prouve pas l'absence de permis/);
  assert.match(M.resume({ ...base, etat: "incomplet" }), /à refaire/);
  assert.equal(M.pastille({ ...base, etat: "aucun" }), "Aucune autorisation relevée");
  const a = { type_libelle: "Permis de construire", numero: "PC1", etat: 6, etat_libelle: "Travaux terminés", date_autorisation: "2019-04-02", date_achevement: "2021-06-30", nature: "Nouvelle construction", logements: 1, surface_m2: 120, parcelles: ["D 1349"] };
  const r = { ...base, etat: "trouve", autorisations: [a], source: "Sitadel", releve_le: "2026-12-31T10:00:00Z" };
  assert.equal(M.pastille(r), "1 autorisation");
  const h = M.htmlRapport(r);
  assert.ok(h.includes("PC1") && h.includes("Travaux terminés") && h.includes("1 logement créé") && h.includes("demandes refusées"));
  assert.equal(M.reserves({ homonymes: true }).length, M.RESERVES.length + 1);
  assert.ok(M.htmlRapport({ ...r, homonymes: true }).includes("préfixes de section"));
  assert.equal(M.htmlRapport({ ...base, etat: "sans_parcelle" }), "");
  assert.ok(M.htmlRapport({ ...base, etat: "aucun" }).includes("ne prouve pas"), "le rapport garde la réserve quand rien n'est trouvé");
  // Avis de valeur : phrase reprise dans « Localisation et risques ».
  assert.match(M.texteAvis(r), /^Permis de construire n° PC1 : travaux terminés, autorisé le 0?2\/0?4\/2019, achèvement déclaré le 30\/0?6\/2021, nouvelle construction, 1 logement créé, 120 m² créés \(base nationale Sitadel/);
  assert.match(M.texteAvis({ ...r, incomplet: true }), /relevé incomplet/);
  assert.match(M.texteAvis({ ...base, etat: "aucun" }), /ne prouve pas l'absence de permis/);
  assert.equal(M.texteAvis({ ...base, etat: "indisponible" }), ""); assert.equal(M.texteAvis({ ...base, etat: "incomplet" }), ""); assert.equal(M.texteAvis(null), "");
  const avis = lire("avis-valeur.js");
  assert.ok(avis.includes("poserAuto(d.loc, 'permis'") && avis.includes("'loc.permis'") && avis.includes("L.permis ? ['Permis délivrés sur la parcelle'"));
  const index = lire("index.html");
  assert.ok(index.includes('/permis-parcelle.js') && index.includes('/permis-parcelle.css') && index.includes("permisParcelleInfo:'permis'"));
  assert.ok(index.indexOf("/permis-parcelle.css") < index.indexOf("/mobile.css"), "mobile.css reste chargé en dernier");
  assert.ok((index.match(/FidiPermisParcelle\.charger\(\)/g) || []).length >= 4, "appelé quand la parcelle est connue, change, ou manque");
  assert.ok(lire("rapport-a4.js").includes("FidiPermisParcelle.htmlRapport(d.permis_parcelle)"));
  assert.ok(lire("mobile.css").includes(".pp-tableau thead{display:none;}"));
  assert.ok(!/style="/.test(lire("permis-parcelle.js").split("// ─── Écran")[1]), "pas de style en ligne à l'écran");
  // Avis : le champ des permis grandit avec son texte (1.77.2).
  assert.ok(/'loc\.permis', \{[^}]*ajuste: true/.test(avis), "champ des permis à hauteur ajustée");
  for (const c of ["loc.secteurs", "loc.zonages"]) assert.ok(new RegExp("'" + c.replace(".", "\\.") + "', \\{[^}]*ajuste: true").test(avis), c + " à hauteur ajustée (1.77.3)");
  assert.ok(avis.includes("function ajusterHauteurs(") && (avis.match(/ajusterHauteurs\(/g) || []).length >= 4, "ajusté à l'affichage, à la saisie et à l'ouverture de l'aperçu");
});
