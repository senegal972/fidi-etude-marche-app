// Copies d'une étude gardées avant relance : vraie fonction traiter() sur un magasin en mémoire.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
process.env.JWT_SECRET = process.env.JWT_SECRET || "secret-de-test-suffisamment-long-0123456789";
const V = await import("../netlify/functions/etude-versions.mjs");
const lire = (f) => fs.readFileSync(new URL("../" + f, import.meta.url), "utf8");

function magasin() {
  const m = new Map();
  return { m, set: async (k, v, o) => { m.set(k, { v: String(v), meta: (o && o.metadata) || {} }); }, get: async (k) => (m.has(k) ? JSON.parse(m.get(k).v) : null),
    getMetadata: async (k) => (m.has(k) ? { metadata: m.get(k).meta } : null), delete: async (k) => { m.delete(k); },
    list: async ({ prefix }) => ({ blobs: [...m.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })) }) };
}
const moi = { user: { email: "laura@exemple.fr", nom: "Fidi Laura", role: "Collaborateur" } };
const REF = "FIDI-EM-20261120-DUPONT-97213";
const copie = (surface) => ({ data: { localisation: { label: "12 rue des Flamboyants", citycode: "97213" }, type_bien: "maison", estimation: { valeur_med: 300000 + surface } }, inputs: { adresse: "12 rue des Flamboyants", typeBien: "maison", surface } });
const appel = async (store, methode, x, droits = { voir: true, modifier: true }) => {
  const ev = methode === "GET" ? { httpMethod: "GET", queryStringParameters: x } : { httpMethod: "POST", body: JSON.stringify(x) };
  const r = await V.traiter(ev, moi, store, async (ref) => (ref === REF ? droits : null));
  return { code: r.statusCode, ...JSON.parse(r.body) };
};
const pause = () => new Promise((ok) => setTimeout(ok, 3));

test("garder puis relire : la copie revient intacte, résumée dans la liste", async () => {
  const s = magasin();
  const g = await appel(s, "POST", { action: "garder", ref: REF, data: copie(120), motif: "relance" });
  assert.deepEqual([g.code, g.versions], [200, 1]);
  const l = await appel(s, "GET", { ref: REF });
  assert.equal(l.versions.length, 1);
  assert.deepEqual([l.versions[0].adresse, l.versions[0].type, l.versions[0].surface, l.versions[0].estimation, l.versions[0].par, l.versions[0].motif], ["12 rue des Flamboyants", "maison", 120, 300120, "Fidi Laura", "relance"]);
  const v = await appel(s, "GET", { ref: REF, id: l.versions[0].id });
  assert.deepEqual(v.data, copie(120));
});

test("les plus récentes d'abord ; au-delà de la limite, les plus anciennes sont retirées", async () => {
  const s = magasin();
  for (let i = 0; i < V.VERSIONS_MAX + 3; i++) { await appel(s, "POST", { action: "garder", ref: REF, data: copie(100 + i) }); await pause(); }
  const l = await appel(s, "GET", { ref: REF });
  assert.equal(l.versions.length, V.VERSIONS_MAX);
  assert.equal(l.versions[0].surface, 100 + V.VERSIONS_MAX + 2, "la dernière gardée en tête");
  assert.equal(l.versions[l.versions.length - 1].surface, 103, "les trois premières ont été retirées");
});

test("droits du dossier : étude inconnue ou invisible → 404 ; lecture seule → on lit, on ne dépose ni ne retire", async () => {
  const s = magasin();
  await appel(s, "POST", { action: "garder", ref: REF, data: copie(120) });
  const id = (await appel(s, "GET", { ref: REF })).versions[0].id;
  assert.equal((await appel(s, "GET", { ref: "FIDI-EM-AUTRE" })).code, 404);
  assert.equal((await appel(s, "GET", { ref: REF }, { voir: false, modifier: false })).code, 404, "même réponse qu'une étude absente");
  const lecteur = { voir: true, modifier: false };
  assert.equal((await appel(s, "GET", { ref: REF, id }, lecteur)).code, 200);
  assert.equal((await appel(s, "POST", { action: "garder", ref: REF, data: copie(1) }, lecteur)).code, 403);
  assert.equal((await appel(s, "POST", { action: "supprimer", ref: REF, id }, lecteur)).code, 403);
  assert.equal(s.m.size, 1, "rien n'a bougé");
  assert.equal((await appel(s, "POST", { action: "supprimer", ref: REF, id })).code, 200);
  assert.equal(s.m.size, 0);
});

test("demandes invalides : 400, rien d'écrit", async () => {
  const s = magasin();
  assert.equal((await appel(s, "GET", { ref: "../autre" })).code, 400);
  assert.equal((await appel(s, "GET", { ref: REF, id: "abc" })).code, 400);
  assert.equal((await appel(s, "POST", { action: "garder", ref: REF, data: { inputs: {} } })).code, 400);
  assert.equal((await appel(s, "POST", { action: "autre", ref: REF })).code, 400);
  assert.equal(s.m.size, 0);
});

test("route : session vérifiée avant tout, droits lus sur le dossier Notion, redirection déclarée", () => {
  const js = lire("netlify/functions/etude-versions.mjs");
  assert.ok(js.indexOf('if (!me) return authResp(401') < js.indexOf("getNamedStore(event"));
  assert.match(js, /accesDossier\(lecteur, page\)/);
  assert.match(lire("netlify.toml"), /from\s+= "\/api\/etude-versions"/);
  // La première règle qui correspond l'emporte : la redirection doit précéder toute règle générale (incident de la 1.64.0 : route servie par la page d'accueil).
  const toml = lire("netlify.toml"), ici = toml.indexOf('from   = "/api/etude-versions"');
  for (const generale of ['"/api/*"', '"/*"']) { const g = toml.search(new RegExp('from\\s*=\\s*' + generale.replace(/[*/]/g, "\\$&"))); assert.ok(g < 0 || ici < g, "redirection placée après la règle " + generale); }
});
