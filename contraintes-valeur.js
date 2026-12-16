// ═══════════════════════════════════════════════════════════════════════════
// Impact des contraintes sur la valeur (FidiContraintes) : la partie du terrain retirée du
// potentiel constructible (zones du PPRN, zone agricole ou naturelle — implantation.js) et
// toute autre contrainte saisie diminuent l'estimation vénale. Le bloc « Avant / Après »
// s'affiche dans la carte « Estimation vénale ».
// Dernier ajustement de la chaîne : état ou ruine → valorisation → contraintes.
// Les pourcentages sont des HYPOTHÈSES modifiables à l'écran : il n'existe aucun barème officiel.
// ═══════════════════════════════════════════════════════════════════════════
(function (window, document) {
  'use strict';

  var RESIDUEL_DEFAUT = 10;       // % de la valeur au m² que garde un terrain non constructible (agrément, jardin) — hypothèse
  var PART_TERRAIN_BATI = 30;     // % de la valeur d'un bien bâti attribuée à son terrain — hypothèse
  var AUTRES_MAX = 8, PCT_AUTRES_MAX = 90;
  var SUGGESTIONS = ['Servitude de passage', 'Forêt publique (régime forestier)', '50 pas géométriques', 'Zone de présomption archéologique', 'Pente forte', 'Terrain enclavé', 'Ligne électrique haute tension', 'Canalisation enterrée', 'Espace boisé classé', 'Emplacement réservé'];

  var nombre = function (v) { var n = Number(String(v == null ? '' : v).replace(',', '.')); return isFinite(n) ? n : 0; };
  var borner = function (v, a, b) { return Math.max(a, Math.min(b, v)); };

  // ─── Calcul (pur, testé) ───
  // avant : { med, min, max } ; o : { surface, retire_m2, residuelPct, partTerrainPct, autres:[{ nom, pct }] }.
  // Valeur après = valeur × [1 − part du terrain × part retirée × (1 − valeur résiduelle)] × (1 − Σ autres décotes).
  function calculer(avant, o) {
    o = o || {};
    var surface = Math.max(0, nombre(o.surface)), retire = borner(nombre(o.retire_m2), 0, surface || 0);
    var part = surface > 0 ? retire / surface : 0;
    var residuel = borner(o.residuelPct === '' || o.residuelPct == null ? RESIDUEL_DEFAUT : nombre(o.residuelPct), 0, 100) / 100;
    var partTerrain = borner(o.partTerrainPct === '' || o.partTerrainPct == null ? 100 : nombre(o.partTerrainPct), 0, 100) / 100;
    var decoteSecteurs = partTerrain * part * (1 - residuel);
    var autres = (o.autres || []).map(function (a) { return { nom: String((a && a.nom) || '').trim().slice(0, 80), pct: borner(nombre(a && a.pct), 0, PCT_AUTRES_MAX) }; })
      .filter(function (a) { return a.nom && a.pct > 0; }).slice(0, AUTRES_MAX);
    var sommeAutres = borner(autres.reduce(function (s, a) { return s + a.pct; }, 0), 0, PCT_AUTRES_MAX) / 100;
    var facteur = (1 - decoteSecteurs) * (1 - sommeAutres);
    var v = function (x) { return Math.max(0, Math.round(nombre(x) * facteur)); };
    var a = avant || {}, med = v(a.med);
    return { med: med, min: v(a.min), max: v(a.max), facteur: facteur, part_retiree: part, retire_m2: retire, surface: surface,
      residuelPct: Math.round(residuel * 1000) / 10, partTerrainPct: Math.round(partTerrain * 1000) / 10,
      decote_secteurs_pct: Math.round(decoteSecteurs * 1000) / 10, autres: autres, decote_autres_pct: Math.round(sommeAutres * 1000) / 10,
      perte_eur: Math.max(0, Math.round(nombre(a.med)) - med), perte_pct: Math.round((1 - facteur) * 1000) / 10 };
  }
  var eurTxt = function (n) { return Math.round(n).toLocaleString('fr-FR').replace(/ | /g, ' ') + ' €'; };
  var pctTxt = function (n) { return String(Math.round(n * 10) / 10).replace('.', ',') + ' %'; };
  var echap = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };

  // Bloc du rapport A4 (teintes de référence du rapport, styles en ligne comme les autres blocs imprimés). Rien si l'ajustement n'est pas appliqué.
  function htmlRapport(d) {
    var c = d && d.estimation && d.estimation.contraintes;
    if (!c || !c.avant || !(c.avant.med > 0) || !(c.perte_eur > 0)) return '';
    var td = 'padding:1.4mm 2mm;border-bottom:.5pt solid #e2e7ef;', l = '';
    var ligne = function (a, b, fort) { l += '<tr><td style="' + td + (fort ? 'font-weight:700;' : '') + '">' + a + '</td><td style="' + td + 'text-align:right;white-space:nowrap;' + (fort ? 'font-weight:700;' : '') + '">' + b + '</td></tr>'; };
    ligne('Valeur sans les contraintes', eurTxt(c.avant.med) + ' <span style="color:#667;">(' + eurTxt(c.avant.min) + ' à ' + eurTxt(c.avant.max) + ')</span>');
    if (c.retire_m2 > 0) ligne('Terrain retiré du potentiel constructible' + (c.secteurs && c.secteurs.length ? ' — ' + echap(c.secteurs.join(', ')) : '') +
      ' : environ ' + Math.round(c.retire_m2).toLocaleString('fr-FR') + ' m² sur ' + Math.round(c.surface).toLocaleString('fr-FR') + ' m² (' + pctTxt(c.part_retiree * 100) + '), valeur résiduelle retenue ' + pctTxt(c.residuelPct) +
      (c.partTerrainPct < 100 ? ', terrain compté pour ' + pctTxt(c.partTerrainPct) + ' de la valeur' : ''), '− ' + pctTxt(c.decote_secteurs_pct));
    (c.autres || []).forEach(function (a) { ligne(echap(a.nom), '− ' + pctTxt(a.pct)); });
    ligne('Valeur après contraintes', eurTxt(c.med) + ' <span style="color:#667;font-weight:400;">(' + eurTxt(c.min) + ' à ' + eurTxt(c.max) + ')</span>', true);
    ligne('Moins-value', '− ' + eurTxt(c.perte_eur) + ' (− ' + pctTxt(c.perte_pct) + ')', true);
    return '<div class="rpt-block rpt-sec" style="border:.6pt solid #cfd8e6;border-radius:2mm;padding:3mm;">' +
      '<div style="font-size:9.5pt;font-weight:800;color:#1a3a6e;margin-bottom:1.5mm;">Impact des contraintes sur la valeur — avant / après</div>' +
      '<table style="width:100%;border-collapse:collapse;font-size:8.5pt;">' + l + '</table>' +
      '<div style="font-size:7pt;color:#667;margin-top:1.5mm;">Pourcentages indicatifs retenus par l\'auteur de l\'étude : il n\'existe pas de barème officiel. La valeur résiduelle d\'un terrain non constructible et l\'effet de chaque contrainte se confirment par des ventes comparables.</div></div>';
  }

  var api = { calculer: calculer, htmlRapport: htmlRapport, RESIDUEL_DEFAUT: RESIDUEL_DEFAUT, PART_TERRAIN_BATI: PART_TERRAIN_BATI };
  window.FidiContraintes = api;
  if (!document) return;

  // ─── Écran ───
  var $ = function (id) { return document.getElementById(id); };
  var lireBorne = function (id) { var e = $(id); return e ? (Number((e.textContent || '').replace(/[^\d]/g, '')) || 0) : 0; };
  var etat = { avant: null, pose: null, restaure: false };   // avant = valeurs sans les contraintes ; pose = valeurs écrites par ce module

  function donnees() { var d = window.__fidiData = window.__fidiData || {}; d.estimation = d.estimation || {}; return d; }
  function reglages() { var d = donnees(); if (!d.contraintes_valeur) d.contraintes_valeur = { autres: [] }; if (!d.contraintes_valeur.autres) d.contraintes_valeur.autres = []; return d.contraintes_valeur; }
  function estTerrain() { return String(donnees().type_bien || (window.__fidiInputs || {}).type || '').toLowerCase().indexOf('terrain') >= 0; }
  // Terrain déjà évalué au barème agricole ou naturel : il n'est pas constructible, un secteur de risque ne lui retire rien de plus.
  function horsConstructible() { return /agricole|naturel/.test(String(donnees().estimation.zonage_nature || '')); }
  function implantation() {
    var r = window.__fidiImplantation, c = donnees().estimation.contraintes;
    if (horsConstructible()) return { surface: nombre(r && r.surface), retire_m2: 0, secteurs: [] };
    if (r && nombre(r.surface) > 0) return { surface: nombre(r.surface), retire_m2: nombre(r.retire_m2), secteurs: (r.secteurs || []).filter(function (s) { return s.retire && s.m2 > 0; }).map(function (s) { return s.nom; }) };
    if (c && etat.restaure) return { surface: nombre(c.surface), retire_m2: nombre(c.retire_m2), secteurs: c.secteurs || [] }; // étude rouverte, potentiel pas encore relu
    return { surface: 0, retire_m2: 0, secteurs: [] };
  }
  function parametres() {
    var g = reglages(), i = implantation();
    // Une parcelle ajoutée sans contour (surface saisie à la main) n'est pas dans le potentiel constructible : elle compte dans le terrain, sans secteur retiré.
    var total = 0; try { if (typeof window.terrainTotalSurface === 'function') total = nombre(window.terrainTotalSurface()); } catch (e) {}
    if (i.surface > 0 && total > i.surface * 1.02) i.surface = total;
    return { surface: i.surface, retire_m2: i.retire_m2, secteurs: i.secteurs, autres: g.autres,
      residuelPct: g.residuelPct === undefined ? RESIDUEL_DEFAUT : g.residuelPct,
      partTerrainPct: g.partTerrainPct === undefined ? (estTerrain() ? 100 : PART_TERRAIN_BATI) : g.partTerrainPct };
  }
  // Appliqué d'office pour un terrain dès qu'une contrainte pèse ; pour un bien bâti, sur décision de l'utilisateur.
  function voulu(r) { var g = reglages(); return g.applique === true || (g.applique === undefined && estTerrain() && r.perte_pct > 0); }
  function ecrire(v) {
    var poser = function (id, x) { var e = $(id); if (e) e.textContent = typeof window.fmtEur === 'function' ? window.fmtEur(x) : eurTxt(x); };
    poser('est-valeur', v.med); poser('est-med', v.med); poser('est-min', v.min); poser('est-max', v.max);
    var d = donnees(); d.estimation.valeur_med = v.med; d.estimation.valeur_min = v.min; d.estimation.valeur_max = v.max;
  }
  var enPlace = function () { return !!(etat.pose && lireBorne('est-med') === etat.pose.med && etat.pose.med > 0); };

  // Avant qu'un autre ajustement lise l'estimation à l'écran : on y remet la valeur sans les contraintes.
  api.suspendre = function () { if (enPlace() && etat.avant) ecrire(etat.avant); etat.pose = null; };
  // Après tout autre ajustement (état, ruine, valorisation) ou tout changement du potentiel : on repart de la valeur affichée.
  api.reprendre = function () {
    if (!$('est-med')) return;
    if (!enPlace()) etat.avant = { med: lireBorne('est-med'), min: lireBorne('est-min'), max: lireBorne('est-max') };
    etat.pose = null;
    var d = donnees(), p = parametres();
    if (!etat.avant || !(etat.avant.med > 0)) { delete d.estimation.contraintes; dessiner(null, p); return; }
    var r = calculer(etat.avant, p);
    if (voulu(r) && r.perte_pct > 0) {
      ecrire(r); etat.pose = { med: r.med, min: r.min, max: r.max };
      d.estimation.contraintes = { avant: { med: etat.avant.med, min: etat.avant.min, max: etat.avant.max }, med: r.med, min: r.min, max: r.max, perte_eur: r.perte_eur, perte_pct: r.perte_pct,
        surface: r.surface, retire_m2: r.retire_m2, part_retiree: r.part_retiree, secteurs: p.secteurs, residuelPct: r.residuelPct, partTerrainPct: r.partTerrainPct,
        decote_secteurs_pct: r.decote_secteurs_pct, autres: r.autres };
    } else { ecrire(etat.avant); delete d.estimation.contraintes; }
    dessiner(r, p);
    var tag = $('ctrAppliedTag'); if (tag) tag.textContent = d.estimation.contraintes ? ('contraintes − ' + pctTxt(r.perte_pct) + ' déduites') : '';
    try { if (typeof window.fidiMajTuiles === 'function') window.fidiMajTuiles(); } catch (e) {}
  };
  api.reinitialiser = function () { etat.avant = null; etat.pose = null; etat.restaure = false; var t = $('ctrAppliedTag'); if (t) t.textContent = ''; var b = $('contraintesPanel'); if (b) { b.classList.add('d-none'); b.innerHTML = ''; } };
  // Étude rouverte : l'estimation enregistrée porte déjà la décote ; on repart de la valeur d'avant.
  api.restaurer = function () {
    var c = donnees().estimation.contraintes;
    etat.pose = null; etat.avant = null; etat.restaure = !!c;
    if (c && c.avant && c.avant.med > 0 && lireBorne('est-med') === Math.round(c.med)) { etat.avant = { med: c.avant.med, min: c.avant.min, max: c.avant.max }; etat.pose = { med: c.med, min: c.min, max: c.max }; }
    api.reprendre();
  };

  function dessiner(r, p) {
    var b = $('contraintesPanel'); if (!b) return;
    var g = reglages(), actif = !!donnees().estimation.contraintes;
    if (!r || (!(p.retire_m2 > 0) && !g.autres.length && !g.ouvert)) {
      b.classList.remove('d-none');
      b.innerHTML = r ? '<button type="button" class="btn btn-sm btn-light ctr-ouvrir" data-ctr="ouvrir"><i class="bi bi-sliders me-1"></i>Ajouter une contrainte qui pèse sur la valeur…</button>' : '';
      if (!r) b.classList.add('d-none');
      return;
    }
    var m2 = function (n) { return Math.round(n).toLocaleString('fr-FR') + ' m²'; };
    var champ = function (id, val, max) { return '<input type="number" inputmode="decimal" class="form-control ctr-pct" data-ctr-champ="' + id + '" min="0" max="' + (max || 100) + '" step="1" value="' + echap(val) + '" aria-label="Pourcentage"> %'; };
    var h = '<div class="ctr-tete"><i class="bi bi-graph-down-arrow me-1"></i>Impact des contraintes sur la valeur <span class="ctr-etat">' + (actif ? 'appliqué à l\'estimation' : 'non appliqué') + '</span></div>';
    h += '<div class="ctr-avant-apres"><div class="ctr-case"><span>Avant — sans les contraintes</span><b>' + eurTxt(etat.avant.med) + '</b><small>' + eurTxt(etat.avant.min) + ' à ' + eurTxt(etat.avant.max) + '</small></div>' +
      '<div class="ctr-fleche" aria-hidden="true"><i class="bi bi-arrow-right"></i></div>' +
      '<div class="ctr-case ctr-apres"><span>Après — contraintes déduites</span><b>' + eurTxt(r.med) + '</b><small>' + eurTxt(r.min) + ' à ' + eurTxt(r.max) + '</small></div>' +
      '<div class="ctr-case ctr-perte"><span>Moins-value</span><b>− ' + eurTxt(r.perte_eur) + '</b><small>− ' + pctTxt(r.perte_pct) + '</small></div></div>';
    h += '<table class="ctr-table"><tbody>';
    if (p.retire_m2 > 0) {
      h += '<tr><th scope="row">Terrain retiré du potentiel constructible' + (p.secteurs.length ? '<small>' + echap(p.secteurs.join(', ')) + '</small>' : '') + '</th><td>environ ' + m2(r.retire_m2) + ' sur ' + m2(r.surface) + ' (' + pctTxt(r.part_retiree * 100) + ')</td><td class="ctr-moins">− ' + pctTxt(r.decote_secteurs_pct) + '</td></tr>';
      h += '<tr><th scope="row">Valeur gardée par le terrain non constructible<small>agrément, jardin : hypothèse à ajuster</small></th><td>' + champ('residuelPct', p.residuelPct) + '</td><td></td></tr>';
      if (!estTerrain()) h += '<tr><th scope="row">Part du terrain dans la valeur du bien<small>bien bâti : hypothèse à ajuster</small></th><td>' + champ('partTerrainPct', p.partTerrainPct) + '</td><td></td></tr>';
    } else h += '<tr><th scope="row">Terrain retiré du potentiel constructible</th><td colspan="2" class="ctr-neutre">' + (horsConstructible() ? 'terrain déjà évalué comme non constructible (barème agricole ou naturel)' : 'aucun secteur retiré dans « Potentiel constructible »') + '</td></tr>';
    g.autres.forEach(function (a, i) {
      h += '<tr><th scope="row"><input type="text" class="form-control ctr-nom" list="ctrSuggestions" maxlength="80" data-ctr-autre="' + i + '" data-ctr-part="nom" value="' + echap(a.nom) + '" placeholder="Nature de la contrainte" aria-label="Nature de la contrainte"></th>' +
        '<td><input type="number" inputmode="decimal" class="form-control ctr-pct" min="0" max="' + PCT_AUTRES_MAX + '" step="1" data-ctr-autre="' + i + '" data-ctr-part="pct" value="' + echap(a.pct) + '" aria-label="Décote en pourcentage"> % de décote</td>' +
        '<td><button type="button" class="btn btn-sm btn-outline-light" data-ctr="retirer" data-i="' + i + '" aria-label="Retirer cette contrainte"><i class="bi bi-trash"></i></button></td></tr>';
    });
    h += '</tbody></table><datalist id="ctrSuggestions">' + SUGGESTIONS.map(function (s) { return '<option value="' + echap(s) + '">'; }).join('') + '</datalist>';
    h += '<div class="ctr-actions">' + (g.autres.length < AUTRES_MAX ? '<button type="button" class="btn btn-sm btn-light" data-ctr="ajouter"><i class="bi bi-plus-lg me-1"></i>Autre contrainte</button>' : '') +
      '<label class="ctr-appliquer"><input type="checkbox" class="form-check-input" data-ctr="appliquer"' + (actif ? ' checked' : '') + '> Déduire de l\'estimation</label></div>';
    h += '<p class="ctr-note">Le terrain retiré vient du module « Potentiel constructible » (zones du PPRN, zones non constructibles du PLU) : il suit les cases que vous y cochez. Les pourcentages sont des hypothèses, sans barème officiel — à confirmer par des ventes comparables.' +
      (!estTerrain() && !actif && r.perte_pct > 0 ? ' Bien bâti : la déduction n\'est pas appliquée d\'office, cochez la case pour la retenir.' : '') + '</p>';
    b.classList.remove('d-none'); b.innerHTML = h;
  }

  function modifie() { if (window.FidiGuard && window.FidiGuard.setDirty) window.FidiGuard.setDirty(); }
  document.addEventListener('click', function (e) {
    var t = e.target && e.target.closest ? e.target.closest('[data-ctr]') : null;
    if (!t || !$('contraintesPanel') || !$('contraintesPanel').contains(t)) return;
    var g = reglages(), a = t.getAttribute('data-ctr');
    if (a === 'ouvrir' || a === 'ajouter') { g.ouvert = true; if (g.autres.length < AUTRES_MAX) g.autres.push({ nom: '', pct: '' }); }
    else if (a === 'retirer') g.autres.splice(Number(t.getAttribute('data-i')), 1);
    else if (a === 'appliquer') g.applique = !!t.checked;
    else return;
    modifie(); api.reprendre();
  });
  document.addEventListener('change', function (e) {
    var t = e.target; if (!t || !t.getAttribute || !$('contraintesPanel') || !$('contraintesPanel').contains(t)) return;
    var g = reglages(), c = t.getAttribute('data-ctr-champ'), i = t.getAttribute('data-ctr-autre');
    if (c) { if (t.value === '') delete g[c]; else g[c] = borner(nombre(t.value), 0, 100); }
    else if (i != null && g.autres[Number(i)]) { var part = t.getAttribute('data-ctr-part'); g.autres[Number(i)][part] = part === 'pct' ? (t.value === '' ? '' : borner(nombre(t.value), 0, PCT_AUTRES_MAX)) : String(t.value).slice(0, 80); }
    else return;
    modifie(); api.reprendre();
  });
  // Le potentiel constructible vient d'être recalculé (secteur coché, zones du PPRN lues…) : l'estimation suit.
  document.addEventListener('fidi:implantation', function () { etat.restaure = false; try { api.reprendre(); } catch (e) {} });
})(typeof window === 'undefined' ? globalThis : window, typeof document === 'undefined' ? undefined : document);
