// Permis et autorisations d'urbanisme délivrés sur les parcelles de l'étude (base nationale Sitadel, /api/permis-parcelle).
// Appelé quand la parcelle est connue ; le relevé est gardé avec l'étude (__fidiData.permis_parcelle) et fournit le bloc du rapport A4.
// « Aucune autorisation relevée » n'est écrit que si les quatre fichiers de la base ont répondu ; les limites de la base sont affichées.
(function (window, document) {
  'use strict';
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function dateFr(iso) { if (!iso) return ''; var d = new Date(iso); return isNaN(d) ? '' : d.toLocaleDateString('fr-FR'); }
  function nombre(n) { return Number(n || 0).toLocaleString('fr-FR'); }
  function pluriel(n, un, plusieurs) { return n + ' ' + (n > 1 ? plusieurs : un); }

  var RESERVES = [
    'La base publiée ne contient ni les demandes refusées, abandonnées ou en cours d\'instruction, ni les autorisations antérieures à 2013, ni les extensions d\'habitation sans nouveau logement, ni les travaux qui ne créent pas de surface de plancher.',
    'La recherche porte sur la référence cadastrale déclarée dans la demande : un permis déposé sous un ancien numéro de parcelle (avant division ou remaniement du cadastre) n\'apparaît pas.',
    'Le dossier complet (plans, arrêté, conformité) se consulte au service urbanisme de la mairie, avec le numéro de l\'autorisation.'
  ];
  var HOMONYMES = 'Dans cette commune, le cadastre est découpé en quartiers (préfixes de section) que la base ne reprend pas : une même référence peut désigner plusieurs terrains. Vérifiez l\'adresse déclarée de chaque autorisation.';
  function reserves(r) { return (r && r.homonymes ? [HOMONYMES] : []).concat(RESERVES); }
  var TITRES = { trouve: '', aucun: 'Aucune autorisation relevée', incomplet: 'Relevé incomplet', indisponible: 'Base indisponible', sans_parcelle: 'Parcelle non identifiée', sans_commune: 'Commune non identifiée' };

  // Parcelles de l'étude : parcelle principale + parcelles ajoutées. Pur : reçoit les objets, ne lit pas la page.
  function parcelles(principale, ajoutees) {
    var out = [], vues = {};
    function ajouter(p) {
      if (!p) return; var s = String(p.section || '').trim(), n = String(p.numero || '').trim(); if (!s || !n) return;
      var k = (s + ' ' + n).toUpperCase(); if (vues[k]) return; vues[k] = 1; out.push({ section: s, numero: n });
    }
    ajouter(principale);
    (ajoutees || []).forEach(function (f) { ajouter(f && (f.properties || f)); });
    return out;
  }
  function pastille(r) {
    if (!r) return '';
    if (r.etat === 'trouve') return pluriel(r.autorisations.length, 'autorisation', 'autorisations') + (r.incomplet ? ' — relevé incomplet' : '');
    return TITRES[r.etat] || '';
  }
  function suite(a) {
    var t = [];
    if (a.date_autorisation) t.push('Autorisé le ' + dateFr(a.date_autorisation)); else if (a.annee_depot) t.push('Déposé en ' + a.annee_depot);
    if (a.date_chantier) t.push('Chantier ouvert le ' + dateFr(a.date_chantier));
    if (a.date_achevement) t.push('Achèvement déclaré le ' + dateFr(a.date_achevement));
    return t;
  }
  function projet(a) {
    var t = [];
    if (a.nature) t.push(a.nature + (a.destination ? ' — ' + a.destination : ''));
    else if (a.destination) t.push('Destination : ' + a.destination);
    var m = [];
    if (a.logements) m.push(pluriel(a.logements, 'logement créé', 'logements créés'));
    if (a.surface_m2) m.push(nombre(a.surface_m2) + ' m² de surface créée');
    if (a.terrain_m2) m.push('terrain déclaré ' + nombre(a.terrain_m2) + ' m²');
    if (m.length) t.push(m.join(' · '));
    if (a.adresse) t.push('Adresse déclarée : ' + a.adresse);
    if (a.demandeur) t.push('Demandeur : ' + a.demandeur);
    if (a.parcelles && a.parcelles.length) t.push('Parcelles déclarées : ' + a.parcelles.join(', '));
    return t;
  }
  function manquants(r) { return (r.fichiers || []).filter(function (f) { return !f.ok; }).map(function (f) { return f.titre + ' (' + f.raison + ')'; }); }
  function resume(r) {
    if (!r) return '';
    var ou = (r.parcelles || []).length > 1 ? 'les parcelles ' + r.parcelles.join(', ') : 'la parcelle ' + ((r.parcelles || [])[0] || '');
    if (r.etat === 'trouve') return pluriel(r.autorisations.length, 'autorisation relevée', 'autorisations relevées') + ' sur ' + ou + '.';
    if (r.etat === 'aucun') return 'Aucune autorisation publiée depuis ' + r.depuis + ' ne cite ' + ou + '. Cela ne prouve pas l\'absence de permis : voir les limites ci-dessous.';
    if (r.etat === 'incomplet') return 'Rien relevé sur ' + ou + ', mais une partie de la base n\'a pas répondu : le relevé est à refaire.';
    if (r.etat === 'indisponible') return 'La base nationale n\'a pas répondu : aucun relevé n\'a pu être fait.';
    if (r.etat === 'sans_parcelle') return 'La référence cadastrale du bien n\'est pas connue : la recherche par parcelle est impossible.';
    return 'La commune du bien n\'est pas identifiée : la recherche est impossible.';
  }

  // Texte repris par l'avis de valeur (rubrique « Localisation et risques ») : une phrase par autorisation, puis la portée du relevé.
  // Base indisponible ou parcelle inconnue : rien (le champ de l'avis reste vide plutôt que d'affirmer quoi que ce soit).
  function texteAvis(r) {
    if (!r || !r.etat) return '';
    var ou = (r.parcelles || []).length > 1 ? 'les parcelles ' + r.parcelles.join(', ') : 'la parcelle ' + ((r.parcelles || [])[0] || '');
    var portee = 'base nationale Sitadel, autorisations délivrées depuis ' + (r.depuis || 2013) + ', hors refus, demandes en cours et travaux sans surface créée';
    if (r.etat === 'trouve') {
      return r.autorisations.map(function (a) {
        var t = [a.etat_libelle.toLowerCase()];
        if (a.date_autorisation) t.push('autorisé le ' + dateFr(a.date_autorisation)); else if (a.annee_depot) t.push('déposé en ' + a.annee_depot);
        if (a.date_achevement) t.push('achèvement déclaré le ' + dateFr(a.date_achevement));
        if (a.nature) t.push(a.nature.toLowerCase());
        if (a.logements) t.push(pluriel(a.logements, 'logement créé', 'logements créés'));
        if (a.surface_m2) t.push(nombre(a.surface_m2) + ' m² créés');
        return a.type_libelle + ' n° ' + (a.numero || '—') + ' : ' + t.join(', ');
      }).join(' ; ') + ' (' + portee + (r.incomplet ? ' ; relevé incomplet' : '') + (r.homonymes ? ' ; référence à vérifier sur l\'adresse déclarée' : '') + ').';
    }
    if (r.etat === 'aucun') return 'Aucune autorisation publiée ne cite ' + ou + ' (' + portee + ') : cela ne prouve pas l\'absence de permis, à vérifier en mairie.';
    return '';
  }

  // ─── Rapport A4 (pur ; seul endroit du module qui porte des styles en ligne, aux teintes de référence du rapport) ───────────
  function htmlRapport(r) {
    if (!r || !r.etat || r.etat === 'sans_parcelle' || r.etat === 'sans_commune') return '';
    var cel = 'padding:1.6mm 2mm;border-bottom:.5pt solid #e2e7ef;vertical-align:top;';
    var lignes = (r.autorisations || []).map(function (a) {
      return '<tr><td style="' + cel + 'font-weight:700;width:42mm;">' + esc(a.type_libelle) + '<div style="font-weight:400;font-size:8.5pt;">n° ' + esc(a.numero || '—') + '</div></td>' +
        '<td style="' + cel + 'width:46mm;"><strong style="color:#1a3a6e;">' + esc(a.etat_libelle) + '</strong><div style="font-size:8.5pt;">' + suite(a).map(esc).join('<br>') + '</div></td>' +
        '<td style="' + cel + 'font-size:8.5pt;">' + projet(a).map(esc).join('<br>') + '</td></tr>';
    }).join('');
    var m = manquants(r);
    return '<div class="rpt-block rpt-sec"><h3>Permis et autorisations d\'urbanisme sur la parcelle</h3>' +
      '<p style="font-size:8.5pt;margin:0 0 2mm;">' + esc(resume(r)) + (r.releve_le ? ' Relevé du ' + esc(dateFr(r.releve_le)) + '.' : '') + '</p>' +
      (lignes ? '<table style="width:100%;border-collapse:collapse;font-size:9pt;">' + lignes + '</table>' : '') +
      (m.length ? '<p style="font-size:8.5pt;color:#b8860b;margin:2mm 0 0;">Non lu : ' + esc(m.join(' ; ')) + '.</p>' : '') +
      '<p style="font-size:7.5pt;color:#6a7385;margin:2mm 0 0;">Source : ' + esc(r.source || 'Sitadel') + ', autorisations délivrées depuis ' + esc(r.depuis) + '. ' + reserves(r).map(esc).join(' ') + '</p></div>';
  }

  var api = { htmlRapport: htmlRapport, texteAvis: texteAvis, parcelles: parcelles, resume: resume, pastille: pastille, suite: suite, projet: projet, reserves: reserves, RESERVES: RESERVES };
  window.FidiPermisParcelle = api;
  if (!document) return;

  // ─── Écran ───────────────────────────────────────────────────────────────────────────────────────────────────────────────
  var etat = { tour: 0, cle: '' };
  function boite() {
    var b = document.getElementById('permisParcelleInfo'); if (b) return b;
    var ancre = document.getElementById('zonagesInfo') || document.getElementById('daafOnfInfo') || document.getElementById('constructInfo'); if (!ancre || !ancre.parentNode) return null;
    b = document.createElement('div'); b.id = 'permisParcelleInfo'; b.className = 'pp-bloc'; b.setAttribute('data-flag', 'permis');
    ancre.parentNode.insertBefore(b, ancre.nextSibling);
    b.addEventListener('click', function (e) { if (e.target.closest('[data-pp="relever"]')) charger(true); });
    try { if (window.FidiFlags && FidiFlags.apply) FidiFlags.apply(); } catch (e) {}
    return b;
  }
  var TETE = '<h4><i class="bi bi-file-earmark-check" aria-hidden="true"></i>Permis et autorisations d\'urbanisme sur la parcelle</h4>';
  function ligne(a) {
    return '<tr><th scope="row">' + esc(a.type_libelle) + '<small>n° ' + esc(a.numero || '—') + '</small></th>' +
      '<td class="pp-suite"><span class="pp-pastille pp-etat-' + esc(a.etat) + '">' + esc(a.etat_libelle) + '</span>' + suite(a).map(function (t) { return '<div>' + esc(t) + '</div>'; }).join('') + '</td>' +
      '<td class="pp-projet">' + projet(a).map(function (t) { return '<div>' + esc(t) + '</div>'; }).join('') + '</td></tr>';
  }
  function afficher(r) {
    var b = boite(); if (!b) return;
    if (!r) { b.innerHTML = ''; b.classList.add('d-none'); return; }
    b.classList.remove('d-none');
    var relever = '<button type="button" class="cpt-lien-texte" data-pp="relever">Relever de nouveau</button>';
    if (r.erreur) { b.innerHTML = '<div class="pp-tete">' + TETE + '</div><p class="pp-note">' + esc(r.erreur) + ' ' + relever + '</p>'; return; }
    var m = manquants(r);
    b.innerHTML = '<div class="pp-tete">' + TETE + '<span class="pp-niveau pp-niv-' + esc(r.etat) + '">' + esc(pastille(r)) + '</span></div>' +
      '<p class="pp-note">' + esc(resume(r)) + '</p>' +
      (r.autorisations && r.autorisations.length ? '<div class="pp-tableau"><table><thead><tr><th scope="col">Autorisation</th><th scope="col">Décision et suite</th><th scope="col">Projet déclaré</th></tr></thead><tbody>' +
        r.autorisations.map(ligne).join('') + '</tbody></table></div>' : '') +
      (m.length ? '<p class="pp-alerte"><i class="bi bi-exclamation-triangle" aria-hidden="true"></i> Non lu : ' + esc(m.join(' ; ')) + '.</p>' : '') +
      '<p class="pp-source">Source : <a href="' + esc(r.page || '#') + '" target="_blank" rel="noopener">base nationale Sitadel</a> (ministère chargé du logement), autorisations délivrées depuis ' + esc(r.depuis || 2013) +
        (r.commune ? ' · ' + nombre(r.commune) + ' publiées pour la commune' : '') + (r.releve_le ? ' · relevé du ' + esc(dateFr(r.releve_le)) : '') + ' · ' + relever + '</p>' +
      '<ul class="pp-reserves">' + reserves(r).map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>';
  }
  function attente() { var b = boite(); if (!b) return; b.classList.remove('d-none'); b.innerHTML = '<p class="pp-note"><span class="spinner-border spinner-border-sm me-1"></span>Recherche des permis délivrés sur la parcelle (base nationale)…</p>'; }

  // force : refaire le relevé même s'il est gardé avec l'étude.
  function charger(force) {
    var d = window.__fidiData || {}, loc = d.localisation || {}, gpu = window.__fidiGpu || {}, p = gpu.parcelle || {};
    var liste = parcelles(p, window.__extraParcFeatures || []), insee = String(p.code_insee || ((p.code_dep || '') + (p.code_com || '')) || loc.citycode || '').slice(0, 5);
    if (!/^(\d{5}|2[AB]\d{3})$/i.test(insee)) insee = String(loc.citycode || '');
    var homonymes = [p].concat((window.__extraParcFeatures || []).map(function (f) { return (f && f.properties) || {}; })).some(function (x) { return x.com_abs && String(x.com_abs) !== '000'; });
    var cle = insee + '|' + liste.map(function (x) { return x.section + ' ' + x.numero; }).join(',');
    if (!liste.length) { afficher(null); return Promise.resolve(null); }
    if (!force && d.permis_parcelle && d.permis_parcelle.__cle === cle) { afficher(d.permis_parcelle); return Promise.resolve(d.permis_parcelle); }
    var tour = ++etat.tour;
    attente();
    return fetch('/api/permis-parcelle', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ insee: insee, parcelles: liste }) })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { ok: r.ok, j: j || {} }; }); })
      .catch(function () { return { ok: false, j: { error: 'Connexion impossible.' } }; })
      .then(function (x) {
        if (tour !== etat.tour) return null;           // une demande plus récente est partie
        if (!x.ok) { afficher({ erreur: x.j.error || 'La recherche des permis n\'a pas pu être faite.' }); return null; }
        x.j.__cle = cle; x.j.homonymes = homonymes;
        if (window.__fidiData === d) d.permis_parcelle = x.j;  // gardé avec l'étude
        afficher(x.j); return x.j;
      });
  }
  api.charger = charger; api.afficher = afficher;
})(window, typeof document === 'undefined' ? undefined : document);
