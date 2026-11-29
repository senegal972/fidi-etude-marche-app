// Nomenclature : initiales de l'auteur (2 lettres du nom + 2 du prénom) à la place de « FIDI », à l'affichage seulement.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
const lire = (f) => fs.readFileSync(new URL("../" + f, import.meta.url), "utf8");
const window = {}; new Function("window", lire("nomenclature.js"))(window);
const N = window.FidiNomenclature;

test("initiales : deux lettres du nom puis deux lettres du prénom (fiches saisies « Nom Prénom », capitales = nom)", () => {
  assert.equal(N.initiales("Fidi Laura"), "FILA");
  assert.equal(N.initiales("Roseau Mirella"), "ROMI");
  assert.equal(N.initiales("IBENE Fred"), "IBFR");
  assert.equal(N.initiales("FIDI - Franck"), "FIFR", "le tiret isolé est ignoré");
  assert.equal(N.initiales("Esther ZOCLY"), "ZOES", "nom en capitales placé après le prénom");
  assert.equal(N.initiales("Été Élodie"), "ETEL", "accents retirés");
  assert.equal(N.initiales("de La Tour Jean-Pierre"), "TOJE");
  assert.equal(N.initiales("Admin"), "ADMI");
  assert.equal(N.initiales("quelqu.un@exemple.fr"), "", "une adresse e-mail n'est pas un nom");
  assert.equal(N.initiales(""), "");
});

test("référence affichée : seul le préfixe change, et seulement pour une étude ou un avis", () => {
  assert.equal(N.afficher("FIDI-EM-20261128-DUPONT-97209", "Fidi Laura"), "FILA-EM-20261128-DUPONT-97209");
  assert.equal(N.afficher("FIDI-AV-1X2Y3Z", "IBENE Fred"), "IBFR-AV-1X2Y3Z");
  assert.equal(N.afficher("FIDI-AV-1X2Y3Z", ""), "FIDI-AV-1X2Y3Z", "auteur inconnu : référence inchangée");
  assert.equal(N.afficher("FIDI-FAC-2026-001", "Laura Fidi"), "FIDI-FAC-2026-001", "les factures gardent leur numéro");
  assert.equal(N.afficher(null, "Laura Fidi"), "");
});

test("la clé enregistrée ne change pas : les références sont toujours fabriquées en FIDI-EM / FIDI-AV", () => {
  assert.match(lire("index.html"), /const ref = 'FIDI-EM-' \+ day/);
  assert.match(lire("avis-valeur.js"), /return 'FIDI-AV-' \+ hashStr\(k\)/);
});

test("branchements : listes, rapport, avis, et nom de l'auteur renvoyé par le serveur", () => {
  const html = lire("index.html");
  assert.ok(html.indexOf('<script src="/nomenclature.js"></script>') > 0 && html.indexOf("/nomenclature.js") < html.indexOf("/carte-parcelle.js"));
  assert.match(lire("mes-documents.js"), /esc\(nomRef\(d\)\)/);
  assert.match(lire("avis-dossiers.js"), /esc\(nomRef\(d\)\)/);
  assert.match(lire("rapport-a4.js"), /FidiNomenclature\.afficher\(refCle/);
  assert.match(lire("avis-valeur.js"), /refAff\(data\.metadata\.ref, data\.metadata\.auteur\)/);
  assert.match(lire("netlify/functions/notion-get.mjs"), /proprietaire_nom: acces\.nom/);
});

// ── Document d'un autre compte : identité de l'auteur, mention de la personne qui édite ──
test("charte de l'auteur : seulement pour qui peut voir ses documents, sans coordonnées bancaires", async () => {
  process.env.JWT_SECRET = process.env.JWT_SECRET || "secret-de-test-suffisamment-long-0123456789";
  const M = await import("../netlify/functions/marque.mjs");
  const admin = { email: "admin@exemple.fr", role: "Administrateur", groupe: "", ecosysteme: "interne" };
  const collegue = { email: "col@exemple.fr", role: "Collaborateur", groupe: "Agence", ecosysteme: "interne" };
  const comptes = [
    { id: "1", email: "laura@exemple.fr", nom: "Laura Fidi", role: "Collaborateur", groupe: "Agence", partage: "prive", ecosysteme: "interne" },
    { id: "2", email: "client@exemple.fr", nom: "Client Public", role: "Collaborateur", groupe: "", partage: "prive", ecosysteme: "public" },
  ];
  assert.equal(M.compteAuteur(admin, comptes, "Laura@exemple.fr").id, "1", "l'administrateur ressort le document d'un collaborateur");
  assert.equal(M.compteAuteur(admin, comptes, "client@exemple.fr"), null, "jamais la charte d'un client public");
  assert.equal(M.compteAuteur(collegue, comptes, "laura@exemple.fr"), null, "documents privés : pas de charte non plus");
  assert.equal(M.compteAuteur(admin, comptes, "inconnu@exemple.fr"), null);
  const m = M.sansBanque({ enseigne: "Agence", emetteurs: [{ id: "a", raisonSociale: "Agence SARL", iban: "FR7630006000011234567890189", bic: "AGRIFRPP", titulaire: "Agence" }] });
  assert.equal(m.emetteurs[0].raisonSociale, "Agence SARL");
  assert.ok(!("iban" in m.emetteurs[0]) && !("bic" in m.emetteurs[0]) && !("titulaire" in m.emetteurs[0]));
});

test("branchements : étude et avis d'un autre compte chargent la charte de leur auteur ; mention d'édition imprimée", () => {
  assert.match(lire("index.html"), /Marque\.chargerAuteur\('etude:' \+ d\.__auteurEmail/);
  assert.match(lire("avis-dossiers.js"), /Marque\.chargerAuteur\('avis:' \+ d\.ref, d\.emailAuteur/);
  assert.match(lire("avis-valeur.js"), /Marque\.mentionEdition\(cleAuteur\(\)/);
  assert.match(lire("rapport-a4.js"), /Marque\.mentionEdition\(null/);
  assert.match(lire("marque.js"), /'Réalisé par ' \+ auteur \+ ' — édité le '/);
});

test("référence d'une étude : fixée une fois, sans destinataire ; la référence enregistrée est gardée à la réouverture", () => {
  const html = lire("index.html");
  const src = html.slice(html.indexOf("function etudeRef(d, inputs){"), html.indexOf("// ── Base clients partagée"));
  const fabrique = (email) => new Function("window", "document", src + "; return etudeRef;")({ Compte: { state: { user: { email } } } }, { getElementById: () => null });
  const etudeRef = fabrique("laura@exemple.fr");
  const d = { localisation: { citycode: "97213", label: "12 rue des Flamboyants", lat: 14.6, lon: -61.05 }, type_bien: "maison" };
  const r = etudeRef(d, { destinataire: "Dupont" });
  assert.match(r, /^FIDI-EM-\d{8}-97213-[0-9A-Z]{4}$/, "ni destinataire ni autre élément variable");
  assert.equal(etudeRef(d, { destinataire: "Martin" }), r, "changer de destinataire ne change pas la référence");
  assert.equal(etudeRef({ ...d, __ref: undefined }, {}), r, "même bien, même compte, même jour : même dossier");
  assert.notEqual(etudeRef({ ...d, __ref: undefined, localisation: { ...d.localisation, label: "3 rue Victor Hugo", lat: 14.61 } }, {}), r, "autre bien de la commune : autre dossier");
  assert.notEqual(fabrique("fred@exemple.fr")({ ...d, __ref: undefined }, {}), r, "autre compte : autre dossier");
  assert.equal(etudeRef({ __ref: "FIDI-EM-20261120-DUPONT-97213" }, { destinataire: "Autre" }), "FIDI-EM-20261120-DUPONT-97213", "ancienne référence conservée");
  assert.match(html, /d\.__ref = String\(ref \|\| ''\) \|\| undefined/);
});

test("étude rouverte puis relancée : même référence et même auteur dans la même commune ; neuve sinon", () => {
  const html = lire("index.html");
  const i = html.indexOf("{ const er = window.__fidiEtudeRouverte, cc ="), j = html.indexOf("renderResults(data);", i);
  assert.ok(i > 0 && j > i);
  const reprise = new Function("window", "data", html.slice(i, j) + "; return data;");
  const w = { __fidiEtudeRouverte: { ref: "FIDI-EM-20261120-DUPONT-97213", citycode: "97213", auteur: "Fidi Laura", auteurEmail: "laura@exemple.fr" } };
  const meme = reprise(w, { localisation: { citycode: "97213" } });
  assert.deepEqual([meme.__ref, meme.__auteur, meme.__auteurEmail], ["FIDI-EM-20261120-DUPONT-97213", "Fidi Laura", "laura@exemple.fr"]);
  assert.ok(w.__fidiEtudeRouverte, "une seconde relance garde encore la référence");
  const autre = reprise(w, { localisation: { citycode: "97209" } });
  assert.equal(autre.__ref, undefined, "autre commune : étude neuve");
  assert.equal(w.__fidiEtudeRouverte, null);
  assert.equal(reprise({ __fidiEtudeRouverte: null }, { localisation: { citycode: "97213" } }).__ref, undefined, "étude jamais rouverte : référence neuve");
  assert.ok(html.indexOf("{ const er = window.__fidiEtudeRouverte") < html.indexOf("planifierSauvegardeEtude(); // sauvegarde automatique"), "posée avant l'enregistrement automatique");
  assert.match(lire("saisie.js"), /reset\(\);\s*window\.__fidiEtudeRouverte = null;/);
});
