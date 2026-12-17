// « Faire une offre d'achat » : bouton de la carte « Estimation vénale du bien ».
// Part de la valeur retenue et de tout ce qui l'a établie (valeur de marché de départ, décote d'état ou bâti en ruine, valorisation des
// atouts et annexes, contraintes du terrain), y ajoute ce que l'acquéreur aura à supporter (travaux, frais) et une marge de négociation,
// puis prépare la lettre d'offre. Rien n'est envoyé : l'offre vit dans window.__fidiData.offre_achat (enregistrée avec l'étude).
// Les montants proposés sont des repères, modifiables : ni barème officiel, ni conseil juridique. Le modèle de lettre est à faire relire.
// Styles : offre-achat.css.
(function (window, document) {
  'use strict';
  var MARGE_DEFAUT = 5;        // % sous le prix maximal conseillé pour l'offre d'ouverture — hypothèse, modifiable
  var VALIDITE_DEFAUT = 10;    // jours de validité de l'offre
  var CONDITIONS = [
    { cle: 'pret', nom: 'Obtention du ou des prêts décrits ci-dessus', auto: true },
    { cle: 'urbanisme', nom: 'Obtention d\'un certificat d\'urbanisme ou d\'un permis de construire purgé de tout recours, conforme au projet de l\'acquéreur', terrain: true },
    { cle: 'preemption', nom: 'Absence d\'exercice d\'un droit de préemption', defaut: true },
    { cle: 'servitudes', nom: 'Absence de servitude ou de contrainte d\'urbanisme grave, non révélée à ce jour, de nature à déprécier le bien', defaut: true },
    { cle: 'hypotheque', nom: 'État hypothécaire ne révélant pas d\'inscription d\'un montant supérieur au prix', defaut: true },
    { cle: 'diagnostics', nom: 'Remise des diagnostics techniques obligatoires, sans anomalie grave non connue à ce jour' },
    { cle: 'bornage', nom: 'Bornage contradictoire du terrain confirmant la surface annoncée', terrain: true },
    { cle: 'sol', nom: 'Étude de sol ne révélant pas de surcoût anormal de fondations', terrain: true }
  ];
  var nombre = function (v) { var n = parseFloat(String(v == null ? '' : v).replace(/\s/g, '').replace(',', '.')); return isFinite(n) ? n : 0; };
  var h = function (v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var euro = function (n) { return Math.round(Number(n) || 0).toLocaleString('fr-FR').replace(/[\u202f\u00a0]/g, ' ') + ' €'; };
  var signe = function (n) { return (n < 0 ? '− ' : '+ ') + euro(Math.abs(n)); };
  var pct1 = function (n) { return (Math.round(n * 10) / 10).toLocaleString('fr-FR') + ' %'; };

  // Montant en toutes lettres (entier, jusqu'aux milliards) : « cent quarante-sept mille ».
  var UNITES = ['zéro', 'un', 'deux', 'trois', 'quatre', 'cinq', 'six', 'sept', 'huit', 'neuf', 'dix', 'onze', 'douze', 'treize', 'quatorze', 'quinze', 'seize'];
  var DIZAINES = ['', 'dix', 'vingt', 'trente', 'quarante', 'cinquante', 'soixante', 'soixante', 'quatre-vingt', 'quatre-vingt'];
  function sous100(n) {
    if (n < 17) return UNITES[n];
    if (n < 20) return 'dix-' + UNITES[n - 10];
    var d = Math.floor(n / 10), u = n % 10;
    if (d === 7 || d === 9) return DIZAINES[d] + (d === 7 && u === 1 ? ' et ' : '-') + sous100(10 + u);
    if (u === 0) return DIZAINES[d] + (d === 8 ? 's' : '');
    return DIZAINES[d] + (u === 1 && d !== 8 ? ' et un' : '-' + UNITES[u]);
  }
  function sous1000(n) {
    var c = Math.floor(n / 100), r = n % 100;
    if (!c) return sous100(r);
    return (c > 1 ? UNITES[c] + ' ' : '') + 'cent' + (c > 1 && !r ? 's' : '') + (r ? ' ' + sous100(r) : '');
  }
  function enLettres(n) {
    n = Math.round(Math.abs(Number(n) || 0));
    if (n > 999999999999) return '';
    if (!n) return 'zéro';
    var t = [], mds = Math.floor(n / 1e9), mns = Math.floor(n / 1e6) % 1000, mil = Math.floor(n / 1000) % 1000, r = n % 1000;
    if (mds) t.push(sous1000(mds) + ' milliard' + (mds > 1 ? 's' : ''));
    if (mns) t.push(sous1000(mns) + ' million' + (mns > 1 ? 's' : ''));
    // « mille » est invariable et fait tomber le s de « cents » et de « quatre-vingts ».
    if (mil) t.push(mil === 1 ? 'mille' : sous1000(mil).replace(/(cent|vingt)s$/, '$1') + ' mille');
    if (r) t.push(sous1000(r));
    return t.join(' ');
  }
  // « euros », avec « d'euros » après un compte rond de millions ou de milliards.
  function eurosEnLettres(n) { var l = enLettres(n); return l ? l + (/(million|milliard)s?$/.test(l) ? ' d\'euros' : (Math.round(n) === 1 ? ' euro' : ' euros')) : ''; }

  // ─── Calcul (pur, testé) ────────────────────────────────────────────────────────────────────────────────────────────────
  // Ce qui a établi la valeur : valeur de départ, puis chaque ajustement dans l'ordre où l'étude l'applique.
  // est : __fidiData.estimation ; ctx : { base:{ min, med, max } (valeur avant tout ajustement), ruine:{ mode, surf, applied } }.
  function chaine(est, ctx) {
    est = est || {}; ctx = ctx || {};
    var v = est.valorisation || null, c = est.contraintes || null, base = ctx.base || null;
    var retenue = { min: nombre(est.valeur_min), med: nombre(est.valeur_med), max: nombre(est.valeur_max) };
    var etapes = [], courant;
    var etatPct = nombre(est.etat_decote_pct), ruine = nombre(est.ruine_delta);
    var depart = (base && nombre(base.med) > 0) ? nombre(base.med) : 0;
    if (!depart) {
      // Sans trace de la valeur d'origine : on la reconstitue en remontant les ajustements connus.
      depart = v && nombre(v.avant_med) > 0 ? nombre(v.avant_med) : (c && c.avant && nombre(c.avant.med) > 0 ? nombre(c.avant.med) : retenue.med);
      if (etatPct > 0 && etatPct < 100) depart = depart / (1 - etatPct / 100); else if (ruine) depart = depart - ruine;
      depart = Math.round(depart);
    }
    courant = depart;
    if (etatPct > 0) { var e = -Math.round(courant * etatPct / 100); etapes.push({ cle: 'etat', nom: 'État et vétusté du bien', detail: 'décote de ' + pct1(etatPct), eur: e }); courant += e; }
    else if (ruine) {
      var modes = { demo: 'bâtiment à démolir', recup: 'gros œuvre récupérable', vetuste: 'bâti vétuste résiduel' }, m = ctx.ruine && modes[ctx.ruine.mode];
      etapes.push({ cle: 'ruine', nom: 'Bâti existant', detail: m || (ruine < 0 ? 'moins-value' : 'plus-value'), eur: ruine }); courant += ruine;
    }
    if (v && nombre(v.med) > 0) {
      var avantV = nombre(v.avant_med) || courant, gain = nombre(v.med) - avantV, lignes = (v.lignes || []).filter(function (l) { return l.type === 'atout' ? nombre(l.pct) : nombre(l.valeur); });
      if (gain) etapes.push({ cle: 'valorisation', nom: 'Atouts et annexes du bien', eur: gain,
        detail: lignes.map(function (l) { return l.type === 'atout' ? l.nom + ' (' + (nombre(l.pct) > 0 ? '+' : '−') + pct1(Math.abs(nombre(l.pct))) + ')' : l.nom + ' (' + euro(l.valeur) + ')'; }).join(', ') });
      courant = avantV + gain;
    }
    if (c && c.avant && nombre(c.avant.med) > 0) {
      var perte = nombre(c.med) - nombre(c.avant.med), det = [];
      if (nombre(c.retire_m2) > 0) det.push(Math.round(nombre(c.retire_m2)).toLocaleString('fr-FR').replace(/[\u202f\u00a0]/g, ' ') + ' m² en secteur contraint');
      (c.autres || []).forEach(function (a) { if (a && a.nom && nombre(a.pct)) det.push(a.nom + ' (−' + pct1(nombre(a.pct)) + ')'); });
      if (perte) etapes.push({ cle: 'contraintes', nom: 'Contraintes du terrain', detail: (det.join(', ') || 'décote') + ' — ' + pct1(nombre(c.perte_pct)), eur: perte });
      courant = nombre(c.avant.med) + perte;
    }
    return { depart: depart, etapes: etapes, retenue: retenue, ecart: Math.round(retenue.med - courant),
      prix_m2: nombre(est.prix_m2), surface: nombre(est.surface), nb: nombre(est.nb) };
  }

  // Prix de l'offre. retenue : { min, med, max } ; r : { travaux, autres:[{ nom, eur }], margePct, prixDemande, prixSaisi, arrondi }.
  // plafond = valeur retenue − ce que l'acquéreur aura à payer en plus ; ouverture = plafond − marge de négociation.
  function calculer(retenue, r) {
    retenue = retenue || {}; r = r || {};
    var med = nombre(retenue.med), travaux = Math.max(0, nombre(r.travaux));
    var autres = (r.autres || []).map(function (a) { return { nom: String((a && a.nom) || '').trim(), eur: Math.max(0, nombre(a && a.eur)) }; }).filter(function (a) { return a.eur > 0; });
    var charges = travaux + autres.reduce(function (t, a) { return t + a.eur; }, 0);
    var marge = r.margePct === '' || r.margePct == null ? MARGE_DEFAUT : Math.max(0, Math.min(40, nombre(r.margePct)));
    var pas = nombre(r.arrondi) > 0 ? nombre(r.arrondi) : (med >= 100000 ? 1000 : 500);
    var arr = function (x) { return Math.max(0, Math.floor((x + 0.0001) / pas) * pas); };   // vers le bas : jamais au-dessus de la valeur
    var plafond = arr(med - charges), ouverture = arr((med - charges) * (1 - marge / 100));
    var saisi = nombre(r.prixSaisi), offre = saisi > 0 ? Math.round(saisi) : ouverture, demande = nombre(r.prixDemande);
    var alertes = [];
    if (!(med > 0)) alertes.push('Aucune valeur vénale retenue : lancez l\'analyse ou renseignez l\'estimation avant de chiffrer l\'offre.');
    if (med > 0 && charges >= med) alertes.push('Les travaux et frais dépassent la valeur retenue : l\'offre calculée est nulle.');
    if (offre > plafond && plafond > 0) alertes.push('L\'offre dépasse le prix maximal conseillé (' + euro(plafond) + ') : elle se situe au-dessus de la valeur retenue, déduction faite de vos charges.');
    if (demande > 0 && offre > demande) alertes.push('L\'offre dépasse le prix demandé par le vendeur (' + euro(demande) + ').');
    if (demande > 0 && offre > 0 && offre < demande * 0.8) alertes.push('L\'offre est inférieure de plus de 20 % au prix demandé : elle gagne à être accompagnée de la justification du prix.');
    return { valeur: med, travaux: travaux, autres: autres, charges: charges, net: Math.max(0, Math.round(med - charges)), margePct: marge, plafond: plafond, ouverture: ouverture,
      objectif: arr((plafond + ouverture) / 2), offre: offre, saisi: saisi > 0, demande: demande,
      ecartDemandePct: demande > 0 && offre > 0 ? Math.round((offre / demande - 1) * 1000) / 10 : null,
      ecartValeurPct: med > 0 && offre > 0 ? Math.round((offre / med - 1) * 1000) / 10 : null, alertes: alertes };
  }

  function dateFr(d) { try { return d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }); } catch (e) { return ''; } }
  function conditionsRetenues(o, terrain) {
    var c = o.conditions || {}, pret = nombre(o.pret) > 0;
    return CONDITIONS.filter(function (x) { return x.auto ? pret : (c[x.cle] == null ? !!x.defaut : !!c[x.cle]) && (!x.terrain || terrain); });
  }

  // Lettre d'offre (document imprimé : styles en ligne, teintes de référence du rapport).
  // o : l'offre enregistrée ; b : { adresse, nature, surface, parcelles, terrain } ; ch : chaine() ; r : calculer() ; id : { societe, date:Date }.
  function htmlOffre(o, b, ch, r, id) {
    o = o || {}; b = b || {}; id = id || {}; r = r || calculer({}, {});
    var jour = id.date || new Date(), validite = Math.max(1, Math.round(nombre(o.validite) || VALIDITE_DEFAUT));
    var fin = new Date(jour.getTime() + validite * 86400000);
    var pret = nombre(o.pret), apport = nombre(o.apport), conds = conditionsRetenues(o, !!b.terrain);
    var libres = String(o.conditionsLibres || '').split(/\n+/).map(function (x) { return x.trim(); }).filter(Boolean);
    var vide = '<span style="color:#9aa3ad;">……………………………………</span>';
    var ligne = function (a, v) { return '<tr><th style="text-align:left;font-weight:600;color:#5b6573;padding:2px 10px 2px 0;vertical-align:top;white-space:nowrap;">' + a + '</th><td style="padding:2px 0;">' + v + '</td></tr>'; };
    var titre = function (t) { return '<h2 style="font-size:12pt;color:#1a3a6e;border-bottom:1.5px solid #2652a0;padding-bottom:2px;margin:14px 0 6px;">' + t + '</h2>'; };
    var html = '<div class="offre-doc" style="font-family:Arial,Helvetica,sans-serif;font-size:10.5pt;color:#1f2a3a;line-height:1.45;">' +
      '<h1 style="font-size:17pt;color:#1a3a6e;text-align:center;margin:0 0 2px;">Offre d\'achat</h1>' +
      '<p style="text-align:center;color:#5b6573;margin:0 0 12px;font-size:9.5pt;">' + h([b.nature, b.adresse, b.parcelles && String(b.adresse || '').indexOf('Parcelle') !== 0 ? 'parcelle' + (b.parcelles.split(',').length > 1 ? 's ' : ' ') + b.parcelles : ''].filter(Boolean).join(' — ')) + '</p>' +
      titre('Les parties') + '<table style="border-collapse:collapse;">' +
        ligne('Acquéreur', (h(o.acquereur) || vide) + (o.acquereurAdresse ? '<br>' + h(o.acquereurAdresse) : '')) +
        ligne('Destinataire', (h(o.vendeur) || vide) + (o.vendeurQualite ? ' — ' + h(o.vendeurQualite) : '')) + '</table>' +
      titre('Le bien') + '<table style="border-collapse:collapse;">' +
        ligne('Adresse', h(b.adresse) || vide) + (b.nature ? ligne('Nature', h(b.nature)) : '') +
        (b.parcelles ? ligne('Références cadastrales', h(b.parcelles)) : '') + (b.surface ? ligne('Surface', h(b.surface)) : '') + '</table>' +
      titre('Le prix offert') +
      '<p style="margin:0 0 4px;">L\'acquéreur offre d\'acquérir le bien désigné ci-dessus, libre de toute occupation sauf mention contraire, au prix net vendeur de :</p>' +
      '<p style="font-size:15pt;font-weight:700;color:#1a3a6e;text-align:center;margin:6px 0;">' + euro(r.offre) + '</p>' +
      '<p style="margin:0 0 4px;">soit en toutes lettres : ' + (eurosEnLettres(r.offre) ? '<b>' + h(eurosEnLettres(r.offre)) + '</b>' : vide + vide + ' euros') + '. Les frais d\'acte et droits de mutation sont à la charge de l\'acquéreur' + (o.honoraires ? ' ; honoraires de négociation : ' + h(o.honoraires) : '') + '.</p>' +
      titre('Le financement') +
      (pret > 0
        ? '<p style="margin:0;">Apport personnel : <b>' + euro(apport || Math.max(0, r.offre - pret)) + '</b>. Prêt(s) sollicité(s) : <b>' + euro(pret) + '</b>' +
          (nombre(o.pretDuree) ? ' sur ' + Math.round(nombre(o.pretDuree)) + ' ans' : '') + (nombre(o.pretTaux) ? ', au taux maximal de ' + pct1(nombre(o.pretTaux)) + ' hors assurance' : '') + '.</p>'
        : '<p style="margin:0;">L\'acquéreur déclare financer l\'acquisition <b>sans recourir à un prêt</b>. La mention manuscrite prévue par le code de la consommation sera portée, le cas échéant, à l\'avant-contrat.</p>') +
      titre('Les conditions') +
      ((conds.length || libres.length)
        ? '<p style="margin:0 0 3px;">La présente offre est faite sous les conditions suspensives suivantes, à reprendre dans l\'avant-contrat :</p><ul style="margin:0 0 0 16px;padding:0;">' +
          conds.map(function (x) { return '<li>' + h(x.nom) + '</li>'; }).join('') + libres.map(function (x) { return '<li>' + h(x) + '</li>'; }).join('') + '</ul>'
        : '<p style="margin:0;">La présente offre est faite sans condition suspensive particulière.</p>') +
      titre('Durée et suite de l\'offre') +
      '<p style="margin:0 0 4px;">Cette offre est valable <b>' + validite + ' jour' + (validite > 1 ? 's' : '') + '</b>, soit jusqu\'au <b>' + dateFr(fin) + '</b> inclus. Passé ce délai sans acceptation écrite, elle sera caduque.' +
        ' En cas d\'acceptation, les parties signeront un avant-contrat (promesse ou compromis de vente)' + (nombre(o.delaiCompromis) ? ' dans les ' + Math.round(nombre(o.delaiCompromis)) + ' jours' : '') +
        (o.notaire ? ', chez ' + h(o.notaire) : '') + '.</p>' +
      '<p style="margin:0;font-size:9pt;color:#5b6573;">Aucune somme n\'est versée ni exigée à l\'appui de la présente offre (article 1589-1 du code civil).</p>';
    if (o.joindre !== false && ch && ch.retenue && ch.retenue.med > 0) {
      var lg = function (a, d, v, gras) { return '<tr' + (gras ? ' style="font-weight:700;background:#eaf0f8;"' : '') + '><td style="padding:3px 6px;border-bottom:1px solid #e3e7ee;">' + a + (d ? '<div style="font-size:8.5pt;color:#6a7385;font-weight:400;">' + d + '</div>' : '') + '</td><td style="padding:3px 6px;border-bottom:1px solid #e3e7ee;text-align:right;white-space:nowrap;">' + v + '</td></tr>'; };
      html += titre('Justification du prix') +
        '<p style="margin:0 0 4px;">Le prix offert repose sur les éléments suivants, tirés de l\'étude de marché du bien :</p>' +
        '<table style="border-collapse:collapse;width:100%;">' +
        lg('Valeur de marché de départ', ch.prix_m2 && ch.surface ? 'prix médian des ventes du secteur : ' + euro(ch.prix_m2) + ' / m² × ' + ch.surface.toLocaleString('fr-FR') + ' m²' : 'prix médian des ventes du secteur', euro(ch.depart)) +
        ch.etapes.map(function (e) { return lg(h(e.nom), h(e.detail), signe(e.eur)); }).join('') +
        (ch.ecart ? lg('Autres ajustements de l\'étude', '', signe(ch.ecart)) : '') +
        lg('Valeur vénale retenue', 'fourchette : ' + euro(ch.retenue.min) + ' à ' + euro(ch.retenue.max), euro(ch.retenue.med), true) +
        (r.travaux ? lg('Travaux à prévoir par l\'acquéreur', h(o.travauxDetail || ''), signe(-r.travaux)) : '') +
        r.autres.map(function (a) { return lg(h(a.nom || 'Autre charge'), '', signe(-a.eur)); }).join('') +
        (r.offre !== r.net ? lg(r.saisi ? 'Ajustement retenu par l\'acquéreur' : (r.margePct > 0 ? 'Marge de négociation (' + pct1(r.margePct) + ') et arrondi' : 'Arrondi'), '', signe(r.offre - r.net)) : '') +
        lg('Prix offert', '', euro(r.offre), true) + '</table>' +
        '<p style="margin:4px 0 0;font-size:8.5pt;color:#6a7385;">Valeurs indicatives tirées des ventes enregistrées et des caractéristiques relevées ; elles ne constituent pas une expertise.</p>';
    }
    if (o.note) html += titre('Observations') + '<p style="margin:0;white-space:pre-wrap;">' + h(o.note) + '</p>';
    html += '<table style="width:100%;margin-top:22px;border-collapse:collapse;page-break-inside:avoid;"><tr>' +
      '<td style="width:50%;vertical-align:top;padding-right:10px;">Fait à ' + vide + '<br>le ' + dateFr(jour) + '<br><br><b>L\'acquéreur</b><br><span style="font-size:8.5pt;color:#6a7385;">Signature précédée de la mention « Bon pour offre d\'achat au prix de ' + euro(r.offre) + ' »</span><div style="height:70px;"></div></td>' +
      '<td style="width:50%;vertical-align:top;padding-left:10px;">Reçu le ' + vide + '<br><br><br><b>Le vendeur</b><br><span style="font-size:8.5pt;color:#6a7385;">Signature précédée de la mention « Bon pour acceptation de l\'offre »</span><div style="height:70px;"></div></td></tr></table>' +
      '<p style="margin:10px 0 0;font-size:8pt;color:#6a7385;border-top:1px solid #e3e7ee;padding-top:5px;">Modèle d\'offre à adapter à la situation des parties' + (id.societe ? ', préparé avec ' + h(id.societe) : '') + '. Il ne remplace pas le conseil d\'un notaire ; l\'avant-contrat fixera seul les engagements définitifs.</p></div>';
    return html;
  }

  var api = { enLettres: enLettres, eurosEnLettres: eurosEnLettres, MARGE_DEFAUT: MARGE_DEFAUT, VALIDITE_DEFAUT: VALIDITE_DEFAUT, CONDITIONS: CONDITIONS, chaine: chaine, calculer: calculer, htmlOffre: htmlOffre, conditionsRetenues: conditionsRetenues };
  window.FidiOffre = api;
  if (!document) return;

  // ─── Écran ──────────────────────────────────────────────────────────────────────────────────────────────────────────────
  var $ = function (id) { return document.getElementById(id); };
  function donnees() { var d = window.__fidiData = window.__fidiData || {}; d.estimation = d.estimation || {}; return d; }
  function lireBorne(id) { var e = $(id); return e ? (Number((e.textContent || '').replace(/[^\d]/g, '')) || 0) : 0; }
  // L'estimation telle qu'elle est à l'écran (la carte fait foi : les ajustements y sont appliqués).
  function estimation() {
    var e = Object.assign({}, donnees().estimation), med = lireBorne('est-med');
    if (med > 0) { e.valeur_med = med; e.valeur_min = lireBorne('est-min') || e.valeur_min; e.valeur_max = lireBorne('est-max') || e.valeur_max; }
    if (!window.__etatDecotePct) e.etat_decote_pct = 0;
    e.ruine_delta = window.__ruineAppliedDelta || 0;
    return e;
  }
  function contexte() { return { base: window.__estBase || null, ruine: window.__ruineLast || null }; }
  function estTerrain() { var t = String(donnees().type_bien || (window.__fidiInputs || {}).type || '').toLowerCase(); return /terrain/.test(t); }
  function bien() {
    var d = donnees(), loc = d.localisation || {}, gpu = window.__fidiGpu || {}, p = gpu.parcelle || {}, refs = [];
    if (p.section || p.numero) refs.push(((p.section || '') + ' ' + (p.numero || '')).trim());
    (window.__extraParcFeatures || []).forEach(function (f) { var q = (f && f.properties) || {}; var r = ((q.section || '') + ' ' + (q.numero || '')).trim(); if (r && refs.indexOf(r) < 0) refs.push(r); });
    var terrain = estTerrain(), s = 0;
    try { s = terrain && typeof window.terrainTotalSurface === 'function' ? nombre(window.terrainTotalSurface()) : nombre(d.surface || d.estimation.surface); } catch (e) { s = nombre(d.estimation.surface); }
    var sel = $('selectType'), nature = '';
    try { nature = sel && sel.selectedOptions[0] ? sel.selectedOptions[0].textContent.trim() : ''; } catch (e2) {}
    var adresse = loc.label || [loc.city, loc.postcode].filter(Boolean).join(' ');
    // Étude lancée par référence cadastrale : le libellé ne cite que la première parcelle ; l'offre les cite toutes.
    if (/^Parcelle /i.test(adresse) && refs.length > 1) adresse = 'Parcelles ' + refs.join(', ') + (loc.city ? ' — ' + loc.city + (loc.postcode ? ' (' + loc.postcode + ')' : '') : '');
    return { adresse: adresse, nature: nature || (terrain ? 'Terrain' : ''), terrain: terrain,
      parcelles: refs.length ? refs.join(', ') + (loc.city ? ' — ' + loc.city : '') : '', surface: s > 0 ? Math.round(s).toLocaleString('fr-FR') + ' m²' + (terrain ? ' de terrain' : '') : '' };
  }
  function offre() {
    var d = donnees();
    if (!d.offre_achat) {
      var c = {}; try { c = (window.fidiEtudeContact && window.fidiEtudeContact()) || {}; } catch (e) {}
      d.offre_achat = { acquereur: c.nature === 'test' ? '' : (c.nom || ''), margePct: MARGE_DEFAUT, validite: VALIDITE_DEFAUT, delaiCompromis: 30, autres: [], conditions: {}, joindre: true };
    }
    if (!d.offre_achat.autres) d.offre_achat.autres = []; if (!d.offre_achat.conditions) d.offre_achat.conditions = {};
    return d.offre_achat;
  }
  function societe() { try { return (window.Marque && window.Marque.nomDoc && window.Marque.nomDoc()) || ''; } catch (e) { return ''; } }

  function champ(cle, lib, val, attrs) { return '<label class="of-champ"><span>' + lib + '</span><input class="form-control" data-of="' + cle + '" value="' + h(val == null ? '' : val) + '" ' + (attrs || 'type="text"') + '></label>'; }
  var N = 'type="number" inputmode="decimal" min="0" step="any"';
  function ligneAutre(a, i) {
    return '<div class="of-autre" data-i="' + i + '"><input class="form-control" data-of-autre="nom" placeholder="Ex. : mise aux normes de l\'assainissement" value="' + h(a.nom || '') + '" aria-label="Nature de la charge">' +
      '<input class="form-control" data-of-autre="eur" ' + N + ' placeholder="€" value="' + h(a.eur || '') + '" aria-label="Montant en euros">' +
      '<button type="button" class="btn btn-sm btn-outline-secondary" data-of-act="retirer-autre" aria-label="Retirer cette ligne"><i class="bi bi-x-lg"></i></button></div>';
  }
  function htmlChaine(ch) {
    if (!(ch.retenue.med > 0)) return '<p class="of-vide">Aucune valeur vénale n\'est encore affichée pour ce bien. Lancez l\'analyse, ou renseignez la surface, puis revenez ici.</p>';
    var l = function (a, d, v, cls) { return '<li class="of-etape ' + (cls || '') + '"><div><b>' + a + '</b>' + (d ? '<small>' + d + '</small>' : '') + '</div><span>' + v + '</span></li>'; };
    return '<ul class="of-chaine">' +
      l('Valeur de marché de départ', ch.prix_m2 && ch.surface ? euro(ch.prix_m2) + ' / m² × ' + ch.surface.toLocaleString('fr-FR') + ' m²' + (ch.nb ? ' — ' + ch.nb + ' ventes' : '') : 'prix médian des ventes du secteur', euro(ch.depart)) +
      ch.etapes.map(function (e) { return l(h(e.nom), h(e.detail), signe(e.eur), e.eur < 0 ? 'of-moins' : 'of-plus'); }).join('') +
      (ch.ecart ? l('Autres ajustements de l\'étude', 'surface ou prix modifiés à la main', signe(ch.ecart), ch.ecart < 0 ? 'of-moins' : 'of-plus') : '') +
      l('Valeur vénale retenue', 'fourchette : ' + euro(ch.retenue.min) + ' à ' + euro(ch.retenue.max), euro(ch.retenue.med), 'of-total') + '</ul>' +
      (ch.etapes.length ? '' : '<p class="of-aide">Aucune plus-value ni moins-value n\'est appliquée à ce jour. Les boutons « État &amp; vétusté », « Valoriser le bien » et le bloc des contraintes de l\'estimation alimentent cette liste.</p>');
  }
  function corps() {
    var o = offre(), b = bien(), terrain = b.terrain, c = o.conditions;
    return '<div class="of-grille"><section class="of-bloc"><h6><i class="bi bi-diagram-3 me-1"></i>Comment la valeur a été établie</h6><div id="ofChaine"></div></section>' +
      '<section class="of-bloc"><h6><i class="bi bi-calculator me-1"></i>Chiffrer l\'offre</h6>' +
        '<div class="of-deux">' + champ('prixDemande', 'Prix demandé par le vendeur (€)', o.prixDemande, N) + champ('margePct', 'Marge de négociation (%)', o.margePct, N + ' max="40"') + '</div>' +
        '<div class="of-deux">' + champ('travaux', 'Travaux à prévoir (€)', o.travaux, N) + champ('travauxDetail', 'Nature des travaux', o.travauxDetail) + '</div>' +
        '<div class="of-sous">Autres charges à votre compte, non comprises dans la valeur</div><div id="ofAutres">' + o.autres.map(ligneAutre).join('') + '</div>' +
        '<button type="button" class="btn btn-sm btn-outline-primary" data-of-act="ajouter-autre"><i class="bi bi-plus-lg me-1"></i>Ajouter une charge</button>' +
        '<div id="ofResultat" class="of-resultat" role="status"></div>' +
        champ('prixSaisi', 'Montant de l\'offre, si vous retenez un autre prix (€)', o.prixSaisi, N + ' placeholder="laisser vide = offre d\'ouverture"') +
        '<p class="of-aide">Repères de calcul modifiables : la marge de ' + MARGE_DEFAUT + ' % est une hypothèse de départ, pas un barème. Les travaux déjà comptés dans « État &amp; vétusté » ne sont pas à saisir une seconde fois.</p>' +
      '</section></div>' +
      '<section class="of-bloc"><h6><i class="bi bi-people me-1"></i>Les parties</h6><div class="of-deux">' + champ('acquereur', 'Acquéreur (nom, prénom ou société)', o.acquereur) + champ('acquereurAdresse', 'Adresse de l\'acquéreur', o.acquereurAdresse) + '</div>' +
        '<div class="of-deux">' + champ('vendeur', 'Destinataire de l\'offre (vendeur ou son mandataire)', o.vendeur) + champ('vendeurQualite', 'Qualité (propriétaire, agence, notaire…)', o.vendeurQualite) + '</div></section>' +
      '<section class="of-bloc"><h6><i class="bi bi-bank me-1"></i>Financement</h6><div class="of-quatre">' + champ('apport', 'Apport (€)', o.apport, N) + champ('pret', 'Prêt (€)', o.pret, N) + champ('pretDuree', 'Durée (ans)', o.pretDuree, N) + champ('pretTaux', 'Taux maximal (%)', o.pretTaux, N) + '</div>' +
        '<p class="of-aide" id="ofFinance" role="status">Saisissez l\'apport : le prêt est calculé d\'office (offre − apport), et inversement. Sans prêt, la lettre indique un achat sans recours à un prêt.</p></section>' +
      '<section class="of-bloc"><h6><i class="bi bi-shield-check me-1"></i>Conditions de l\'offre</h6><div class="of-conds">' +
        CONDITIONS.filter(function (x) { return !x.auto && (!x.terrain || terrain); }).map(function (x) {
          var coche = c[x.cle] == null ? !!x.defaut : !!c[x.cle];
          return '<label class="of-case"><input type="checkbox" data-of-cond="' + x.cle + '"' + (coche ? ' checked' : '') + '><span>' + h(x.nom) + '</span></label>'; }).join('') + '</div>' +
        '<label class="of-champ"><span>Autres conditions (une par ligne)</span><textarea class="form-control" rows="2" data-of="conditionsLibres">' + h(o.conditionsLibres || '') + '</textarea></label>' +
        '<div class="of-quatre">' + champ('validite', 'Validité de l\'offre (jours)', o.validite, N) + champ('delaiCompromis', 'Avant-contrat sous (jours)', o.delaiCompromis, N) + champ('notaire', 'Notaire de l\'acquéreur', o.notaire) + champ('honoraires', 'Honoraires de négociation', o.honoraires) + '</div>' +
        '<label class="of-champ"><span>Observations</span><textarea class="form-control" rows="2" data-of="note">' + h(o.note || '') + '</textarea></label>' +
        '<label class="of-case"><input type="checkbox" data-of-joindre' + (o.joindre !== false ? ' checked' : '') + '><span>Joindre à la lettre la justification du prix (valeur de départ, plus-values, moins-values, travaux)</span></label></section>';
  }
  function lire(el) {
    var o = offre();
    Array.prototype.forEach.call(el.querySelectorAll('[data-of]'), function (i) { o[i.getAttribute('data-of')] = i.value; });
    o.autres = Array.prototype.map.call(el.querySelectorAll('.of-autre'), function (l) { return { nom: l.querySelector('[data-of-autre="nom"]').value, eur: l.querySelector('[data-of-autre="eur"]').value }; });
    Array.prototype.forEach.call(el.querySelectorAll('[data-of-cond]'), function (i) { o.conditions[i.getAttribute('data-of-cond')] = i.checked; });
    var j = el.querySelector('[data-of-joindre]'); if (j) o.joindre = j.checked;
    return o;
  }
  function maj(el) {
    var o = lire(el), ch = chaine(estimation(), contexte()), r = calculer(ch.retenue, o);
    // Financement : le montant saisi en dernier (apport ou prêt) commande l'autre, qui suit le prix de l'offre.
    var cA = el.querySelector('[data-of="apport"]'), cP = el.querySelector('[data-of="pret"]'), fin = $('ofFinance');
    if (cA && cP && r.offre > 0) {
      if (o.financeSaisi === 'apport' && cA.value !== '') { cP.value = Math.max(0, r.offre - nombre(cA.value)); o.pret = cP.value; }
      else if (o.financeSaisi === 'pret' && cP.value !== '') { cA.value = Math.max(0, r.offre - nombre(cP.value)); o.apport = cA.value; }
      if (fin && (cA.value !== '' || cP.value !== '')) {
        var tot = nombre(cA.value) + nombre(cP.value);
        fin.textContent = 'Apport ' + euro(nombre(cA.value)) + ' + prêt ' + euro(nombre(cP.value)) + ' = ' + euro(tot) + (tot === r.offre ? ', soit le prix de l\'offre.' : ' pour une offre de ' + euro(r.offre) + ' : ' + (tot > r.offre ? 'le financement dépasse le prix.' : 'il manque ' + euro(r.offre - tot) + '.')) + (nombre(cP.value) > 0 ? '' : ' Achat sans recours à un prêt.');
      }
    }
    $('ofChaine').innerHTML = htmlChaine(ch);
    $('ofResultat').innerHTML = '<div class="of-trois"><div><span>Offre d\'ouverture</span><b>' + euro(r.ouverture) + '</b></div><div><span>Objectif</span><b>' + euro(r.objectif) + '</b></div><div><span>Prix maximal conseillé</span><b>' + euro(r.plafond) + '</b></div></div>' +
      (r.charges ? '<p class="of-aide">Valeur retenue ' + euro(r.valeur) + ' − charges à votre compte ' + euro(r.charges) + ' = ' + euro(r.plafond) + ' ; marge de ' + pct1(r.margePct) + ' pour l\'ouverture.</p>' : '') +
      r.alertes.map(function (a) { return '<p class="of-alerte"><i class="bi bi-exclamation-triangle me-1"></i>' + h(a) + '</p>'; }).join('');
    $('ofTotal').innerHTML = 'Offre : <b class="of-total-v">' + euro(r.offre) + '</b>' +
      (r.ecartValeurPct != null ? ' <small>' + (r.ecartValeurPct > 0 ? '+' : '−') + pct1(Math.abs(r.ecartValeurPct)) + ' par rapport à la valeur retenue' + (r.ecartDemandePct != null ? ' · ' + (r.ecartDemandePct > 0 ? '+' : '−') + pct1(Math.abs(r.ecartDemandePct)) + ' par rapport au prix demandé' : '') + '</small>' : '');
    return { o: o, ch: ch, r: r };
  }
  function garder(e) {
    var o = e.o; o.resultat = { offre: e.r.offre, ouverture: e.r.ouverture, plafond: e.r.plafond, valeur: e.r.valeur, date: new Date().toISOString().slice(0, 10) };
    try { if (window.FidiGuard && window.FidiGuard.setDirty) window.FidiGuard.setDirty(); } catch (x) {}
    majRappel();
  }
  function documentHtml(e) {
    var corpsDoc = htmlOffre(e.o, bien(), e.ch, e.r, { societe: societe(), date: new Date() });
    try { if (window.Marque && window.Marque.recolorer) corpsDoc = window.Marque.recolorer(corpsDoc, { secondaire: false }); } catch (x) {}
    return '<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Offre d\'achat</title>' +
      '<style>@page{size:A4;margin:16mm}body{margin:0;padding:16px;background:#fff}.of-barre{font-family:Arial,sans-serif;margin:0 0 14px;display:flex;gap:8px}.of-barre button{font-size:14px;padding:8px 14px;border-radius:8px;border:1px solid #1a3a6e;background:#1a3a6e;color:#fff;cursor:pointer}.of-barre button+button{background:#fff;color:#1a3a6e}@media print{.of-barre{display:none}body{padding:0}}</style></head><body>' +
      '<div class="of-barre"><button onclick="window.print()">Imprimer ou enregistrer en PDF</button><button onclick="window.close()">Fermer</button></div>' + corpsDoc + '</body></html>';
  }
  function imprimer(e) {
    var w = window.open('', '_blank');
    if (!w) { window.alert('La fenêtre de l\'offre a été bloquée par le navigateur. Autorisez les fenêtres pour ce site, puis recommencez.'); return; }
    w.document.open(); w.document.write(documentHtml(e)); w.document.close();
  }
  // Rappel sous la carte de l'estimation.
  function majRappel() {
    var t = $('offreResume'); if (!t) return;
    var r = (donnees().offre_achat || {}).resultat;
    t.textContent = r && r.offre ? 'Offre d\'achat préparée : ' + euro(r.offre) + (r.date ? ' (le ' + r.date.split('-').reverse().join('/') + ')' : '') : '';
    t.classList.toggle('d-none', !(r && r.offre));
  }
  function ouvrir() {
    var racine = $('offreRoot'); if (!racine) { racine = document.createElement('div'); racine.id = 'offreRoot'; document.body.appendChild(racine); }
    racine.innerHTML = '<div class="modal fade" id="offreModal" tabindex="-1" aria-labelledby="offreTitre"><div class="modal-dialog modal-xl modal-dialog-scrollable modal-fullscreen-md-down"><div class="modal-content">' +
      '<div class="modal-header"><h5 class="modal-title" id="offreTitre"><i class="bi bi-envelope-paper me-1"></i>Faire une offre d\'achat</h5><button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Fermer"></button></div>' +
      '<div class="modal-body of-corps">' + corps() + '</div>' +
      '<div class="modal-footer of-pied"><div class="of-total" id="ofTotal" role="status"></div><div class="of-boutons">' +
        '<button type="button" class="btn btn-outline-secondary" data-of-act="enregistrer">Enregistrer</button>' +
        '<button type="button" class="btn btn-primary" data-of-act="imprimer"><i class="bi bi-printer me-1"></i>Préparer la lettre d\'offre</button></div></div>' +
      '</div></div></div>';
    var el = $('offreModal');
    el.addEventListener('input', function (ev) {
      var k = ev.target.getAttribute && ev.target.getAttribute('data-of');
      if (k === 'apport' || k === 'pret') offre().financeSaisi = ev.target.value === '' ? '' : k;
      maj(el);
    });
    el.addEventListener('change', function () { maj(el); });
    el.addEventListener('click', function (ev) {
      var b = ev.target.closest ? ev.target.closest('[data-of-act]') : null; if (!b) return;
      var a = b.getAttribute('data-of-act'), M = window.bootstrap && window.bootstrap.Modal.getInstance(el);
      if (a === 'ajouter-autre') { var o = lire(el); o.autres.push({ nom: '', eur: '' }); $('ofAutres').innerHTML = o.autres.map(ligneAutre).join(''); var n = el.querySelectorAll('[data-of-autre="nom"]'); n[n.length - 1].focus(); return; }
      if (a === 'retirer-autre') { b.closest('.of-autre').remove(); maj(el); return; }
      if (a === 'enregistrer') { garder(maj(el)); if (M) M.hide(); return; }
      if (a === 'imprimer') { var e = maj(el); garder(e); imprimer(e); }
    });
    el.addEventListener('hidden.bs.modal', function () { el.remove(); });
    if (typeof window.fidiStackModal === 'function') window.fidiStackModal(el);
    maj(el);
    if (window.bootstrap && window.bootstrap.Modal) new window.bootstrap.Modal(el).show();
  }
  api.ouvrir = ouvrir; api.majRappel = majRappel; api._document = documentHtml;
  api.reinitialiser = function () { majRappel(); };
})(window, typeof document === 'undefined' ? undefined : document);
