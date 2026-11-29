// Tests statiques de l'interface — écran de saisie et module « Mise en page ».
// Garantit que les modules restent branchés et que le contrat des identifiants tient.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const lire = (f) => readFileSync(new URL("../" + f, import.meta.url), "utf8");
const html = lire("index.html");

test("index.html charge les modules d'interface", () => {
  for (const f of ["/saisie.css", "/saisie.js", "/marque.css", "/marque.js", "/facture.css", "/facture.js", "/emetteurs.js"]) {
    assert.ok(html.includes(f), `${f} n'est pas chargé par index.html`);
  }
  // marque.js doit être lu avant le premier affichage (pas de defer) pour éviter un flash de couleurs.
  assert.match(html, /<script src="\/marque\.js"><\/script>\s*<\/head>/);
});

test("écran de saisie — identifiants lus par lancerAnalyse() et la recherche cadastrale, une seule fois", () => {
  const ids = ["inputAdresse", "autocompleteList", "btnGeoloc", "lblRecherche", "modeAdresse", "modeCadastre",
    "cadastreFields", "inputCommune", "communeList", "inputSection", "inputParcelle", "extraParcelles",
    "btnAddParcelle", "communeMeta", "selectType", "inputSurface", "selectPerimetre", "btnAnalyse",
    "optEntreprise", "entrepriseQueryWrap", "inputEntrepriseQ", "optFinance", "financeQueryWrap",
    "inputFinanceSiren", "optPermis"];
  for (const id of ids) {
    const n = html.split(`id="${id}"`).length - 1;
    assert.equal(n, 1, `id="${id}" attendu 1 fois, trouvé ${n}`);
  }
  assert.equal(html.split('name="searchMode" id=').length - 1, 2, "les deux modes de recherche doivent exister");
});

test("nature du bien — liste d'origine intacte (13 natures + « Tous types »)", () => {
  const sel = html.slice(html.indexOf('id="selectType"'), html.indexOf("</select>", html.indexOf('id="selectType"')));
  assert.equal(sel.split("<option").length - 1, 14);
  for (const g of ["Résidentiel", "Terrain", "Professionnel"]) assert.ok(sel.includes(`<optgroup label="${g}">`));
});

test("marque blanche — points d'accroche présents et charte de déploiement valide", () => {
  for (const id of ["marqueTitre", "marqueBaseline", "btnMarque"]) assert.ok(html.includes(`id="${id}"`), `id="${id}" manquant`);
  const m = JSON.parse(lire("marque.json"));
  for (const k of ["principale", "accent", "secondaire"]) assert.match(m.couleurs[k], /^#[0-9a-fA-F]{6}$/);
  // Dépôt public : ni téléphone ni adresse dans le fichier versionné.
  assert.equal(m.coordonnees.telephone, "");
  assert.equal(m.coordonnees.adresse, "");
});

test("documents imprimés — aucune identité personnelle en dur, charte lue", () => {
  for (const f of ["avis-valeur.js", "rapport-a4.js"]) {
    const src = lire(f);
    assert.ok(!/Franck|sextantfrance|Coridun/i.test(src), `${f} contient une identité en dur`);
    assert.ok(!/FIDI CONSEIL/.test(src), `${f} affiche encore « FIDI CONSEIL »`);
    assert.ok(/window\.Marque/.test(src), `${f} ne lit pas la charte de marque`);
  }
  assert.ok(!/Franck FIDI/.test(html), "index.html contient une identité en dur dans un document");
});

test("modules d'interface — pas de alert() pour les contrôles de saisie", () => {
  for (const f of ["saisie.js", "marque.js", "facture.js", "emetteurs.js"]) assert.ok(!/\balert\s*\(/.test(lire(f)), `${f} utilise alert()`);
});

test("facturation — une seule définition de proposerFacture (facture.js) et helpers de remise conservés", () => {
  assert.ok(!/function proposerFacture\s*\(/.test(html), "proposerFacture doit vivre dans facture.js");
  assert.match(lire("facture.js"), /window\.proposerFacture = proposerFacture/);
  for (const f of ["factAfficherRemise", "factGenDocLink", "factHistoriqueClient"]) {
    assert.ok(new RegExp("function " + f + "\\s*\\(").test(html), f + " a disparu de index.html");
  }
  assert.ok(html.includes("onclick=\"proposerFacture('etude')\""), "bouton Facturer de l'étude");
});

test("avis de valeur — fenêtre « Mes avis & versions » branchée, versions figées à chaque diffusion", () => {
  for (const f of ["/avis-dossiers.css", "/avis-dossiers.js"]) assert.ok(html.includes(f), `${f} n'est pas chargé`);
  assert.ok(html.indexOf('src="/avis-valeur.js"') < html.indexOf('src="/avis-dossiers.js"'));
  const avis = lire("avis-valeur.js"), dossiers = lire("avis-dossiers.js");
  // Bas de l'avis : le bouton d'accès et l'enregistrement ; plus de liste déroulante ni de bouton Notion.
  const pied = avis.slice(avis.indexOf("av-pied-groupes"), avis.indexOf("avisPrintRoot"));
  for (const a of ["dossiers", "new", "prefill", "save", "export-json", "import-json", "partager", "facturer", "pdf-server", "pdf"]) {
    assert.ok(pied.includes(`data-action="${a}"`), `bouton ${a} absent du bas de l'avis`);
  }
  assert.ok(!pied.includes('data-action="cloud"') && !pied.includes("avSavedSelect"));
  // Chaque sortie remise à un tiers fige une version.
  for (const m of ["impression", "partage", "facture", "word"]) assert.ok(avis.includes(`figerVersion('${m}')`), `version non figée : ${m}`);
  assert.ok(avis.includes("enregistrerEnLigne({ motif: 'pdf' }"), "version non figée : pdf");
  // Contrat entre les deux modules.
  for (const f of ["lireLocal", "supprimerLocal", "charger", "resume", "documentHTML", "imprimerDonnees", "listAvis"]) {
    assert.ok(new RegExp("\\b" + f + "\\s*:").test(avis.slice(avis.indexOf("window.AvisValeur ="))), `AvisValeur.${f} manquant`);
    assert.ok(dossiers.includes("AvisValeur." + f), `AvisValeur.${f} inutilisé`);
  }
  // L'historique local d'un avis n'est pas un avis.
  assert.match(avis, /indexOf\(AVIS_PREFIX\) === 0 && k\.indexOf\('::'\) < 0/);
});

test("étude — sauvegarde automatique sans alerte, et sans toucher au bouton", () => {
  assert.ok(html.split("planifierSauvegardeEtude()").length - 1 >= 3, "déclencheurs de la sauvegarde automatique");
  const f = html.slice(html.indexOf("async function saveEtudeCloud"), html.indexOf("async function openEtudesRecentes"));
  assert.ok(f.includes("payload.auto = true"));
  assert.ok(f.includes("const btn = auto ? null"));
});

test("sociétés émettrices — emetteurs.js chargé avant facture.js", () => {
  assert.ok(html.indexOf('src="/emetteurs.js"') < html.indexOf('src="/facture.js"'));
});

// ─── Fenêtre « Mon compte » ────────────────────────────────────────────────────
test("Mon compte : identifiants conservés, rubriques séparées, feuille de style dédiée", async () => {
  const { readFileSync } = await import("node:fs");
  const page = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  const css = readFileSync(new URL("../compte.css", import.meta.url), "utf8");
  const mob = readFileSync(new URL("../mobile.css", import.meta.url), "utf8");
  const a = page.indexOf("window.Compte = (function(){"), b = page.indexOf("</script>", a);
  const code = page.slice(a, b);
  new Function(code); // le script du compte reste syntaxiquement valide
  for (const id of ["compteModal", "compteDialog", "compteTitre", "compteBody", "cpEmail", "cpPwd", "cpErr", "tabIdent", "tabSolde", "tabOffres",
    "tabSocietes", "societesRoot", "tabAdmin", "tabTarifs", "tabFactAdmin", "offresBox", "ppBuyBox", "adListBody", "adCreateForm", "adEmail", "adFilterQ", "adFilterReseau",
    "adTarifsBody", "tfCreateForm", "tfGroup", "tfNom", "factAdminRoot"]) {
    assert.ok(code.includes('id="' + id + '"'), "identifiant absent : " + id);
  }
  // La rubrique Facturation est rendue par son propre module.
  const fact = readFileSync(new URL("../compte-facturation.js", import.meta.url), "utf8");
  new Function(fact);
  for (const id of ["factCollabBody", "factListBody", "factStatsBox", "factAlertsBox", "factSeuilA", "factSeuilB", "faRecherche", "faDate", "faMontant", "faNote", "faFichier"]) {
    assert.ok(fact.includes('id="' + id + '"'), "identifiant absent du module de facturation : " + id);
  }
  assert.match(code, /async function loadFactAdmin\(\)\{\s*if\(window\.FidiFactures\) return window\.FidiFactures\.charger\(\);/);
  assert.match(page, /<script src="\/compte-facturation\.js" defer><\/script>/);
  assert.match(mob, /#factAdminRoot \.fa-recherche input,#factAdminRoot \.fa-outils select,#factAdminRoot \.fa-champ\{font-size:16px;min-height:44px;\}/);
  // « Mes sociétés » : rubrique ouverte à tout compte (multi-sociétés, RIB), rendue par son module.
  new Function(readFileSync(new URL("../compte-societes.js", import.meta.url), "utf8"));
  assert.match(page, /<script src="\/compte-societes\.js" defer><\/script>/);
  assert.ok(page.indexOf('id="tabSocietes"') < page.indexOf("(delComptes ? '<div class=\"tab-pane fade\" id=\"tabAdmin\">"), "rubrique hors du bloc administrateur");
  for (const cible of ["tabIdent", "tabSolde", "tabOffres", "tabSocietes", "tabAdmin", "tabTarifs", "tabFactAdmin"]) {
    assert.ok(code.includes('data-bs-target="#' + cible + '"'), "rubrique sans bouton : " + cible);
  }
  // Comptes et Facturation s'ouvrent à l'administrateur ou au compte qui en a reçu la fonction ; les autres rubriques d'administration à lui seul.
  assert.ok(page.includes("(delFact ? '<div class=\"tab-pane fade\" id=\"tabFactAdmin\">"));
  for (const reserve of ["tabStats", "tabAssistance", "tabProfils", "tabTarifs"]) assert.ok(page.includes("(admin ? '<div class=\"tab-pane fade\" id=\"" + reserve + "\">"), reserve + " reste à l'administrateur");
  // Comptes et grille tarifaire ne partagent plus le même panneau.
  assert.ok(code.indexOf('id="tabTarifs"') < code.indexOf('id="adTarifsBody"'));
  assert.ok(code.indexOf('id="adListBody"') < code.indexOf('id="tabTarifs"'));
  assert.match(code, /return \{ open, rubrique, loadSocietes, miseEnPage,/);
  assert.match(page, /<link href="\/compte\.css" rel="stylesheet"\/>\n<link href="\/compte-facturation\.css" rel="stylesheet"\/>\n<link href="\/mobile\.css"/);
  assert.match(css, /\.cpt\{display:grid/);
  assert.match(mob, /#compteModal \.cpt-nav\{flex-direction:row;flex-wrap:nowrap;overflow-x:auto/);
  assert.match(mob, /#compteModal input,#compteModal select\{font-size:16px;\}/);
});

// Carte de choix de la parcelle : grand écran.
test("carte de choix : bouton Grand écran, sortie par Échap et à la fermeture", async () => {
  const { readFileSync } = await import("node:fs");
  const js = readFileSync(new URL("../saisie-carte.js", import.meta.url), "utf8");
  const css = readFileSync(new URL("../saisie.css", import.meta.url), "utf8");
  for (const m of ['id="carteChoixGrand"', "function grandEcran(", "saisie-carte-plein", "e.key === 'Escape'"]) assert.ok(js.includes(m), m);
  assert.match(js, /function fermer\(\) \{[\s\S]{0,260}grandEcran\(false\);/);
  assert.match(css, /\.saisie-carte\.saisie-carte-plein\{position:fixed;inset:0;z-index:1040;/);
});

// Position de l'appareil : une position imprécise (réseau, pas de GPS) ne désigne ni une commune ni une adresse.
test("géolocalisation : seuil de précision sur la carte de choix et sur « Ma position » de l'adresse", async () => {
  const { readFileSync } = await import("node:fs");
  const carte = readFileSync(new URL("../saisie-carte.js", import.meta.url), "utf8");
  const page = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  assert.ok(carte.includes("var PRECISION_MAX = 1500;") && carte.includes("if (precision > PRECISION_MAX) {"));
  const loc = carte.slice(carte.indexOf("  function localiser(demandee) {"), carte.indexOf("  function suggestions(q) {"));
  assert.ok(loc.indexOf("if (precision > PRECISION_MAX)") < loc.indexOf("dire('Vous êtes à"), "le contrôle de précision passe avant l'affichage « Vous êtes à … »");
  assert.ok(page.includes("if(accuracy > 500){") && page.includes("Position trop imprécise sur cet appareil"));
});

test("barre du haut : enseigne et produit sur deux lignes sur grand écran, une seule sur téléphone", async () => {
  const { readFileSync } = await import("node:fs");
  const css = readFileSync(new URL("../marque.css", import.meta.url), "utf8");
  const js = readFileSync(new URL("../marque.js", import.meta.url), "utf8");
  assert.match(css, /@media \(min-width:769px\)\{\s*\.marque-produit\{display:block;white-space:nowrap;/);
  assert.ok(css.includes(".marque-sep{display:none;}") && js.includes("sep.className = 'marque-sep'"));
});

test("étude rouverte : le formulaire retrouve l'adresse ou la référence cadastrale, sans lancer d'analyse", () => {
  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  const f = html.slice(html.indexOf("function fidiSaisieDepuisEtude"), html.indexOf("// Parcelle déjà saisie dans la recherche"));
  assert.ok(f.length > 500);
  assert.match(f, /fidiChoisirParcelle\(\{ commune: cad\.commune, section: cad\.section, numero: cad\.numero \}\)/);
  assert.match(f, /champ\.value = adresse/);
  assert.doesNotMatch(f, /lancerAnalyse\(/, "une analyse consomme un essai : elle n'est jamais lancée d'office");
  assert.match(html, /try \{ fidiSaisieDepuisEtude\(inputs, d\); \} catch\(e\)\{\}/);
  assert.match(html, /window\.__fidiInputs\.cadastre = \{ section: ps\.section, numero: ps\.numero/);
});
