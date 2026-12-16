// Impact des contraintes sur la valeur : calcul avant / après (contraintes-valeur.js) et branchements.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
require('../contraintes-valeur.js');
const C = globalThis.FidiContraintes;
const lire = (f) => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const avant = { med: 200000, min: 170000, max: 240000 };

test('terrain : la part retirée est déduite, valeur résiduelle gardée', () => {
  const r = C.calculer(avant, { surface: 1000, retire_m2: 400, residuelPct: 10, partTerrainPct: 100 });
  assert.equal(r.med, 128000);              // 200 000 × (1 − 0,4 × 0,9)
  assert.equal(r.min, 108800); assert.equal(r.max, 153600);
  assert.equal(r.perte_eur, 72000); assert.equal(r.perte_pct, 36);
  assert.equal(r.decote_secteurs_pct, 36);
});
test('aucun secteur retiré, aucune contrainte : valeur inchangée', () => {
  const r = C.calculer(avant, { surface: 1000, retire_m2: 0 });
  assert.deepEqual([r.med, r.min, r.max, r.perte_eur, r.perte_pct], [200000, 170000, 240000, 0, 0]);
});
test('valeurs par défaut : 10 % de valeur résiduelle, terrain compté à 100 %', () => {
  const r = C.calculer(avant, { surface: 1000, retire_m2: 1000 });
  assert.equal(r.med, 20000); assert.equal(r.residuelPct, 10); assert.equal(r.partTerrainPct, 100);
});
test('bien bâti : seule la part du terrain dans la valeur est touchée', () => {
  const r = C.calculer(avant, { surface: 1000, retire_m2: 500, residuelPct: 0, partTerrainPct: 30 });
  assert.equal(r.med, 170000);              // 200 000 × (1 − 0,3 × 0,5)
});
test('autres contraintes : pourcentages additionnés, appliqués après les secteurs', () => {
  const r = C.calculer(avant, { surface: 1000, retire_m2: 400, residuelPct: 10, autres: [{ nom: 'Servitude de passage', pct: 5 }, { nom: 'Pente forte', pct: 10 }, { nom: '', pct: 50 }, { nom: 'Sans effet', pct: 0 }] });
  assert.equal(r.autres.length, 2);
  assert.equal(r.med, Math.round(200000 * 0.64 * 0.85));
  assert.equal(r.decote_autres_pct, 15);
});
test('bornes : surface retirée plafonnée au terrain, décotes plafonnées, jamais de valeur négative', () => {
  const r = C.calculer(avant, { surface: 1000, retire_m2: 5000, residuelPct: -20, autres: [{ nom: 'a', pct: 400 }, { nom: 'b', pct: 80 }] });
  assert.equal(r.part_retiree, 1);
  assert.ok(r.med >= 0 && r.med <= avant.med);
  assert.equal(r.decote_autres_pct, 90);
  assert.equal(C.calculer(avant, { surface: 0, retire_m2: 300 }).med, 200000); // surface inconnue : rien n'est déduit
});
test('rapport : rien sans déduction appliquée, tableau avant / après sinon', () => {
  assert.equal(C.htmlRapport({ estimation: { valeur_med: 1 } }), '');
  const r = C.calculer(avant, { surface: 1000, retire_m2: 400, autres: [{ nom: 'Servitude <b>', pct: 5 }] });
  const h = C.htmlRapport({ estimation: { contraintes: { avant, ...r, secteurs: ['Zone rouge'] } } });
  assert.match(h, /Valeur sans les contraintes/); assert.match(h, /Valeur après contraintes/); assert.match(h, /Zone rouge/);
  assert.match(h, /200 000 €/); assert.ok(!h.includes('<b>\''), 'texte libre échappé'); assert.match(h, /Servitude &lt;b&gt;/);
  assert.match(h, /pas de barème officiel/);
});
test('branchements : écran, chaîne des ajustements, conservation, rapport', () => {
  const html = lire('index.html'), valo = lire('valorisation.js'), impl = lire('implantation.js');
  for (const id of ['contraintesPanel', 'ctrAppliedTag', 'estEcartSurface']) assert.ok(html.includes('id="' + id + '"'), id);
  assert.ok(html.includes('/contraintes-valeur.js') && html.includes('/contraintes-valeur.css'));
  assert.ok(impl.includes("CustomEvent('fidi:implantation')"), 'le potentiel constructible prévient l\'estimation');
  for (const f of ['etatApply', 'ruineApply']) assert.match(html, new RegExp('function ' + f + '\\([a-z]*\\)\\{\\s*try\\{ if\\(window\\.FidiContraintes\\) FidiContraintes\\.suspendre\\(\\)'), f);
  assert.ok(valo.includes("contraintes('suspendre')") && valo.includes("contraintes('reprendre')"));
  assert.ok(html.includes('FidiContraintes.reinitialiser()') && html.includes('FidiContraintes.restaurer()'));
  assert.ok(html.includes('window.fidiMajTuiles'), 'la tuile du bien analysé suit la valeur retenue');
  assert.ok(lire('netlify/functions/notion-save.mjs').includes('contraintes_reglages'));
  assert.ok(lire('netlify/functions/_etude_fields.mjs').includes('estimation.contraintes = ficheBien.contraintes'));
  assert.ok(lire('rapport-a4.js').includes('FidiContraintes.htmlRapport'));
  assert.ok(lire('mobile.css').includes('.ctr-avant-apres'));
});
test('terrain de plusieurs parcelles : la valeur reportée suit le total, pas seulement la première parcelle', () => {
  const html = lire('index.html');
  assert.ok(html.includes('window.__estTerrainAuto') && html.includes('window.__estTerrainCle !== cleT'));
  assert.ok(html.includes('function estRetenirCadastre'));
});
