// Offre d'achat depuis l'estimation vénale : chaîne de la valeur, prix de l'offre, lettre.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const lire = (f) => readFileSync(new URL("../" + f, import.meta.url), "utf8");
const w = {}; new Function("window", "document", lire("offre-achat.js"))(w, undefined);
const O = w.FidiOffre;

test("offre d'achat : la chaîne reprend chaque plus-value et moins-value et retombe sur la valeur retenue", () => {
  // 300 000 au départ, état −10 % → 270 000, atouts +5 % et annexe 6 000 → 289 500, contraintes −20 % → 231 600.
  const est = { prix_m2: 3000, surface: 100, etat_decote_pct: 10, valeur_min: 196860, valeur_med: 231600, valeur_max: 277920,
    valorisation: { avant_med: 270000, med: 289500, pct: 5, lignes: [{ type: "atout", nom: "Vue mer", pct: 5 }, { type: "annexe", nom: "Terrasse", valeur: 6000 }, { type: "annexe", nom: "Cave", valeur: 0 }] },
    contraintes: { avant: { med: 289500 }, med: 231600, perte_pct: 20, retire_m2: 150, autres: [{ nom: "Servitude de passage", pct: 5 }] } };
  const ch = O.chaine(est, { base: { med: 300000 } });
  assert.equal(ch.depart, 300000);
  assert.deepEqual(ch.etapes.map((e) => [e.cle, e.eur]), [["etat", -30000], ["valorisation", 19500], ["contraintes", -57900]]);
  assert.equal(ch.depart + ch.etapes.reduce((t, e) => t + e.eur, 0), ch.retenue.med); assert.equal(ch.ecart, 0);
  assert.match(ch.etapes[1].detail, /Vue mer \(\+5 %\), Terrasse \(6 000 €\)/); assert.doesNotMatch(ch.etapes[1].detail, /Cave/);
  assert.match(ch.etapes[2].detail, /150 m² en secteur contraint, Servitude de passage/);
  // Sans trace de la valeur d'origine (étude rouverte) : elle est reconstituée.
  assert.equal(O.chaine(est, {}).depart, 300000);
  // Bâti en ruine : montant en euros, pas un pourcentage ; valeur seule : aucune étape.
  const r = O.chaine({ ruine_delta: -40000, valeur_med: 160000 }, { base: { med: 200000 }, ruine: { mode: "demo" } });
  assert.deepEqual([r.etapes[0].cle, r.etapes[0].eur, r.etapes[0].detail], ["ruine", -40000, "bâtiment à démolir"]);
  const s = O.chaine({ valeur_med: 250000 }, {}); assert.equal(s.depart, 250000); assert.equal(s.etapes.length, 0);
  // Valeur modifiée à la main : l'écart est montré, jamais masqué.
  assert.equal(O.chaine({ valeur_med: 240000 }, { base: { med: 250000 } }).ecart, -10000);
});

test("offre d'achat : prix maximal = valeur retenue moins les charges ; ouverture = marge en moins", () => {
  const r = O.calculer({ med: 231600 }, { travaux: 20000, autres: [{ nom: "Assainissement", eur: "8 000" }, { nom: "vide", eur: 0 }], margePct: 5, prixDemande: 260000 });
  assert.equal(r.charges, 28000); assert.equal(r.net, 203600); assert.equal(r.plafond, 203000); assert.equal(r.ouverture, 193000); assert.equal(r.offre, 193000);
  // L'arrondi se fait vers le bas : jamais au-dessus de la valeur retenue.
  assert.equal(O.calculer({ med: 154562 }, { margePct: 0 }).offre, 154000);
  assert.ok(r.ouverture <= r.objectif && r.objectif <= r.plafond); assert.equal(r.autres.length, 1);
  assert.equal(r.ecartDemandePct, -25.8); assert.ok(r.alertes.some((a) => /plus de 20 %/.test(a)));
  // Marge absente = hypothèse par défaut ; marge 0 respectée.
  assert.equal(O.calculer({ med: 200000 }, {}).margePct, O.MARGE_DEFAUT); assert.equal(O.calculer({ med: 200000 }, { margePct: 0 }).ouverture, 200000);
  // Un prix saisi prime ; au-dessus du maximum ou du prix demandé, c'est signalé, jamais bloqué.
  const s = O.calculer({ med: 200000 }, { prixSaisi: 215000, prixDemande: 210000 });
  assert.equal(s.offre, 215000); assert.ok(s.saisi); assert.equal(s.alertes.length, 2);
  assert.ok(O.calculer({}, {}).alertes.length === 1); assert.equal(O.calculer({ med: 50000 }, { travaux: 80000 }).ouverture, 0);
});

test("offre d'achat : la lettre porte le prix, la durée, les conditions et la justification", () => {
  const est = { valeur_min: 170000, valeur_med: 200000, valeur_max: 240000, etat_decote_pct: 20 };
  const ch = O.chaine(est, { base: { med: 250000 } }), o = { acquereur: "DUPONT <Marie>", pret: 150000, pretDuree: 20, travaux: 10000, validite: 8, conditions: { diagnostics: true, bornage: true }, conditionsLibres: "Visite d'un artisan\n" };
  const r = O.calculer(ch.retenue, o), h = O.htmlOffre(o, { adresse: "1 rue de l'Essai", nature: "Maison" }, ch, r, { societe: "Société d'essai", date: new Date(2026, 11, 17) });
  assert.match(h, /DUPONT &lt;Marie&gt;/); assert.match(h, /180 000 €/); assert.match(h, /<b>cent quatre-vingt mille euros<\/b>/); assert.match(h, /8 jours/); assert.match(h, /25 décembre 2026/);
  assert.match(h, /Obtention du ou des prêts/); assert.match(h, /diagnostics techniques/); assert.match(h, /Visite d&#39;un artisan/);
  assert.doesNotMatch(h, /Bornage contradictoire/);   // condition de terrain, le bien est une maison
  assert.match(h, /article 1589-1 du code civil/); assert.match(h, /Justification du prix/); assert.match(h, /État et vétusté du bien/); assert.match(h, /− 50 000 €/);
  assert.match(h, /ne remplace pas le conseil d&#39;un notaire|ne remplace pas le conseil d'un notaire/);
  // Sans prêt : achat comptant, pas de condition de prêt ; justification retirée sur demande.
  const c = O.htmlOffre({ joindre: false }, {}, ch, O.calculer(ch.retenue, {}), {});
  assert.match(c, /sans recourir à un prêt/); assert.doesNotMatch(c, /Obtention du ou des prêts/); assert.doesNotMatch(c, /Justification du prix/);
  assert.doesNotMatch(h + c, /FIDI Conseil|ImmoData|@/);
});

test("offre d'achat : bouton dans l'estimation, enregistrée avec l'étude, lisible sur téléphone", () => {
  const page = lire("index.html");
  assert.match(page, /id="btnOffreAchat" onclick="FidiOffre\.ouvrir\(\)"/); assert.match(page, /<script src="\/offre-achat\.js" defer>/); assert.match(page, /href="\/offre-achat\.css"/);
  assert.match(lire("netlify/functions/notion-save.mjs"), /offre: d0\.offre_achat/); assert.match(lire("netlify/functions/_etude_fields.mjs"), /offre_achat: ficheBien\.offre/);
  assert.match(lire("mobile.css"), /\.of-corps \.form-control\{font-size:16px;\}/);
  assert.doesNotMatch(lire("offre-achat.js"), /style="[^"]*"[^\n]*of-(bloc|champ)/);
});

test("offre d'achat : montant en toutes lettres", () => {
  const cas = { 0: "zéro", 1: "un", 21: "vingt et un", 71: "soixante et onze", 80: "quatre-vingts", 81: "quatre-vingt-un", 91: "quatre-vingt-onze", 99: "quatre-vingt-dix-neuf",
    100: "cent", 200: "deux cents", 201: "deux cent un", 1000: "mille", 1001: "mille un", 80000: "quatre-vingt mille", 200000: "deux cent mille",
    147000: "cent quarante-sept mille", 154562: "cent cinquante-quatre mille cinq cent soixante-deux", 1000000: "un million", 2300000: "deux millions trois cent mille",
    1999999: "un million neuf cent quatre-vingt-dix-neuf mille neuf cent quatre-vingt-dix-neuf" };
  for (const [n, t] of Object.entries(cas)) assert.equal(O.enLettres(Number(n)), t, n);
  assert.equal(O.eurosEnLettres(147000), "cent quarante-sept mille euros"); assert.equal(O.eurosEnLettres(2000000), "deux millions d'euros"); assert.equal(O.eurosEnLettres(1), "un euro");
});

test("offre d'achat : la justification tombe juste, sans marge fantôme, et le titre cite toutes les parcelles", () => {
  const ch = O.chaine({ valeur_med: 154562, valeur_min: 131378, valeur_max: 185475 }, {});
  const somme = (h) => h.match(/Justification du prix[\s\S]*?Prix offert/)[0];
  // Marge à 0, prix saisi égal à la valeur : aucune ligne de marge.
  const a = O.htmlOffre({ margePct: 0, prixSaisi: 154562 }, {}, ch, O.calculer(ch.retenue, { margePct: 0, prixSaisi: 154562 }), {});
  assert.doesNotMatch(somme(a), /Marge|Arrondi|Ajustement/);
  // Marge à 0, sans prix saisi : seul l'arrondi apparaît, et il explique l'écart.
  const b = O.htmlOffre({ margePct: 0 }, {}, ch, O.calculer(ch.retenue, { margePct: 0 }), {});
  assert.match(somme(b), />Arrondi</); assert.match(somme(b), /− 562 €/); assert.doesNotMatch(somme(b), /Marge/);
  const c = O.htmlOffre({}, {}, ch, O.calculer(ch.retenue, {}), {});
  assert.match(somme(c), /Marge de négociation \(5 %\) et arrondi/); assert.match(somme(c), /− 8 562 €/);
  const t = O.htmlOffre({}, { nature: "Terrain à bâtir", adresse: "Parcelles 0K 2185, 0K 2186 — Rivière-Salée (97215)", parcelles: "0K 2185, 0K 2186 — Rivière-Salée" }, ch, O.calculer(ch.retenue, {}), {});
  assert.match(t, /Terrain à bâtir — Parcelles 0K 2185, 0K 2186 — Rivière-Salée \(97215\)<\/p>/);
  const u = O.htmlOffre({}, { nature: "Maison", adresse: "1 rue de l'Essai", parcelles: "AB 12, AB 13 — Ville" }, ch, O.calculer(ch.retenue, {}), {});
  assert.match(u, /Maison — 1 rue de l&#39;Essai — parcelles AB 12, AB 13 — Ville<\/p>/);
  assert.match(lire("offre-achat.js"), /financeSaisi === 'apport'/);
});
