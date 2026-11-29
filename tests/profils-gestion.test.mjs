// Profils & modules : tous les profils se modifient et se suppriment, sauf le profil complet ; un profil supprimé rend le profil complet.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
process.env.JWT_SECRET = process.env.JWT_SECRET || "secret-de-test-suffisamment-long-0123456789";
const T = await import("../netlify/functions/templates.mjs");
const lire = (f) => fs.readFileSync(new URL("../" + f, import.meta.url), "utf8");
const tous = (v) => Object.fromEntries(T.MODULES.map((m) => [m.key, v]));

test("sans rien en base : les profils d'origine, le complet marqué fixe", () => {
  const l = T.profilsEffectifs([]);
  assert.deepEqual(l.map((p) => p.slug), ["complet", "banque", "promoteur"]);
  assert.equal(l[0].fixe, true);
  assert.ok(!l[1].fixe && !l[1].modifie);
});

test("un profil d'origine modifié est remplacé par sa ligne, sans doublon", () => {
  const l = T.profilsEffectifs([{ id: "p1", slug: "banque", name: "Banque & courtiers", flags: { ...tous(false), dvf: true } }]);
  assert.deepEqual(l.map((p) => p.slug), ["complet", "banque", "promoteur"]);
  const b = l[1];
  assert.deepEqual([b.id, b.name, b.modifie, b.flags.dvf, b.flags.synthese], ["p1", "Banque & courtiers", true, true, false]);
});

test("un profil d'origine supprimé disparaît ; le complet ne peut être ni remplacé ni retiré", () => {
  const l = T.profilsEffectifs([{ id: "p1", slug: "banque", name: "Banque", flags: tous(true), supprime: true },
    { id: "p2", slug: "complet", name: "Bricolé", flags: tous(false), supprime: true }, { id: "p3", slug: "notaire", name: "Notaire", flags: tous(true) },
    { id: "p4", slug: "ancien", name: "Ancien", flags: tous(true), supprime: true }]);
  assert.deepEqual(l.map((p) => p.slug), ["complet", "promoteur", "notaire"]);
  assert.equal(l[0].name, "Complet (Agent immobilier)");
  assert.equal(l[0].flags.dvf, true);
});

test("serveur : suppression par slug, rattachement des comptes au profil complet, complet protégé", () => {
  const js = lire("netlify/functions/templates.mjs");
  assert.match(js, /filter: \{ property: "Template", select: \{ equals: cible \} \}/);
  assert.match(js, /"Template": P\.select\(PROFIL_REPLI\)/);
  assert.match(js, /cible === PROFIL_REPLI\) return authResp\(400/);
  assert.match(js, /slug === PROFIL_REPLI\) return authResp\(400/);
  assert.ok(js.indexOf("if (!isAdmin) return authResp(403") < js.indexOf('action === "delete"'), "administrateur vérifié avant toute écriture");
});

test("écran : seuls le profil complet et un site sans stockage sont en lecture seule ; la suppression envoie le slug", () => {
  const js = lire("compte-profils.js");
  assert.match(js, /var lecture = !!p\.fixe \|\| !etat\.modifiable;/);
  assert.match(js, /action: 'delete', id: p\.id, slug: p\.slug/);
  assert.doesNotMatch(js, /lecture seule\. « Dupliquer »/);
});
