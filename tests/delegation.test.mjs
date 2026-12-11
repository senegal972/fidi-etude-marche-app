// Fonctions déléguées : le super-administrateur confie la gestion des comptes ou la facturation à un compte. Limites vérifiées ici.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
process.env.JWT_SECRET = process.env.JWT_SECRET || "secret-de-test-suffisamment-long-0123456789";
const A = await import("../netlify/functions/_auth.mjs");
const U = await import("../netlify/functions/admin-users.mjs");
const lire = (f) => fs.readFileSync(new URL("../netlify/functions/" + f, import.meta.url), "utf8");
const compte = (plus) => ({ user: { email: "x@exemple.fr", role: "Collaborateur", statut: "Actif", fonctions: [], public: false, ...plus } });

test("fonctions : seules « comptes » et « facturation » existent ; le reste ne se délègue pas", () => {
  assert.deepEqual(A.FONCTIONS, ["comptes", "facturation"]);
  assert.deepEqual(A.lireFonctions("Facturation, comptes ; statistiques, assistance, profils, tarifs"), ["comptes", "facturation"]);
  assert.deepEqual(A.lireFonctions(""), []);
  assert.deepEqual(A.lireFonctions(["facturation", "admin"]), ["facturation"]);
});

test("aFonction : administrateur toujours ; un autre compte seulement ce qu'on lui a confié", () => {
  assert.equal(A.aFonction(compte({ role: "Administrateur" }), "comptes"), true);
  assert.equal(A.aFonction(compte(), "comptes"), false);
  assert.equal(A.aFonction(compte({ fonctions: ["facturation"] }), "facturation"), true);
  assert.equal(A.aFonction(compte({ fonctions: ["facturation"] }), "comptes"), false);
  assert.equal(A.aFonction(compte({ fonctions: ["comptes"], statut: "Désactivé" }), "comptes"), false, "compte désactivé");
  assert.equal(A.aFonction(compte({ fonctions: ["comptes"], public: true }), "comptes"), false, "client public");
  assert.equal(A.aFonction(compte({ role: "Administrateur" }), "statistiques"), false, "fonction inconnue");
  assert.equal(A.aFonction(null, "comptes"), false);
});

test("lecture du compte : fonctions et écosystème lus sur la fiche", () => {
  const page = (props) => ({ id: "p", properties: { "Email": { title: [{ plain_text: "D@exemple.fr" }] }, ...props } });
  const u = A.userFromPage(page({ "Fonctions déléguées": { rich_text: [{ plain_text: "comptes, facturation" }] }, "Écosystème": { select: { name: "Interne" } } }));
  assert.deepEqual([u.fonctions, u.public], [["comptes", "facturation"], false]);
  assert.equal(A.userFromPage(page({ "Écosystème": { select: { name: "Public" } } })).public, true);
  assert.deepEqual(A.userFromPage(page({})).fonctions, []);
});

test("délégué aux comptes : actions permises, champs retenus", () => {
  for (const interdit of ["delete", "set_credits", "add_credits", "set_role", "set_illimite", "set_quota", "set_tarif_group", "set_commission", "set_fonctions"]) {
    assert.ok(!U.ACTIONS_DELEGUE.includes(interdit), interdit + " reste à l'administrateur");
  }
  const c = U.assainirPourDelegue("create", { email: "n@exemple.fr", nom: "Nouveau", role: "Administrateur", credits: 500, illimite: true, quota: 99, tarifGroup: "Partenaire", ecosysteme: "public", template: "banque", fonctions: "comptes", reseau: "Agence" });
  assert.deepEqual(c, { action: "create", email: "n@exemple.fr", nom: "Nouveau", role: "Collaborateur", reseau: "Agence" });
  assert.equal(U.assainirPourDelegue("create", { email: "t@exemple.fr", role: "Test" }).role, "Test");
  const m = U.assainirPourDelegue("update_account", { email: "n@exemple.fr", nom: "N", statut: "Désactivé", role: "Administrateur", credits: 9, illimite: true, ecosysteme: "public", tarifGroup: "x", template: "y", commission: 0, fidi_encaisse: true, expire: "" });
  assert.deepEqual(m, { action: "update_account", email: "n@exemple.fr", nom: "N", statut: "Désactivé" });
  assert.deepEqual(U.assainirPourDelegue("reset_password", { email: "n@exemple.fr", password: "choisi-par-le-delegue" }), { action: "reset_password", email: "n@exemple.fr" }, "mot de passe généré, jamais choisi");
});

test("délégué aux comptes : jamais sur un administrateur, un autre délégué, un client public ni lui-même", () => {
  const moi = "delegue@exemple.fr";
  assert.equal(U.intouchablePourDelegue({ email: "a@exemple.fr", role: "Administrateur", fonctions: [] }, moi), true);
  assert.equal(U.intouchablePourDelegue({ email: "b@exemple.fr", role: "Collaborateur", fonctions: ["facturation"] }, moi), true);
  assert.equal(U.intouchablePourDelegue({ email: "c@exemple.fr", role: "Collaborateur", fonctions: [], public: true }, moi), true);
  assert.equal(U.intouchablePourDelegue({ email: moi, role: "Collaborateur", fonctions: ["comptes"] }, moi), true);
  assert.equal(U.intouchablePourDelegue({ email: "d@exemple.fr", role: "Collaborateur", fonctions: [] }, moi), false);
  assert.equal(U.intouchablePourDelegue(null, moi), true);
});

test("routes : le contrôle vient avant tout ; ce qui est réservé à l'administrateur le reste", () => {
  const au = lire("admin-users.mjs");
  assert.ok(au.indexOf('if (!admin && !delegue) return authResp(403') < au.indexOf("JSON.parse(event.body"), "refus avant de lire la demande");
  assert.ok(au.indexOf("if (!ACTIONS_DELEGUE.includes(action))") < au.indexOf('if (action === "list")'));
  assert.match(au, /if \(delegue && intouchablePourDelegue\(userFromPage\(page\), me\.user\.email\)\) return authResp\(403/);
  assert.match(au, /action === "set_fonctions"\) \{\s*if \(!isSuperAdmin\(me\.user\.email\)\) return authResp\(403/);
  for (const f of ["factures-admin.mjs", "facture-paiement.mjs", "facture-relance.mjs", "contacts.mjs"]) assert.match(lire(f), /if \(!aFonction\(me, "facturation"\)\) return authResp\(403/, f);
  assert.match(lire("signup-link.mjs"), /if \(!aFonction\(me, "comptes"\)\) return authResp\(403/);
  // Jamais délégué : statistiques, assistance, profils & modules, grilles de tarifs, avoir, suppression de facture, réglages de bienvenue, diagnostic PayPal.
  for (const f of ["statistiques.mjs", "assistance.mjs", "templates.mjs", "tarifs.mjs", "offres.mjs", "facture-avoir.mjs", "facture-delete.mjs", "bienvenue.mjs", "paypal-diagnostic.mjs"]) {
    assert.doesNotMatch(lire(f), /aFonction\(/, f + " reste à l'administrateur");
  }
});

test("écran : la fiche vue par un délégué ne montre ni crédits, ni rôle, ni encaissement pour compte", () => {
  const css = fs.readFileSync(new URL("../compte.css", import.meta.url), "utf8"), html = fs.readFileSync(new URL("../index.html", import.meta.url), "utf8");
  for (const sel of ["#fcRole", "#fcCredits", "#fcQuota", "#fcIllimite", "#fcEcosysteme", "#fcTarif", "#fcTemplate", "#fcCommission", ".cpt-encaisse"]) assert.ok(css.includes(".cpt-delegue") && css.includes(sel), sel + " reste visible pour un délégué");
  assert.match(html, /class="border rounded p-2 mt-3 cpt-encaisse"/);
});
