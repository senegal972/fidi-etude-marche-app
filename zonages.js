// Zonages réglementaires du terrain (Martinique, Guadeloupe, Guyane, Saint-Martin) : archéologie, 50 pas géométriques, forêt publique,
// zone agricole. Le contrôle est fait par le serveur (/api/zonages) ; ce module l'appelle quand le contour de la parcelle est connu,
// affiche le tableau sous « Usage des sols » et fournit le bloc du rapport A4. Le relevé est gardé avec l'étude (__fidiData.zonages).
(function (window, document) {
  'use strict';
  var TERRITOIRES = { '971': 1, '972': 1, '973': 1, '978': 1 };
  var ETATS = { present: 'Présent', absent: 'Absent', non_releve: 'Non relevé', arrete_carte: 'Arrêté existant, carte à lire' };
  var NIVEAUX = { bloquant: 'Bloquant', conditions: 'Sous conditions', incomplet: 'Relevé incomplet', compatible: 'Aucun zonage relevé' };
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function couvert(insee) { return !!TERRITOIRES[String(insee || '').slice(0, 3)]; }
  function dateFr(iso) { var d = new Date(iso); return isNaN(d) ? '' : d.toLocaleDateString('fr-FR'); }
  function nombre(n) { return Number(n || 0).toLocaleString('fr-FR'); }
  function mesure(z) { return z.etat === 'present' && z.surface_m2 ? 'environ ' + nombre(z.surface_m2) + ' m² (' + z.pct + ' % du terrain)' : ''; }
  function sourcesTexte(z) {
    return (z.sources || []).map(function (s) { return s.nom + (s.etat === 'lue' ? '' : ' — non lue : ' + s.raison); }).join(' ; ');
  }
  function etatTexte(z) { return ETATS[z.etat] + (z.partiel ? ' (une source non lue)' : '') + (z.indicatif && z.etat !== 'non_releve' ? ' — indicatif' : ''); }

  // ─── Rapport A4 (pur ; seul endroit du module qui porte des styles en ligne, aux teintes de référence du rapport) ───────────
  function htmlRapport(r) {
    if (!r || !r.couvert || !r.zonages) return '';
    var coul = { present: '#b8860b', arrete_carte: '#b8860b', absent: '#2e7d32', non_releve: '#6a7385' };
    var lignes = r.zonages.map(function (z) {
      var c = z.niveau === 'bloquant' ? '#b3261e' : coul[z.etat];
      return '<tr><td style="padding:1.6mm 2mm;border-bottom:.5pt solid #e2e7ef;font-weight:700;width:34mm;vertical-align:top;">' + esc(z.titre) + '</td>' +
        '<td style="padding:1.6mm 2mm;border-bottom:.5pt solid #e2e7ef;width:40mm;vertical-align:top;color:' + c + ';font-weight:700;">' + esc(etatTexte(z)) + (mesure(z) ? '<div style="font-weight:400;color:#445;font-size:8pt;">' + esc(mesure(z)) + '</div>' : '') + '</td>' +
        '<td style="padding:1.6mm 2mm;border-bottom:.5pt solid #e2e7ef;vertical-align:top;font-size:8.5pt;">' + (z.details || []).map(esc).join('<br>') +
          (z.regle ? '<div style="margin-top:1mm;color:#1a3a6e;">' + esc(z.regle) + '</div>' : '') +
          (z.cartes || []).filter(function (c) { return c.ici; }).map(function (c) { return '<div style="margin-top:1mm;">Carte du zonage de ' + esc(c.commune) + ' (PDF, ' + esc(z.autorite || 'DAC') + ') : <a href="' + esc(c.url) + '" style="color:#2652a0;word-break:break-all;">' + esc(c.url) + '</a></div>'; }).join('') +
          '<div style="margin-top:1mm;color:#6a7385;font-size:7.5pt;">Source : ' + esc(sourcesTexte(z) || '—') + '</div></td></tr>';
    }).join('');
    return '<div class="rpt-block rpt-sec"><h3>Zonages réglementaires du terrain</h3>' +
      '<p style="font-size:8.5pt;margin:0 0 2mm;">' + esc(r.territoire_nom) + (r.commune ? ' · ' + esc(r.commune) : '') + ' — relevé du ' + esc(dateFr(r.releve_le)) +
        ' · niveau : <strong>' + esc(NIVEAUX[r.niveau] || '') + '</strong>' + ' · ' + esc(portee(r)) + '</p>' +
      '<table style="width:100%;border-collapse:collapse;font-size:9pt;">' + lignes + '</table>' +
      '<p style="font-size:7.5pt;color:#6a7385;margin:2mm 0 0;">' + (r.reserves || []).map(esc).join(' ') + '</p></div>';
  }

  // Terrain complet : contour de la parcelle principale + contours des parcelles ajoutées → un seul ensemble de polygones.
  // Rend { geometrie, parcelles } ; une parcelle ajoutée sans contour n'est pas comptée (sans_contour).
  function polygones(g) {
    if (!g) return [];
    if (g.type === 'Feature') return polygones(g.geometry);
    if (g.type === 'Polygon') return [g.coordinates];
    if (g.type === 'MultiPolygon') return g.coordinates.slice();
    return [];
  }
  function terrainComplet(principale, ajoutees) {
    var base = polygones(principale); if (!base.length) return { geometrie: principale || null, parcelles: principale ? 1 : 0, sans_contour: 0 };
    var n = 1, sans = 0, tous = base;
    (ajoutees || []).forEach(function (f) { var p = polygones(f); if (p.length) { tous = tous.concat(p); n++; } else sans++; });
    return { geometrie: n > 1 ? { type: 'MultiPolygon', coordinates: tous } : principale, parcelles: n, sans_contour: sans };
  }
  function portee(r) {
    if (r.au_point) return 'contrôle fait au point de l\'adresse : le contour de la parcelle n\'est pas connu';
    var n = r.parcelles || 1;
    return (n > 1 ? 'sur le contour des ' + n + ' parcelles du terrain' : 'sur le contour de la parcelle') + ', environ ' + nombre(r.surface_terrain_m2) + ' m²' +
      (r.sans_contour ? ' — ' + r.sans_contour + ' parcelle' + (r.sans_contour > 1 ? 's ajoutées non contrôlées' : ' ajoutée non contrôlée') + ' (contour introuvable au cadastre)' : '');
  }

  var api = { htmlRapport: htmlRapport, couvert: couvert, terrainComplet: terrainComplet, portee: portee, ETATS: ETATS, NIVEAUX: NIVEAUX };
  window.FidiZonages = api;
  if (!document) return;

  // ─── Écran ──────────────────────────────────────────────────────────────────────────────────────────────────────────────
  var etat = { tour: 0 };
  function boite() {
    var b = document.getElementById('zonagesInfo'); if (b) return b;
    var ancre = document.getElementById('daafOnfInfo') || document.getElementById('constructInfo'); if (!ancre || !ancre.parentNode) return null;
    b = document.createElement('div'); b.id = 'zonagesInfo'; b.className = 'zn-bloc'; b.setAttribute('data-flag', 'zonages');
    ancre.parentNode.insertBefore(b, ancre.nextSibling);
    b.addEventListener('click', function (e) { if (e.target.closest('[data-zn="relever"]')) relancer(); });
    try { if (window.FidiFlags && FidiFlags.apply) FidiFlags.apply(); } catch (e) {}
    return b;
  }
  // Cartes en PDF (arrêté suivi de ses planches) : celle de la commune du terrain en bouton, les autres du territoire en liste.
  function lienCarte(c, classe) {
    return '<a' + (classe ? ' class="' + classe + '"' : '') + ' href="' + esc(c.url) + '" target="_blank" rel="noopener"><i class="bi bi-file-earmark-pdf" aria-hidden="true"></i> ' +
      esc(c.ici ? 'Ouvrir la carte de ' + c.commune + ' (PDF)' : c.commune) + '</a>';
  }
  function lienArrete(c) { return c.arrete_url ? ' · <a href="' + esc(c.arrete_url) + '" target="_blank" rel="noopener">texte de l\'arrêté (PDF)</a>' : ''; }
  function cartesHtml(z) {
    var cs = z.cartes || [], docs = z.documents || []; if (!cs.length && !docs.length) return '';
    var ici = cs.filter(function (c) { return c.ici; }), autres = cs.filter(function (c) { return !c.ici; });
    var titre = ici.length ? 'Autres communes dotées d\'un zonage' : 'Communes dotées d\'un zonage — arrêté et cartes (PDF)';
    var liste = '<ul>' + autres.map(function (c) { return '<li>' + lienCarte(c) + (c.arrete ? ' <small>arrêté ' + esc(c.arrete) + '</small>' : '') + (c.arrete_url ? '<small>' + lienArrete(c) + '</small>' : '') + '</li>'; }).join('') + '</ul>';
    return '<div class="zn-cartes">' +
      ici.map(function (c) {
        return '<div>' + lienCarte(c, 'zn-carte-ici') + '<small>' + (c.arrete_url ? 'Carte annexée à l\'arrêté' + (c.arrete ? ' ' + esc(c.arrete) : '') + lienArrete(c) + '.' : (c.arrete ? 'Arrêté ' + esc(c.arrete) + ', suivi de ses cartes.' : 'Arrêté de zonage de la commune, suivi de ses cartes.')) +
          ' Le fichier peut être lourd : son ouverture peut prendre une minute.</small></div>';
      }).join('') +
      (autres.length > 6 ? '<details class="zn-cartes-plus"><summary>' + titre + ' (' + autres.length + ')</summary>' + liste + '</details>'
        : autres.length ? '<div class="zn-cartes-titre">' + titre + '</div>' + liste : '') +
      docs.map(function (d) { return '<div class="zn-cartes-doc"><a href="' + esc(d.url) + '" target="_blank" rel="noopener"><i class="bi bi-file-earmark-pdf" aria-hidden="true"></i> ' + esc(d.titre) + '</a></div>'; }).join('') +
      '</div>';
  }
  function ligne(z) {
    return '<tr class="zn-' + esc(z.etat) + (z.niveau === 'bloquant' ? ' zn-bloquant' : '') + '"><th scope="row">' + esc(z.titre) + '</th>' +
      '<td class="zn-etat"><span class="zn-pastille">' + esc(etatTexte(z)) + '</span>' + (mesure(z) ? '<small>' + esc(mesure(z)) + '</small>' : '') + '</td>' +
      '<td class="zn-detail">' + (z.details || []).map(function (d) { return '<div>' + esc(d) + '</div>'; }).join('') +
        (z.regle ? '<div class="zn-regle">' + esc(z.regle) + '</div>' : '') +
        cartesHtml(z) +
        (z.lien ? '<div><a href="' + esc(z.lien) + '" target="_blank" rel="noopener">' + (z.cartes && z.cartes.length ? 'Page officielle des zonages' : 'Arrêtés et cartes') + ' — ' + esc(z.autorite || 'site officiel') + '</a></div>' : '') +
        '<div class="zn-source">Source : ' + esc(sourcesTexte(z) || '—') + ' · catalogue vérifié le ' + esc(dateFr(((z.sources || [])[0] || {}).date)) + '</div></td></tr>';
  }
  function afficher(r) {
    var b = boite(); if (!b) return;
    if (!r || !r.couvert) { b.innerHTML = ''; b.classList.add('d-none'); return; }
    b.classList.remove('d-none');
    if (r.erreur || !r.zonages) { b.innerHTML = '<div class="zn-tete"><h4><i class="bi bi-shield-check"></i>Zonages réglementaires du terrain</h4></div><p class="zn-note">' + esc(r.erreur || 'Le contrôle n\'a pas pu être fait.') + ' <button type="button" class="cpt-lien-texte" data-zn="relever">Réessayer</button></p>'; return; }
    b.innerHTML = '<div class="zn-tete"><h4><i class="bi bi-shield-check"></i>Zonages réglementaires du terrain</h4>' +
      '<span class="zn-niveau zn-niv-' + esc(r.niveau) + '">' + esc(NIVEAUX[r.niveau] || '') + '</span></div>' +
      '<p class="zn-note">' + esc(r.territoire_nom) + ' — relevé du ' + esc(dateFr(r.releve_le)) + ' · ' +
        esc(portee(r)) +
        ' · <button type="button" class="cpt-lien-texte" data-zn="relever">Relever de nouveau</button></p>' +
      '<div class="zn-tableau"><table><thead><tr><th scope="col">Zonage</th><th scope="col">Sur le terrain</th><th scope="col">Détail, règle et source</th></tr></thead><tbody>' + r.zonages.map(ligne).join('') + '</tbody></table></div>' +
      '<ul class="zn-reserves">' + (r.reserves || []).map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>';
  }
  function attente(texte) { var b = boite(); if (!b) return; b.classList.remove('d-none'); b.innerHTML = '<p class="zn-note"><span class="spinner-border spinner-border-sm me-1"></span>' + esc(texte) + '</p>'; }

  // geometrie : contour de la parcelle (GeoJSON) ou null → contrôle au point. force : refaire le relevé même s'il est gardé avec l'étude.
  function charger(lat, lon, geometrie, force) {
    var d = window.__fidiData || {}, loc = d.localisation || {}, insee = loc.citycode || '';
    etat.dernier = { lat: lat, lon: lon, geometrie: geometrie };
    var t = terrainComplet(geometrie, window.__extraParcFeatures || []); geometrie = t.geometrie;
    if (!couvert(insee)) { afficher(null); return Promise.resolve(null); }
    // Relevé déjà fait pour cette étude : il est réaffiché, sauf s'il avait été fait au point et que le contour est maintenant connu.
    if (!force && d.zonages && d.zonages.couvert && d.zonages.zonages && !(geometrie && (d.zonages.au_point || (d.zonages.parcelles || 1) !== t.parcelles))) { afficher(d.zonages); return Promise.resolve(d.zonages); }
    var tour = ++etat.tour, g = geometrie || (lat && lon ? { type: 'Point', coordinates: [Number(lon), Number(lat)] } : null);
    if (!g) { afficher({ couvert: true, erreur: 'Le terrain n\'est pas localisé : contrôle impossible.' }); return Promise.resolve(null); }
    attente('Zonages réglementaires : archéologie, 50 pas géométriques, forêt publique, zone agricole…');
    return fetch('/api/zonages', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ geometrie: g, insee: insee, commune: loc.city || '' }) })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { ok: r.ok, j: j || {} }; }); })
      .catch(function () { return { ok: false, j: { error: 'Connexion impossible.' } }; })
      .then(function (x) {
        if (tour !== etat.tour) return null;           // une demande plus récente est partie
        if (!x.ok) { afficher({ couvert: true, erreur: x.j.error || 'Le contrôle des zonages n\'a pas pu être fait.' }); return null; }
        if (!x.j.au_point) { x.j.parcelles = t.parcelles; x.j.sans_contour = t.sans_contour; }
        if (window.__fidiData === d) d.zonages = x.j;  // gardé avec l'étude
        afficher(x.j); return x.j;
      });
  }
  function relancer() { var p = etat.dernier || {}; charger(p.lat, p.lon, p.geometrie, true); }

  api.charger = charger; api.afficher = afficher;
})(window, typeof document === 'undefined' ? undefined : document);
