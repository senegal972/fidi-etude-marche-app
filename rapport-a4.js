// ═══════════════════════════════════════════════════════════════════════════
// FIDI · Moteur de rapport A4 — Étude de marché
// Gabarit documentaire paginé (couverture, synthèse, marché, transactions,
// contexte, localisation, mentions). Chaque bloc est insécable ; chaque
// section démarre sur une nouvelle page. Branché sur tous les boutons
// d'impression : le navigateur imprime CE document, pas la page écran.
// Règle d'impression d'un module : il doit être AFFICHÉ à l'écran (bouton ou
// condition) ET coché dans le dialogue d'impression. Voir MODULES.
// Sources de données : window.__fidiData / __fidiInputs / __fidiTrans /
// __fidiCtx / __fidiLoyers / __fidiGpu (posées par index.html).
// ═══════════════════════════════════════════════════════════════════════════
(function () {
  'use strict';

  // ── Identité société ───────────────────────────────────────────────────────
  // Charte de marque active (marque.js, module « Mise en page ») ; le signataire mémorisé
  // dans l'avis de valeur (localStorage fidi:avis:signataire) reste prioritaire s'il existe.
  function charte() {
    return (window.Marque && (window.Marque.document ? window.Marque.document() : window.Marque.get())) || { enseigne: '', baseline: '', logo: '', coordonnees: {} };
  }
  function societe() {
    const m = charte(), co = m.coordonnees || {};
    let nom = co.raisonSociale || m.enseigne || '', email = co.email || '';
    try {
      const s = JSON.parse(localStorage.getItem('fidi:avis:signataire') || 'null');
      if (s && s.societe) { nom = s.societe; email = s.email || email; }
    } catch (e) {}
    return { nom: nom, email: email };
  }
  const sep = (a, b) => [a, b].filter(Boolean).join(' · ');

  // ── Helpers ────────────────────────────────────────────────────────────────
  const esc = (s) => String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
  const num = (n) => (n == null || isNaN(n)) ? '—' : Math.round(Number(n)).toLocaleString('fr-FR');
  const eur = (n) => (n == null || isNaN(n)) ? '—' : Math.round(Number(n)).toLocaleString('fr-FR') + ' €';
  const dec2 = (n) => (n == null || isNaN(n)) ? '—' : Number(n).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const dateFr = () => { const d = new Date(); return String(d.getDate()).padStart(2, '0') + '/' + String(d.getMonth() + 1).padStart(2, '0') + '/' + d.getFullYear(); };

  // Export d'un graphique Chart.js en image (haute résolution)
  function chartImg(canvasId, alt) {
    try {
      const c = (window.Chart && Chart.getChart) ? Chart.getChart(canvasId) : null;
      if (!c) return '';
      const url = c.toBase64Image('image/png', 1);
      return '<img class="rpt-chart" src="' + url + '" alt="' + esc(alt || '') + '">';
    } catch (e) { return ''; }
  }

  // Carte statique IGN (plan + cadastre) via le proxy same-origin (imprime sans CORS).
  // Vue large pour la page de garde.
  function staticMapUrl(lat, lon) {
    const dLat = 0.005, dLon = 0.007;
    // WMS 1.3.0 + CRS:4326 → ordre lat,lon
    const bbox = [(lat - dLat), (lon - dLon), (lat + dLat), (lon + dLon)].map(v => v.toFixed(6)).join(',');
    const wms = 'https://data.geopf.fr/wms-r/wms?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap'
      + '&LAYERS=GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2,CADASTRALPARCELS.PARCELLAIRE_EXPRESS&STYLES=,&CRS=EPSG:4326'
      + '&BBOX=' + bbox + '&WIDTH=1100&HEIGHT=640&FORMAT=image/png';
    return '/api/img-proxy?url=' + encodeURIComponent(wms);
  }

  // BBOX [minLon,minLat,maxLon,maxLat] englobant la parcelle (+ marge) ou autour du point.
  function parcelleBBox(lat, lon, geometry) {
    if (geometry && geometry.coordinates) {
      let mnx = Infinity, mny = Infinity, mxx = -Infinity, mxy = -Infinity;
      const scan = (a) => { if (typeof a[0] === 'number') { mnx = Math.min(mnx, a[0]); mxx = Math.max(mxx, a[0]); mny = Math.min(mny, a[1]); mxy = Math.max(mxy, a[1]); } else a.forEach(scan); };
      scan(geometry.coordinates);
      if (isFinite(mnx)) { const px = (mxx - mnx) * 0.5 || 0.001, py = (mxy - mny) * 0.5 || 0.001; return [mnx - px, mny - py, mxx + px, mxy + py]; }
    }
    const dLat = 0.0035, dLon = dLat / Math.cos(lat * Math.PI / 180);
    return [lon - dLon, lat - dLat, lon + dLon, lat + dLat];
  }
  // Carte statique cadastrale AVEC contour parcelle détouré en rouge (SVG). Pour la
  // page localisation : la parcelle du bien apparaît nettement détourée à l'impression.
  // BBOX englobant TOUTES les géométries fournies (parcelle principale + supplémentaires).
  function allGeomsBBox(lat, lon, geoms) {
    let mnx = Infinity, mny = Infinity, mxx = -Infinity, mxy = -Infinity;
    const scan = (arr) => {
      if (typeof arr[0] === 'number') { mnx = Math.min(mnx, arr[0]); mxx = Math.max(mxx, arr[0]); mny = Math.min(mny, arr[1]); mxy = Math.max(mxy, arr[1]); }
      else arr.forEach(scan);
    };
    (geoms || []).forEach(g => { if (g && g.coordinates) scan(g.coordinates); });
    if (isFinite(mnx)) { const px = (mxx - mnx) * 0.5 || 0.001, py = (mxy - mny) * 0.5 || 0.001; return [mnx - px, mny - py, mxx + px, mxy + py]; }
    const dLat = 0.0035, dLon = dLat / Math.cos(lat * Math.PI / 180);
    return [lon - dLon, lat - dLat, lon + dLon, lat + dLat];
  }
  function staticMapHTML(lat, lon, geometry, maxH, extraGeoms) {
    const W = 1100, H = 640;
    const extras = (extraGeoms || []).filter(g => g && g.coordinates);
    const bb = allGeomsBBox(lat, lon, [geometry].concat(extras).filter(Boolean));
    const wms = 'https://data.geopf.fr/wms-r/wms?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap'
      + '&LAYERS=GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2,CADASTRALPARCELS.PARCELLAIRE_EXPRESS&STYLES=,&CRS=EPSG:4326'
      + '&BBOX=' + [bb[1], bb[0], bb[3], bb[2]].map(v => v.toFixed(6)).join(',')
      + '&WIDTH=' + W + '&HEIGHT=' + H + '&FORMAT=image/png';
    const url = '/api/img-proxy?url=' + encodeURIComponent(wms);
    const proj = (lo, la) => [(lo - bb[0]) / (bb[2] - bb[0]) * W, (bb[3] - la) / (bb[3] - bb[1]) * H];
    const drawGeom = (g, fill, stroke) => {
      if (!g || !g.coordinates) return '';
      const rings = g.type === 'MultiPolygon' ? g.coordinates.reduce((a, p) => a.concat(p), []) : g.coordinates;
      return rings.map(ring => {
        const pts = ring.map(c => { const p = proj(c[0], c[1]); return p[0].toFixed(1) + ',' + p[1].toFixed(1); }).join(' ');
        return '<polygon points="' + pts + '" fill="' + fill + '" stroke="' + stroke + '" stroke-width="4"/>';
      }).join('');
    };
    // Parcelle principale en rose, parcelles supplémentaires en violet.
    let polys = drawGeom(geometry, 'rgba(214,51,108,.18)', '#d6336c');
    extras.forEach(g => { polys += drawGeom(g, 'rgba(142,68,173,.16)', '#8e44ad'); });
    const style = 'width:100%;max-height:' + (maxH || '95mm') + ';object-fit:cover;border:1pt solid #d8dee8;border-radius:2mm;display:block;';
    return '<div style="position:relative;">'
      + '<img class="rpt-chart" style="' + style + '" src="' + url + '" alt="Plan cadastral — parcelle détourée">'
      + (polys ? '<svg viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none" style="position:absolute;inset:0;width:100%;height:100%;pointer-events:none;">' + polys + '</svg>' : '')
      + '</div>';
  }

  // ── Styles du document (portés par le gabarit lui-même) ───────────────────
  const RPT_CSS = `
#rapportRoot{ -webkit-print-color-adjust:exact; print-color-adjust:exact;
  font-family:'Segoe UI',Arial,sans-serif; color:#1a2233; font-size:9.5pt; line-height:1.45; }
#rapportRoot *{ box-sizing:border-box; }
#rapportRoot .rpt-page{ break-after:page; }
#rapportRoot .rpt-page:last-child{ break-after:auto; }
#rapportRoot .rpt-block{ break-inside:avoid; }
#rapportRoot h1,#rapportRoot h2,#rapportRoot h3{ margin:0; font-weight:800; color:#1a3a6e; }
#rapportRoot h2{ font-size:14pt; border-bottom:2.5pt solid #1a3a6e; padding-bottom:4pt; margin-bottom:10pt; break-after:avoid; }
#rapportRoot h3{ font-size:10.5pt; margin:8pt 0 4pt; break-after:avoid; }
#rapportRoot p{ margin:0 0 6pt; }
#rapportRoot table{ width:100%; border-collapse:collapse; font-size:8pt; }
#rapportRoot thead{ display:table-header-group; }
#rapportRoot tr{ break-inside:avoid; }
#rapportRoot th{ background:#1a3a6e; color:#fff; padding:4pt 5pt; text-align:left; font-weight:600; }
#rapportRoot th.txt-r, #rapportRoot td.txt-r{ text-align:right; }
#rapportRoot td{ padding:3.5pt 5pt; border-bottom:.5pt solid #d8dee8; }
#rapportRoot tbody tr:nth-child(even) td{ background:#f4f6fa; }
#rapportRoot .rpt-chart{ width:100%; max-height:75mm; object-fit:contain; }
#rapportRoot .rpt-band{ background:#1a3a6e; color:#fff; padding:6mm 8mm; border-radius:2mm; }
#rapportRoot .rpt-kpis{ display:flex; gap:3mm; flex-wrap:wrap; }
#rapportRoot .rpt-kpi{ flex:1 1 38mm; border:1pt solid #d8dee8; border-top:3pt solid #1a3a6e; border-radius:2mm; padding:3mm 4mm; }
#rapportRoot .rpt-kpi .v{ font-size:14pt; font-weight:800; color:#1a3a6e; }
#rapportRoot .rpt-kpi .l{ font-size:7pt; text-transform:uppercase; letter-spacing:.4pt; color:#6a7385; }
#rapportRoot .rpt-kpi .s{ font-size:7.5pt; color:#6a7385; }
#rapportRoot .rpt-cols{ display:flex; gap:5mm; }
#rapportRoot .rpt-cols > div{ flex:1; }
#rapportRoot .rpt-note{ font-size:7pt; color:#6a7385; margin-top:3pt; }
#rapportRoot .rpt-badge{ display:inline-block; padding:1pt 6pt; border-radius:8pt; font-size:7.5pt; font-weight:700; color:#fff; }
#rapportRoot .rpt-foot{ margin-top:6mm; padding-top:2mm; border-top:.75pt solid #d8dee8;
  display:flex; justify-content:space-between; font-size:7pt; color:#6a7385; }
#rapportRoot .rpt-sec{ margin-bottom:7mm; }
/* Couverture */
#rapportRoot .rpt-cover{ text-align:center; }
#rapportRoot .rpt-cover .brand{ background:#1a3a6e; color:#fff; padding:10mm 8mm; border-radius:3mm; margin-bottom:12mm; }
#rapportRoot .rpt-cover .brand .t1{ font-size:20pt; font-weight:900; letter-spacing:1pt; }
#rapportRoot .rpt-cover .brand .t2{ font-size:9pt; color:#c5d5ea; margin-top:2mm; }
#rapportRoot .rpt-cover .doc-title{ font-size:22pt; font-weight:900; color:#1a3a6e; margin:6mm 0 2mm; }
#rapportRoot .rpt-cover .doc-sub{ font-size:12pt; color:#3d4c66; margin-bottom:8mm; }
#rapportRoot .rpt-cover .meta{ display:inline-block; text-align:left; border:1pt solid #d8dee8; border-radius:2mm; padding:5mm 8mm; margin-top:8mm; font-size:9pt; }
#rapportRoot .rpt-cover .meta td{ border:none; background:none!important; padding:1.5pt 6pt; }
#rapportRoot .rpt-cover .meta td:first-child{ color:#6a7385; }
#rapportRoot .rpt-cover img.cover-map{ width:88%; max-height:78mm; object-fit:cover; border-radius:2mm; border:1pt solid #d8dee8; margin-top:8mm; }
/* Jauge score */
#rapportRoot .score-wrap{ display:flex; align-items:center; gap:6mm; }
#rapportRoot .axes td{ font-size:8pt; }
#rapportRoot .dpe-bar{ display:flex; height:7mm; border-radius:1.5mm; overflow:hidden; font-size:7pt; color:#fff; text-align:center; }
/* Blocs repris de l'écran : styles autonomes */
#rapportRoot .rpt-clone{ font-size:8.5pt; }
#rapportRoot .rpt-clone a{ color:#1a4b8e; text-decoration:none; }
#rapportRoot .rpt-clone .row{ display:flex; flex-wrap:wrap; gap:2mm; margin:0; }
#rapportRoot .rpt-clone [class*="col-"]{ flex:1 1 30%; width:auto!important; max-width:none; min-width:0; padding:0; }
#rapportRoot .rpt-clone .col-12:not([class*="col-md"]):not([class*="col-lg"]){ flex-basis:100%; }
#rapportRoot .rpt-clone .col-lg-7{ flex:1 1 56%; }
#rapportRoot .rpt-clone .col-lg-5{ flex:1 1 38%; }
#rapportRoot .rpt-clone svg{ break-inside:avoid; }
#rapportRoot .rpt-clone .d-flex{ display:flex; flex-wrap:wrap; gap:2mm; }
#rapportRoot .rpt-clone .d-none{ display:none; }
#rapportRoot .rpt-clone .table-responsive{ overflow:visible; max-height:none!important; }
#rapportRoot .rpt-clone .small{ font-size:8pt; }
#rapportRoot .rpt-clone .fw-bold,#rapportRoot .rpt-clone .fw-semibold{ font-weight:700; }
#rapportRoot .rpt-clone .text-muted{ color:#6a7385; }
#rapportRoot .rpt-clone .text-end{ text-align:right; }
#rapportRoot .rpt-clone .text-center{ text-align:center; }
#rapportRoot .rpt-clone .text-success{ color:#198754; }
#rapportRoot .rpt-clone .text-danger{ color:#c0392b; }
#rapportRoot .rpt-clone .text-primary{ color:#1a4b8e; }
#rapportRoot .rpt-clone .text-warning{ color:#b8860b; }
#rapportRoot .rpt-clone .text-info{ color:#0b7285; }
#rapportRoot .rpt-clone .border{ border:.75pt solid #d8dee8; }
#rapportRoot .rpt-clone .rounded{ border-radius:1.5mm; }
#rapportRoot .rpt-clone .p-2{ padding:2mm; }
#rapportRoot .rpt-clone .mt-1,#rapportRoot .rpt-clone .mt-2{ margin-top:1.5mm; }
#rapportRoot .rpt-clone .mb-1,#rapportRoot .rpt-clone .mb-2{ margin-bottom:1.5mm; }
#rapportRoot .rpt-clone .badge{ display:inline-block; padding:.5pt 4pt; border-radius:3pt; font-size:7pt; font-weight:600; color:#fff; background:#6a7385; }
#rapportRoot .rpt-clone .bg-warning{ background:#ffc107!important; color:#222; }
#rapportRoot .rpt-clone .bg-danger{ background:#c0392b!important; }
#rapportRoot .rpt-clone .bg-success{ background:#198754!important; }
#rapportRoot .rpt-clone .bg-info{ background:#0dcaf0!important; color:#222; }
#rapportRoot .rpt-clone .bg-primary{ background:#1a4b8e!important; }
#rapportRoot .rpt-clone .bg-secondary{ background:#6a7385!important; }
#rapportRoot .rpt-clone .bg-light{ background:#eef2f7!important; color:#222; }
#rapportRoot .rpt-clone svg{ max-height:72mm; }
#rapportRoot .rpt-foot{ break-before:avoid; page-break-before:avoid; }
`;

  // ── Sections ───────────────────────────────────────────────────────────────
  function footer(page, total, ref) {
    const soc = societe();
    return '<div class="rpt-foot"><span>' + esc(sep(soc.nom, soc.email)) + '</span>'
      + '<span>' + esc(ref || '') + '</span><span>Section ' + page + ' / ' + total + '</span></div>';
  }

  // ── Décotes surfaciques terrain (particulier + promoteur) ────────────────────
  // Reproduit la logique de l'écran. Formule puissance : prix/m²(S)=pRef×(sRef/S)^α.
  function terrainAlphaR(cp, typezone) {
    const z = String(typezone || '').toUpperCase();
    if (z.startsWith('AU')) return { a: 0.28, lbl: 'zone AU' };
    if (z.startsWith('U')) return /^(97200|97110|97300|97400)/.test(cp) ? { a: 0.15, lbl: 'zone U centre' } : { a: 0.22, lbl: 'zone U' };
    if (z.startsWith('A') || z.startsWith('N')) return { a: 0.35, lbl: 'zone A/N' };
    return { a: 0.25, lbl: 'zonage indéterminé' };
  }
  function promoteurKR(cp, typezone) {
    const z = String(typezone || '').toUpperCase();
    if (z.startsWith('AU')) return { k: 0.60, lbl: 'zone AU' };
    if (z.startsWith('U')) return /^(97200|97110|97300|97400)/.test(cp) ? { k: 0.70, lbl: 'zone U centre' } : { k: 0.65, lbl: 'zone U' };
    if (z.startsWith('A') || z.startsWith('N')) return { k: 0.55, lbl: 'zone A/N' };
    return { k: 0.62, lbl: 'zonage indéterminé' };
  }
  function decotesPage(d, ref) {
    const ests = d.estimations || {};
    const e = ests.terrain;
    if (!e || e.prix_m2 == null) return ''; // uniquement si estimation terrain
    const cp = (d.localisation || {}).postcode || '';
    const tz = ((window.__fidiGpu || {}).zone || {}).typezone || '';
    const alpha = terrainAlphaR(cp, tz), K = promoteurKR(cp, tz);
    const sRef = 1000, pRef = e.prix_m2;
    const calcPart = (S) => Math.max(2, pRef * Math.pow(sRef / S, alpha.a));
    const calcPro = (S) => Math.max(1, calcPart(S) * K.k);
    // Mêmes règles qu'à l'écran : terrain ≤ 2 500 m² → rien au-dessus de 2 500 m².
    let surf = 0;
    try { surf = (typeof window.terrainTotalSurface === 'function' && window.terrainTotalSurface()) || 0; } catch (err) {}
    if (!surf) surf = Number(((window.__fidiGpu || {}).parcelle || {}).contenance) || 0;
    const petit = surf > 0 && surf <= 2500;
    const sizes = petit ? [500, 1000, 2500] : [500, 1000, 2500, 5000, 10000, 30000, 50000];
    const rowsPart = sizes.map(S => {
      const p = calcPart(S), dc = Math.round((1 - p / pRef) * 100);
      const lbl = dc === 0 ? 'réf.' : (dc > 0 ? '-' + dc + ' %' : '+' + Math.abs(dc) + ' %');
      return '<tr><td class="txt-r">' + num(S) + ' m²</td><td class="txt-r">' + dec2(p) + ' €/m²</td><td class="txt-r">' + lbl + '</td><td class="txt-r"><strong>' + eur(p * S) + '</strong></td></tr>';
    }).join('');
    const rowsPro = sizes.filter(S => S >= 2500).map(S => {
      const pp = calcPart(S), pr = calcPro(S), dc = Math.round((1 - pr / pRef) * 100);
      return '<tr><td class="txt-r">' + num(S) + ' m²</td><td class="txt-r" style="color:#6a7385;">' + dec2(pp) + ' €/m²</td><td class="txt-r"><strong style="color:#1a3a6e;">' + dec2(pr) + ' €/m²</strong></td><td class="txt-r">-' + dc + ' %</td><td class="txt-r"><strong>' + eur(pr * S) + '</strong></td></tr>';
    }).join('');
    // Terrain agricole / naturel : l'écran n'affiche ni grille promoteur ni décote retenue.
    const nature = (typeof window.terrainNature === 'function') ? window.terrainNature() : '';
    if (nature === 'agricole' || nature === 'naturel') return cloneBloc('terrainDecoteBox');
    const avecPromoteur = estAffiche('promoteurBox');
    return '<div class="rpt-block rpt-sec"><h3>Marché particuliers — abattement de contenance</h3>'
      + '<p style="font-size:8pt;color:#6a7385;">Formule : prix/m² = ' + eur(pRef) + ' × (1 000 ÷ surface)<sup>' + alpha.a + '</sup> — coefficient α = ' + alpha.a + ' (' + alpha.lbl + '). Un grand terrain vaut moins au m² qu\'un petit (abattement de contenance, usage expertise foncière).</p>'
      + '<table><thead><tr><th class="txt-r">Surface</th><th class="txt-r">Prix/m² ajusté</th><th class="txt-r">Décote</th><th class="txt-r">Valeur estimée</th></tr></thead><tbody>' + rowsPart + '</tbody></table></div>'
      + (!avecPromoteur ? '' : '<div class="rpt-block rpt-sec"><h3>Marché professionnels — décote promoteur / aménageur</h3>'
      + '<p style="font-size:8pt;color:#6a7385;">Prix opérateur = prix particulier décoté × K = ' + K.k + ' (' + K.lbl + '). Abattement opérateur (portage, viabilisation, aléas, marge) à la charge de l\'acquéreur professionnel.</p>'
      + '<table><thead><tr><th class="txt-r">Surface</th><th class="txt-r">Prix particulier</th><th class="txt-r">Prix promoteur</th><th class="txt-r">Décote totale</th><th class="txt-r">Valeur opérateur</th></tr></thead><tbody>' + rowsPro + '</tbody></table>'
      + '<div class="rpt-note">Base de négociation : l\'offre d\'ouverture d\'un promoteur se situe souvent 10-15 % sous ces valeurs. Méthodologie : Charte de l\'Expertise en Évaluation Immobilière · Fiche DGFiP 3035.</div></div>');
  }

  function coverPage(d, inputs, ref) {
    const loc = d.localisation || {};
    const dest = (inputs.destinataire || (document.getElementById('inputDestinataire') || {}).value || '').trim();
    const LAB = { maison: 'Maison', appartement: 'Appartement', terrain: 'Terrain', local: 'Local professionnel', tous: 'Immeuble' };
    const typ = LAB[(d.type_bien || '').toLowerCase()] || d.type_bien || '—';
    const mapImg = (loc.lat && loc.lon) ? '<img class="cover-map" src="' + staticMapUrl(loc.lat, loc.lon) + '" alt="Plan de situation">' : '';
    return '<div class="rpt-page rpt-cover">'
      + (function () {
        const m = charte();
        const logo = m.logo ? '<img src="' + esc(m.logo) + '" alt="" style="max-height:18mm;max-width:60mm;object-fit:contain;background:#fff;border-radius:2mm;padding:2mm 3mm;margin-bottom:4mm;display:block;">' : '';
        return '<div class="brand">' + logo + '<div class="t1">' + esc(m.enseigne || '') + '</div><div class="t2">' + esc(m.baseline || '') + '</div></div>';
      })()
      + '<div class="doc-title">Étude de marché immobilière</div>'
      + '<div class="doc-sub">' + esc(loc.label || loc.city || '') + '</div>'
      + '<table class="meta"><tbody>'
      + (dest ? '<tr><td>Destinataire</td><td><strong>' + esc(dest) + '</strong></td></tr>' : '')
      + '<tr><td>Date</td><td>' + dateFr() + '</td></tr>'
      + '<tr><td>Référence</td><td>' + esc(ref) + '</td></tr>'
      + (function () { var t = window.Marque && Marque.mentionEdition ? Marque.mentionEdition(null, d && d.__auteur) : ''; return t ? '<tr><td>Édition</td><td>' + esc(t) + '</td></tr>' : ''; })()
      + '<tr><td>Type de bien</td><td>' + esc(typ) + (inputs.surface ? ' · ' + inputs.surface + ' m²' : '') + '</td></tr>'
      + '<tr><td>Périmètre</td><td>' + esc(inputs.perimetre || '—') + '</td></tr>'
      + '</tbody></table>'
      + mapImg
      + '<div class="rpt-note" style="margin-top:10mm;">Document établi à partir des données publiques officielles (DVF, INSEE, ADEME, Géorisques, IGN).' + (window.Marque && window.Marque.signatureLogiciel ? '<br>Réalisé avec ' + esc(window.Marque.signatureLogiciel()) + '.' : '') + '</div>'
      + '</div>';
  }

  function scoreGaugeSvg(score) {
    const total = (score && score.total) || 0;
    const col = (score && score.couleur) || '#1a3a6e';
    const r = 34, c = 2 * Math.PI * r, off = c * (1 - Math.min(total, 100) / 100);
    return '<svg width="95" height="95" viewBox="0 0 95 95">'
      + '<circle cx="47.5" cy="47.5" r="' + r + '" fill="none" stroke="#e6eaf2" stroke-width="9"/>'
      + '<circle cx="47.5" cy="47.5" r="' + r + '" fill="none" stroke="' + col + '" stroke-width="9" stroke-linecap="round" '
      + 'stroke-dasharray="' + c.toFixed(1) + '" stroke-dashoffset="' + off.toFixed(1) + '" transform="rotate(-90 47.5 47.5)"/>'
      + '<text x="47.5" y="45" text-anchor="middle" font-size="19" font-weight="800" fill="' + col + '">' + total + '</text>'
      + '<text x="47.5" y="60" text-anchor="middle" font-size="8" fill="#6a7385">/ 100</text></svg>';
  }

  function synthesePage(d, inputs, ref) {
    const sc = d.score || {}, est = d.estimation, ests = d.estimations || {};
    const per = (d.dvf_periodes && d.dvf_periodes[0]) || {};
    const val = d.valoris || {};
    const info = d.commune_info || {};

    // Axes du score
    const axes = sc.axes ? Object.values(sc.axes).map(a =>
      '<tr><td>' + esc(a.label) + '</td><td class="txt-r"><strong>' + a.note + '</strong>/' + a.max + '</td><td>' + esc(a.detail || '') + '</td></tr>'
    ).join('') : '';

    // Texte de synthèse narrative (repris de l'écran s'il existe)
    let narratif = '';
    try {
      const n = document.querySelector('#syntheseRow .chart-card');
      if (n) narratif = '<div class="rpt-block rpt-sec"><h3>Synthèse</h3><div style="font-size:9pt;">' + n.innerHTML.replace(/<h6[^>]*>[\s\S]*?<\/h6>/, '') + '</div></div>';
    } catch (e) { }

    const kpis =
      '<div class="rpt-kpis rpt-block rpt-sec">'
      + '<div class="rpt-kpi"><div class="l">Prix médian maison</div><div class="v">' + (val.maison ? eur(val.maison.prix_median_m2) : '—') + '</div><div class="s">par m² bâti</div></div>'
      + '<div class="rpt-kpi"><div class="l">Prix médian appartement</div><div class="v">' + (val.appartement ? eur(val.appartement.prix_median_m2) : '—') + '</div><div class="s">par m² bâti</div></div>'
      + '<div class="rpt-kpi"><div class="l">Prix médian terrain</div><div class="v">' + (val.terrain ? eur(val.terrain.prix_median_m2) : '—') + '</div><div class="s">par m² de terrain</div></div>'
      + '<div class="rpt-kpi"><div class="l">Ventes ' + esc(per.periode || '') + '</div><div class="v">' + num(per.nb_total) + '</div><div class="s">mutations DVF</div></div>'
      + '<div class="rpt-kpi"><div class="l">Population</div><div class="v">' + num(info.population) + '</div><div class="s">' + esc(info.nom || '') + '</div></div>'
      + '</div>';

    let estHtml = '';
    if (est) {
      const LAB = { maison: 'Maison', appartement: 'Appartement', terrain: 'Terrain', local: 'Local', tous: 'Immeuble' };
      estHtml = '<div class="rpt-band rpt-block rpt-sec"><div style="display:flex;justify-content:space-between;align-items:center;">'
        + '<div><div style="font-size:8pt;color:#c5d5ea;text-transform:uppercase;letter-spacing:.5pt;">Estimation vénale — ' + esc(LAB[(d.type_bien || '').toLowerCase()] || 'Bien') + ' · ' + (est.surface || '—') + ' m²</div>'
        + '<div style="font-size:20pt;font-weight:900;">' + eur(est.valeur_med) + '</div>'
        + '<div style="font-size:8pt;color:#c5d5ea;">Base : ' + eur(est.prix_m2) + '/m² (médiane du marché local)'
        + (est.valorisation ? ' · valorisation incluse : ' + [est.valorisation.pct ? '+' + String(est.valorisation.pct).replace('.', ',') + ' %' : '', est.valorisation.annexes_eur ? '+' + eur(est.valorisation.annexes_eur) + ' d\'annexes' : ''].filter(Boolean).join(' et ') : '')
        + (est.contraintes ? ' · contraintes déduites : − ' + String(est.contraintes.perte_pct).replace('.', ',') + ' % (valeur sans les contraintes : ' + eur(est.contraintes.avant.med) + ')' : '') + '</div></div>'
        + '<div style="text-align:right;font-size:9pt;"><div>Fourchette basse : <strong>' + eur(est.valeur_min) + '</strong></div>'
        + '<div>Fourchette haute : <strong>' + eur(est.valeur_max) + '</strong></div></div>'
        + '</div></div>';
    }

    // Fiche descriptive du bien (« Valoriser le bien », valorisation.js) : composition, pièces, annexes et atouts, à la suite de l'estimation.
    if (window.FidiValorisation && window.FidiValorisation.htmlRapport) { try { estHtml += window.FidiValorisation.htmlRapport(d); } catch (e) {} }
    // Impact des contraintes sur la valeur (contraintes-valeur.js) : tableau avant / après, seulement s'il est appliqué.
    if (est && window.FidiContraintes && window.FidiContraintes.htmlRapport) { try { estHtml += window.FidiContraintes.htmlRapport(d); } catch (e) {} }

    let estTypes = '';
    const tdefs = [['maison', 'Maison', '#e4241c'], ['appartement', 'Appartement', '#0d6efd'], ['terrain', 'Terrain', '#198754']];
    const cards = tdefs.filter(t => ests[t[0]] && ests[t[0]].valeur_med != null).map(t => {
      const e = ests[t[0]];
      return '<div class="rpt-kpi" style="border-top-color:' + t[2] + ';"><div class="l" style="color:' + t[2] + ';">' + t[1] + (e.standard ? ' (surface std)' : '') + '</div>'
        + '<div class="v">' + eur(e.valeur_med) + '</div>'
        + '<div class="s">' + num(e.surface) + ' m² × ' + eur(e.prix_m2) + '/m² · ' + eur(e.valeur_min) + ' – ' + eur(e.valeur_max) + '</div></div>';
    }).join('');
    if (cards) estTypes = '<div class="rpt-block rpt-sec"><h3>Estimation vénale par type de bien</h3><div class="rpt-kpis">' + cards + '</div>'
      + '<div class="rpt-note">Le type analysé utilise la surface saisie ; les autres une surface standard (maison 100 m², appartement 70 m², terrain 500 m²).</div></div>';

    return (imprime('score')
        ? '<div class="score-wrap rpt-block rpt-sec">' + scoreGaugeSvg(sc)
          + '<div style="flex:1;"><div style="font-size:12pt;font-weight:800;color:' + (sc.couleur || '#1a3a6e') + ';">Potentiel : ' + esc(sc.verdict || '—') + '</div>'
          + '<table class="axes"><tbody>' + axes + '</tbody></table></div></div>' + kpis
        : '')
      + (imprime('estimation') ? estHtml : '')
      + (imprime('esttypes') ? estTypes : '')
      + (imprime('synthese') ? narratif : '');
  }

  function marchePage(d, ref) {
    const dvfA = d.dvf_annees || [];
    const rows = dvfA.map(r =>
      '<tr><td>' + r.annee + '</td><td class="txt-r">' + num(r.nb_total) + '</td>'
      + '<td class="txt-r">' + num(r.nb_maison) + '</td><td class="txt-r">' + (r.prix_m2_maison != null ? eur(r.prix_m2_maison) : '—') + '</td>'
      + '<td class="txt-r">' + num(r.nb_appart) + '</td><td class="txt-r">' + (r.prix_m2_appart != null ? eur(r.prix_m2_appart) : '—') + '</td>'
      + '<td class="txt-r">' + num(r.nb_terrain) + '</td><td class="txt-r">' + (r.prix_m2_terrain != null ? eur(r.prix_m2_terrain) : '—') + '</td></tr>'
    ).join('');
    return (imprime('graphiques')
        ? '<div class="rpt-cols rpt-sec"><div class="rpt-block"><h3>Évolution des prix au m²</h3>' + chartImg('prixChart', 'Évolution des prix') + '</div>'
          + '<div class="rpt-block"><h3>Volume de transactions</h3>' + chartImg('transChart', 'Transactions par an') + '</div></div>'
        : '')
      + (!imprime('dvf') ? '' : '<div class="rpt-block"><h3>Détail par année</h3>'
      + '<table><thead><tr><th>Année</th><th class="txt-r">Ventes</th><th class="txt-r">Maisons</th><th class="txt-r">€/m² maison</th>'
      + '<th class="txt-r">Apparts</th><th class="txt-r">€/m² appart</th><th class="txt-r">Terrains</th><th class="txt-r">€/m² terrain</th></tr></thead>'
      + '<tbody>' + rows + '</tbody></table>'
      + '<div class="rpt-note">Source : Demandes de valeurs foncières (DVF), mutations regroupées, prix médians sur ventes mono-bien.</div></div>');
  }

  function transactionsPage(d, ref) {
    const all = window.__fidiTrans || window.__fidiTransactions || [];
    const MAXROWS = 80;
    const rows = all.slice(0, MAXROWS).map(t => {
      const dist = t.distance_m != null ? (t.distance_m < 1000 ? Math.round(t.distance_m) + ' m' : (t.distance_m / 1000).toFixed(1) + ' km') : '—';
      return '<tr><td>' + esc(t.date || '—') + '</td><td>' + esc((t.adresse || '—').slice(0, 34)) + '</td>'
        + '<td>' + esc(t.type_local || '—') + (t.multi ? ' *' : '') + '</td>'
        + '<td class="txt-r">' + (t.surface_bati != null ? num(t.surface_bati) : '—') + '</td>'
        + '<td class="txt-r">' + (t.surface_terrain != null ? num(t.surface_terrain) : '—') + '</td>'
        + '<td class="txt-r">' + (t.valeur != null ? eur(t.valeur) : '—') + '</td>'
        + '<td class="txt-r">' + (t.prix_m2 != null ? eur(t.prix_m2) : (t.multi ? 'n/s' : '—')) + '</td>'
        + '<td class="txt-r">' + dist + '</td></tr>';
    }).join('');
    if (!all.length) return '';
    return '<table><thead><tr><th>Date</th><th>Adresse</th><th>Type</th><th class="txt-r">Bâti m²</th>'
      + '<th class="txt-r">Terrain m²</th><th class="txt-r">Prix</th><th class="txt-r">€/m²</th><th class="txt-r">Dist.</th></tr></thead>'
      + '<tbody>' + rows + '</tbody></table>'
      + (all.length > MAXROWS ? '<div class="rpt-note">' + num(all.length - MAXROWS) + ' transactions supplémentaires disponibles dans l\'application.</div>' : '')
      + '<div class="rpt-note">* vente portant sur plusieurs biens : prix global, €/m² non significatif. Source DVF Etalab.</div>';
  }

  function contextePage(d, ref) {
    const ctx = window.__fidiCtx || {};
    const fisc = ctx.fisc || {}, vac = ctx.vac || {}, del = ctx.del || {};
    const risques = d.risques || {}, dpe = d.dpe || {};

    // Barre DPE
    const DPE_COL = { A: '#00a06d', B: '#52b153', C: '#a5c93c', D: '#f4e70f', E: '#f0b40f', F: '#eb8235', G: '#d7221f' };
    const totDpe = Object.values(dpe).reduce((s, v) => s + v, 0);
    let dpeBar = '';
    if (totDpe > 0) {
      dpeBar = '<div class="rpt-block rpt-sec"><h3>Parc énergétique (DPE)</h3><div class="dpe-bar">'
        + ['A', 'B', 'C', 'D', 'E', 'F', 'G'].filter(k => dpe[k]).map(k => {
          const p = (dpe[k] / totDpe * 100);
          return '<div style="width:' + p.toFixed(1) + '%;background:' + DPE_COL[k] + ';line-height:7mm;">' + (p > 6 ? k + ' ' + Math.round(p) + '%' : '') + '</div>';
        }).join('') + '</div>'
        + '<div class="rpt-note">' + num(totDpe) + ' diagnostics recensés (ADEME).</div></div>';
    }

    const top3 = (del.top_3 || []).map(t => esc(t.categorie) + ' (' + num(t.faits) + ')').join(' · ');
    const risqList = Array.isArray(risques.synthese) ? risques.synthese.join(', ') : '';

    const cols =
      '<div class="rpt-cols rpt-sec">'
      + '<div class="rpt-kpi"><div class="l">Taxe foncière ' + esc(fisc.annee || '') + '</div>'
      + '<div class="v">' + (fisc.taux_tfb_total != null ? dec2(fisc.taux_tfb_total) + ' %' : '—') + '</div>'
      + '<div class="s">taux TFB total (commune : ' + (fisc.taux_tfb_commune != null ? dec2(fisc.taux_tfb_commune) + ' %' : '—') + ')</div></div>'
      + '<div class="rpt-kpi"><div class="l">Vacance des logements</div>'
      + '<div class="v">' + (vac.taux_vacance != null ? dec2(vac.taux_vacance) + ' %' : '—') + '</div>'
      + '<div class="s">' + (vac.nb_logements_vacants != null ? num(vac.nb_logements_vacants) + ' logements vacants · ' : '') + (vac.zone_tendue ? 'zone tendue' : 'hors zone tendue') + '</div></div>'
      + '<div class="rpt-kpi"><div class="l">Sécurité ' + esc(del.annee || '') + '</div>'
      + '<div class="v">' + (del.taux_pour_1000 != null ? dec2(del.taux_pour_1000) + ' ‰' : '—') + '</div>'
      + '<div class="s">' + (del.faits_total != null ? num(del.faits_total) + ' faits constatés' : 'données indisponibles') + '</div></div>'
      + '</div>'
      + (top3 ? '<div class="rpt-note rpt-sec">Principales catégories : ' + top3 + '</div>' : '');

    const risquesHtml =
      '<div class="rpt-block rpt-sec"><h3>Risques naturels & technologiques</h3><table><tbody>'
      + (risques.sismicite ? '<tr><td>Sismicité</td><td>' + esc(risques.sismicite.libelle || ('zone ' + risques.sismicite.zone)) + '</td></tr>' : '')
      + (risques.radon ? '<tr><td>Radon</td><td>Catégorie ' + esc(risques.radon.classe) + '</td></tr>' : '')
      + (risqList ? '<tr><td>Risques recensés</td><td>' + esc(risqList) + '</td></tr>' : '')
      + (risques.icpe ? '<tr><td>Installations classées (3 km)</td><td>' + num(risques.icpe.count) + '</td></tr>' : '')
      + '</tbody></table><div class="rpt-note">Source : Géorisques.</div></div>';

    // Rendement locatif
    const loy = window.__fidiLoyers || null;
    let loyHtml = '';
    if (loy && loy.disponible !== false) {
      const tb = (d.type_bien || 'maison').toLowerCase();
      const isM = tb.indexOf('maison') >= 0;
      const lm2 = isM ? loy.loyer_m2_maison : loy.loyer_m2_appartement;
      const per = (d.dvf_periodes && d.dvf_periodes[0]) || {};
      const pv = (d.estimation && d.estimation.prix_m2) || (isM ? per.prix_m2_maison : per.prix_m2_appart) || null;
      const rend = (lm2 && pv) ? (lm2 * 12 / pv * 100) : null;
      loyHtml = '<div class="rpt-block rpt-sec"><h3>Rendement locatif indicatif</h3><div class="rpt-kpis">'
        + '<div class="rpt-kpi"><div class="l">Loyer marché</div><div class="v">' + (lm2 ? dec2(lm2) + ' €' : '—') + '</div><div class="s">par m²/mois (' + esc(loy.libelle || '') + ' ' + esc(loy.annee || '') + ')</div></div>'
        + '<div class="rpt-kpi"><div class="l">Prix de vente</div><div class="v">' + (pv ? eur(pv) : '—') + '</div><div class="s">par m² (médiane)</div></div>'
        + '<div class="rpt-kpi"><div class="l">Rendement brut</div><div class="v">' + (rend != null ? dec2(rend) + ' %' : '—') + '</div><div class="s">hors charges et fiscalité</div></div>'
        + '</div></div>';
    }

    return (imprime('contexte') ? cols : '')
      + (imprime('rendement') ? loyHtml : '')
      + (imprime('dpe') ? dpeBar : '')
      + (imprime('territoire') ? cloneBloc('territoireContainer', 'Contexte territorial') : '')
      + (imprime('risques') ? risquesHtml : '');
  }

  // Analyse faisabilité/contraintes à partir de l'usage des sols DAAF (RPG) + ONF.
  function daafOnfAnalyse(j) {
    const rpg = j && j.rpg, onf = j && j.onf;
    const contraintes = [];
    if (rpg) {
      contraintes.push('Parcelle <strong>agricole déclarée (PAC — RPG)</strong>' + (rpg.annee ? ' en ' + esc(rpg.annee) : '') + ' : culture « ' + esc(rpg.groupe) + ' »' + (rpg.surface_ha != null ? ' sur ' + rpg.surface_ha.toLocaleString('fr-FR') + ' ha' : '') + '.');
      contraintes.push('Terrain vraisemblablement en <strong>zone agricole (A) du PLU</strong> : constructibilité limitée aux bâtiments nécessaires à l\'exploitation agricole.');
      contraintes.push('Changement de destination, défrichement ou urbanisation <strong>soumis à autorisation</strong> et peu probable à court terme ; la valeur se rapproche du <strong>marché agricole</strong>.');
      contraintes.push('Possible <strong>bail rural</strong> en cours : vérifier l\'occupation et le statut du fermage avant toute transaction.');
    }
    if (onf) {
      contraintes.push('Située en <strong>' + esc(onf.type) + '</strong>' + (onf.nom ? ' (' + esc(onf.nom) + ')' : '') + ' — <strong>régime forestier</strong> (Code forestier).');
      contraintes.push('Terrain <strong>quasi inconstructible</strong> ; tout défrichement est <strong>soumis à autorisation préfectorale</strong> et la gestion relève de l\'ONF.');
    }
    const contraint = !!(rpg || onf);
    const verdict = contraint
      ? 'Faisabilité d\'un projet immobilier <strong>fortement contrainte</strong> par le statut agricole / forestier du terrain.'
      : 'Terrain <strong>hors parcelle agricole déclarée (RPG)</strong> et <strong>hors forêt publique</strong> : <strong>aucune contrainte agricole ni forestière</strong> identifiée à ce titre. Faisabilité non restreinte par ces régimes (vérifier le PLU et les servitudes par ailleurs).';
    return { contraint, verdict, contraintes, rpg, onf };
  }

  // Bloc graphique « Usage des sols — DAAF & ONF » pour le rapport A4.
  function daafOnfBlock() {
    const j = window.__fidiDaafOnf;
    if (!j) return ''; // donnée non chargée (analyse ancienne / hors ligne)
    const a = daafOnfAnalyse(j);
    const agriOn = !!a.rpg, foretOn = !!a.onf;
    const pill = (on, onTxt, offTxt, col) =>
      '<span style="display:inline-block;padding:1mm 3mm;border-radius:3mm;font-size:8pt;font-weight:700;color:#fff;background:' + (on ? col : '#9aa3ad') + ';">' + (on ? onTxt : offTxt) + '</span>';
    const card = (title, icon, pillHtml, detail, col) =>
      '<td style="width:50%;vertical-align:top;padding:2.5mm;border:1pt solid #e2e7ef;border-left:3pt solid ' + col + ';border-radius:2mm;">'
      + '<div style="font-size:8pt;color:#6a7385;font-weight:600;">' + icon + ' ' + title + '</div>'
      + '<div style="margin:1.5mm 0;">' + pillHtml + '</div>'
      + '<div style="font-size:8.5pt;">' + detail + '</div></td>';
    const agriDetail = agriOn
      ? '<strong>' + esc(a.rpg.groupe) + '</strong>' + (a.rpg.surface_ha != null ? ' · ' + a.rpg.surface_ha.toLocaleString('fr-FR') + ' ha' : '') + (a.rpg.annee ? ' <span style="color:#6a7385;">(' + esc(a.rpg.annee) + ')</span>' : '')
      : '<span style="color:#6a7385;">Aucune déclaration PAC au point analysé.</span>';
    const foretDetail = foretOn
      ? '<strong>' + esc(a.onf.nom) + '</strong><br><span style="font-size:7.5pt;color:#6a7385;">' + esc(a.onf.type) + '</span>'
      : '<span style="color:#6a7385;">Hors forêt publique (ONF).</span>';
    const banner = '<div style="margin-top:2mm;padding:2.5mm 3mm;border-radius:2mm;font-size:8.5pt;'
      + 'background:' + (a.contraint ? '#fdecea' : '#eafaf1') + ';border:1pt solid ' + (a.contraint ? '#e6a9a1' : '#a8e0bf') + ';">'
      + '<strong style="color:' + (a.contraint ? '#c0392b' : '#198754') + ';">' + (a.contraint ? '⚠ Contraintes' : '✓ Faisabilité') + ' — </strong>' + a.verdict
      + (a.contraintes.length ? '<ul style="margin:1.5mm 0 0;padding-left:5mm;">' + a.contraintes.map(c => '<li style="margin-bottom:.8mm;">' + c + '</li>').join('') + '</ul>' : '')
      + '</div>';
    return '<div class="rpt-block rpt-sec"><h3>Usage des sols — DAAF (agriculture) &amp; ONF (forêt)</h3>'
      + '<table style="width:100%;border-collapse:separate;border-spacing:2mm 0;"><tbody><tr>'
      + card('Agriculture (RPG / PAC)', '🌾', pill(agriOn, 'Parcelle agricole déclarée', 'Hors RPG', '#8d6e63'), agriDetail, '#8d6e63')
      + card('Forêt publique (ONF)', '🌲', pill(foretOn, 'Forêt publique', 'Hors forêt publique', '#2e7d32'), foretDetail, '#2e7d32')
      + '</tr></tbody></table>'
      + banner
      + '<div class="rpt-note">Sources : RPG (déclarations PAC — DAAF/IGN) et Forêts publiques ONF via la Géoplateforme IGN. Analyse indicative : un point hors parcelle déclarée n\'exclut pas un usage réel ; vérifier le règlement du PLU et les servitudes.</div></div>';
  }

  // Bloc « Localisation et détails des aléas au point indiqué » pour le rapport A4.
  // Reprend les données exposées par l'écran (window.__fidiAleas) : carte PPRN972
  // (Martinique) ou tableau Géorisques (métropole / repli). Masqué si absent.
  function aleasBlock() {
    const a = window.__fidiAleas;
    if (!a) return '';
    // Carte telle qu'affichée à l'écran (vue, calques, contours du terrain) et légende des calques ; à défaut, l'image fixe du service.
    let vue = null;
    try { vue = (window.FidiCarteAleas && window.FidiCarteAleas.vue) ? window.FidiCarteAleas.vue() : null; } catch (e) { vue = null; }
    const carteVue = vue ? window.FidiCarteAleas.htmlVue(vue, { unite: 'mm', sansLegende: true }) : '';
    const legVue = vue ? (window.FidiCarteAleas.htmlVue(vue, { unite: 'mm' }).split('<div class="al-vue-legendes"')[1] || '') : '';
    const legendes = legVue ? '<div class="al-vue-legendes"' + legVue : '';
    if (a.source === 'mq') {
      const zb = a.reglemente
        ? '<span style="display:inline-block;padding:1mm 3mm;border-radius:3mm;font-size:8pt;font-weight:700;color:#4a4238;background:#f0d98c;">Zone réglementée ' + esc(a.zoneCode || '') + '</span>'
        : '<span style="display:inline-block;padding:1mm 3mm;border-radius:3mm;font-size:8pt;font-weight:700;color:#fff;background:#198754;">Hors zonage réglementaire au point</span>';
      const rows = (a.aleas && a.aleas.length)
        ? a.aleas.map(x => '<tr><td>' + esc(x.label) + '</td><td style="text-align:center;"><span style="color:#c0392b;font-weight:700;">' + esc(x.niveau || 'Concerné') + '</span></td></tr>').join('')
        : '<tr><td colspan="2" style="color:#6a7385;">Aucun aléa cartographié à ce point.</td></tr>';
      // Marqueur central en SVG (survit au rendu PDF, contrairement aux icônes webfont).
      const marker = '<svg viewBox="0 0 24 24" style="position:absolute;top:50%;left:50%;transform:translate(-50%,-100%);width:6mm;height:6mm;"><path d="M12 2C8.1 2 5 5.1 5 9c0 5.2 7 13 7 13s7-7.8 7-13c0-3.9-3.1-7-7-7z" fill="#d6336c" stroke="#fff" stroke-width="1.5"/><circle cx="12" cy="9" r="2.5" fill="#fff"/></svg>';
      const mapCell = carteVue ? '<td style="width:112mm;vertical-align:top;padding-right:3mm;">' + carteVue + '</td>' : a.mapImg
        ? '<td style="width:58mm;vertical-align:top;padding-right:3mm;"><div style="position:relative;width:54mm;"><img src="' + esc(a.mapImg) + '" alt="Zonage PPRN au point" style="width:100%;border:1pt solid #cdd6e2;border-radius:2mm;display:block;">' + marker + '</div><div style="font-size:7pt;color:#6a7385;margin-top:1mm;">\u{1F4CD} point analysé (centre)</div></td>'
        : '';
      return '<div class="rpt-block rpt-sec"><h3>Localisation et détails des aléas au point indiqué</h3>'
        + '<table style="width:100%;"><tbody><tr>' + mapCell
        + '<td style="vertical-align:top;"><div style="margin-bottom:2mm;">' + zb + '</div>'
        + '<table><thead><tr><th>Aléa</th><th style="text-align:center;">Niveau au point</th></tr></thead><tbody>' + rows + '</tbody></table></td>'
        + '</tr></tbody></table>' + legendes
        + '<div class="rpt-note">Source officielle : PPRN Martinique (préfecture 972). Détail au point indiqué (non à la parcelle entière). Un PPR approuvé par arrêté préfectoral est une servitude d\'utilité publique opposable ; seul le document original approuvé fait foi.</div></div>';
    }
    // Géorisques (métropole / repli)
    const rows = (a.aleas || []).map(x =>
      '<tr><td>' + esc(x.label) + '</td><td style="text-align:center;">' + (x.present ? '<span style="color:#c0392b;font-weight:700;">Présent</span>' : '<span style="color:#9aa3ad;">—</span>') + '</td><td style="font-size:8pt;color:#6a7385;">' + esc(x.precision || '') + '</td></tr>').join('');
    const chips = (a.chips && a.chips.length) ? '<div style="margin-top:2mm;font-size:8pt;">' + a.chips.map(c => '<span style="display:inline-block;padding:.6mm 2mm;margin-right:1.5mm;border-radius:2mm;background:#eef2f7;">' + esc(c) + '</span>').join('') + '</div>' : '';
    return '<div class="rpt-block rpt-sec"><h3>Localisation et détails des aléas au point indiqué</h3>'
      + (carteVue ? '<div style="width:130mm;margin:0 auto 3mm;">' + carteVue + '</div>' + legendes : '')
      + '<table><thead><tr><th>Aléa</th><th style="text-align:center;">Au point</th><th>Précision</th></tr></thead><tbody>' + rows + '</tbody></table>'
      + chips
      + '<div class="rpt-note">Source : Géorisques (BRGM / MTE). Détail au point indiqué.</div></div>';
  }

  function localisationPage(d, ref) {
    const loc = d.localisation || {};
    const gpu = window.__fidiGpu || {};
    const z = gpu.zone, p = gpu.parcelle;
    // Parcelles supplémentaires (terrain multi-réf) : tracées en violet + sommées.
    const extraFeats = (window.__extraParcFeatures || []).filter(f => f && (f.geometry || f.properties));
    const extraGeoms = extraFeats.map(f => f.geometry).filter(Boolean);
    // Carte cadastrale AVEC toutes les parcelles détourées (principale rose + supplémentaires violet)
    const mapImg = (loc.lat && loc.lon) ? staticMapHTML(loc.lat, loc.lon, gpu.parcelleGeom, '95mm', extraGeoms) : '';
    // Lignes « parcelles supplémentaires » + « surface totale » si multi-réf.
    let extraRows = '';
    if (extraFeats.length) {
      const refs = extraFeats.map(f => { const pp = f.properties || {}; return ((pp.section || '') + ' ' + (pp.numero || '')).trim(); }).filter(Boolean);
      const extraSum = extraFeats.reduce((s, f) => s + (Number((f.properties || {}).contenance) || 0), 0);
      const total = (Number(p && p.contenance) || 0) + extraSum;
      extraRows = '<tr><td>Parcelles supplémentaires</td><td><span style="color:#8e44ad;font-weight:600;">' + esc(refs.join(', ')) + '</span> (' + extraFeats.length + ')</td></tr>'
        + '<tr><td>Surface totale terrain</td><td><strong>' + num(total) + ' m²</strong> <span style="color:#6a7385;">(somme des ' + (extraFeats.length + 1) + ' parcelles)</span></td></tr>';
    }
    return (!imprime('localisation') ? '' : '<div class="rpt-block rpt-sec">' + mapImg + '</div>'
      + '<div class="rpt-block rpt-sec"><table><tbody>'
      + '<tr><td style="width:38mm;">Adresse analysée</td><td><strong>' + esc(loc.label || '—') + '</strong></td></tr>'
      + '<tr><td>Commune</td><td>' + esc(loc.city || '—') + ' (' + esc(loc.citycode || '') + ')</td></tr>'
      + (p ? '<tr><td>Référence cadastrale' + (extraFeats.length ? ' principale' : '') + '</td><td><strong>' + esc((p.section || '') + ' ' + (p.numero || '')) + '</strong>'
        + (p.contenance ? ' · contenance ' + num(p.contenance) + ' m²' : '') + '</td></tr>' : '')
      + extraRows
      + (z ? '<tr><td>Zonage PLU</td><td><strong>' + esc(z.libelle || '') + '</strong>' + (z.libelong ? ' — ' + esc(z.libelong) : '') + (z.typezone ? ' (type ' + esc(z.typezone) + ')' : '') + '</td></tr>'
        : '<tr><td>Zonage PLU</td><td>Document d\'urbanisme non numérisé sur le GPU pour cette commune.</td></tr>')
      + '</tbody></table>'
      + '<div class="rpt-note">Sources : IGN Géoplateforme, Géoportail de l\'Urbanisme, cadastre Etalab.</div></div>')
      + (imprime('enrichissement') ? cloneBloc('enrichLocalOut', 'Enrichissement : Géorisques + ONF + IDG régionale') : '')
      + (imprime('usagesols') ? daafOnfBlock() : '')
      + (imprime('zonages') && window.FidiZonages ? FidiZonages.htmlRapport(d.zonages) : '')
      + (imprime('permis_parcelle') && window.FidiPermisParcelle ? FidiPermisParcelle.htmlRapport(d.permis_parcelle) : '')
      + (imprime('aleas') ? aleasBlock() : '');
  }

  function mentionsPage(ref) {
    return '<div class="rpt-block rpt-sec"><h3>Méthodologie</h3>'
      + '<p>Les prix médians au m² sont calculés à partir des mutations DVF regroupées par vente (une mutation = une vente), en excluant les ventes multi-biens dont le prix global ne permet pas un prix unitaire fiable. Les estimations vénales résultent du produit surface × prix médian local, encadré d\'une fourchette de −15 % à +20 % reflétant l\'état et la situation du bien. Le score de potentiel agrège cinq axes notés sur 20 : activité du marché, tendance des prix, attractivité, parc énergétique et risques.</p></div>'
      + '<div class="rpt-block rpt-sec"><h3>Sources officielles</h3><table><tbody>'
      + '<tr><td>Transactions immobilières</td><td>DVF — Demandes de valeurs foncières (Etalab / DGFiP)</td></tr>'
      + '<tr><td>Cadastre & cartographie</td><td>IGN Géoplateforme, cadastre Etalab</td></tr>'
      + '<tr><td>Urbanisme</td><td>Géoportail de l\'Urbanisme (GPU)</td></tr>'
      + '<tr><td>Démographie</td><td>INSEE (geo.api.gouv.fr)</td></tr>'
      + '<tr><td>Énergie</td><td>ADEME — diagnostics de performance énergétique</td></tr>'
      + '<tr><td>Risques</td><td>Géorisques (BRGM / MTE)</td></tr>'
      + '<tr><td>Loyers</td><td>Carte des loyers DHUP/MEF</td></tr>'
      + '<tr><td>Fiscalité, vacance, sécurité</td><td>data.economie.gouv.fr · opendatasoft · SSMSI</td></tr>'
      + '</tbody></table></div>'
      + '<div class="rpt-block rpt-sec"><h3>Mentions</h3>'
      + '<p style="font-size:8pt;color:#6a7385;">Ce document est une étude indicative établie à partir de données publiques. Il ne constitue ni une expertise immobilière au sens de la charte de l\'expertise, ni un avis de valeur opposable. ' + esc(societe().nom) + ' ne saurait être tenu responsable des décisions prises sur la seule base de ce document.</p>'
      + (function () {
        const soc = societe(), co = charte().coordonnees || {};
        return '<p style="margin-top:6mm;"><strong>' + esc(soc.nom) + '</strong>' + [co.adresse, co.telephone, soc.email].filter(Boolean).map(t => ' · ' + esc(t)).join('') + '</p>'
          + (co.mentions ? '<p style="font-size:7.5pt;color:#6a7385;">' + esc(co.mentions) + '</p>' : '');
      })() + '</div>';
  }

  // ── Modules : affichés à l'écran et cochés = imprimés ────────────────────
  // « el » : conteneur écran. Masqué (bouton, option, gabarit, condition) = non imprimable.
  const MODULES = [
    { key: 'note', label: "Note / origine de l'étude", test: () => noteActive(), motif: 'case « Imprimer » de la note non cochée' },
    { key: 'score', label: 'Score de potentiel & indicateurs', el: 'scoreRow' },
    { key: 'estimation', label: 'Estimation vénale du bien', el: 'estimationRow' },
    { key: 'esttypes', label: 'Estimation vénale par type de bien', el: 'estTypesWrap' },
    { key: 'synthese', label: 'Synthèse de marché', el: 'syntheseRow' },
    { key: 'decotes', label: 'Abattement de contenance / Décotes surfaciques', el: 'decotesInner', motif: 'masqué : bouton « Afficher » de la section' },
    { key: 'constructibilite', label: 'Règles de constructibilité', el: 'constructInfo' },
    { key: 'implantation', label: 'Potentiel constructible & implantation', el: 'implantationBody', motif: 'masqué : bouton « Afficher » du module' },
    { key: 'graphiques', label: 'Graphiques : prix au m² & volume de transactions', el: 'prixChart' },
    { key: 'dvf', label: 'Données DVF détaillées par année', el: 'dvfTable' },
    { key: 'comparables', label: 'Meilleures ventes comparables', el: 'topComparBody', root: 'topComparRow' },
    { key: 'sections', label: 'Synthèse des prix par section cadastrale', el: 'synthSectionTable', root: 'synthSectionRow' },
    { key: 'transactions', label: 'Transactions enregistrées', el: 'transProchesRow' },
    { key: 'rendement', label: 'Rendement locatif estimé', el: 'rendementRow' },
    { key: 'contexte', label: 'Contexte local : fiscalité, vacance, sécurité', el: 'contexteLocalRow' },
    { key: 'dpe', label: 'Distribution DPE', el: 'dpeContainer' },
    { key: 'territoire', label: 'Contexte territorial', el: 'territoireContainer' },
    { key: 'risques', label: 'Risques naturels (Géorisques)', el: 'risquesContainer' },
    { key: 'localisation', label: 'Localisation · Cadastre & Urbanisme', el: 'mapCard' },
    { key: 'enrichissement', label: 'Enrichissement : Géorisques + ONF + IDG régionale', el: 'enrichLocalOut', motif: 'masqué : bouton « Enrichir »' },
    { key: 'usagesols', label: 'Usage des sols : DAAF & ONF', el: 'daafOnfInfo' },
    { key: 'zonages', label: 'Zonages réglementaires du terrain (outre-mer)', el: 'zonagesInfo' },
    { key: 'permis_parcelle', label: 'Permis et autorisations d\'urbanisme sur la parcelle', el: 'permisParcelleInfo' },
    { key: 'aleas', label: 'Localisation et détails des aléas', el: 'aleasPprWrap' },
    { key: 'bati', label: 'Caractéristiques du bâti (DPE détaillés)', el: 'batimentBody', root: 'batimentSection' },
    { key: 'permis', label: 'Permis de construire & logements neufs', el: 'permisBody', root: 'permisSection' },
    { key: 'finance', label: 'Santé financière', el: 'financeBody', root: 'financeSection' },
    { key: 'entreprise', label: "Vérifications légales d'entreprise", el: 'entrepriseBody', root: 'entrepriseSection' },
    { key: 'methodo', label: 'Méthodologie, sources & mentions', test: () => true },
  ];
  function estAffiche(id) {
    const el = document.getElementById(id);
    return !!(el && el.getClientRects().length > 0);
  }
  function noteActive() {
    const cb = document.getElementById('etudeNotePrint'), ta = document.getElementById('etudeNote');
    return !!(cb && cb.checked && ta && ta.value.trim());
  }
  function exclusions() {
    const d = window.__fidiData || {};
    if (!d.impression_exclus) d.impression_exclus = {};
    return d.impression_exclus;
  }
  function moduleAffiche(m) {
    if (m.test) return m.test();
    return estAffiche(m.root || m.el) && estAffiche(m.el);
  }
  function moduleEnChargement(m) {
    const el = m.el && document.getElementById(m.el);
    return !!(el && moduleAffiche(m) && el.querySelector('.spinner-border'));
  }
  function imprime(key) {
    const m = MODULES.find((x) => x.key === key);
    if (!m || !moduleAffiche(m) || moduleEnChargement(m)) return false;
    return !exclusions()[key];
  }
  function listeModules() {
    return MODULES.map((m) => ({
      key: m.key, label: m.label, motif: m.motif || '',
      affiche: moduleAffiche(m), chargement: moduleEnChargement(m), exclu: !!exclusions()[m.key],
    }));
  }
  function setExclu(key, exclu) {
    const x = exclusions();
    if (exclu) x[key] = true; else delete x[key];
    if (window.FidiGuard) window.FidiGuard.setDirty();
  }

  // Bloc repris tel qu'affiché à l'écran : sans boutons, icônes ni champs de saisie.
  function cloneHTML(id) {
    const el = document.getElementById(id);
    if (!el) return '';
    const c = el.cloneNode(true);
    c.querySelectorAll('input,select,textarea').forEach((f) => {
      if (f.type === 'checkbox' || f.type === 'radio') { f.remove(); return; }
      const v = f.tagName === 'SELECT' ? (f.options[f.selectedIndex] ? f.options[f.selectedIndex].text : '') : f.value;
      const span = document.createElement('b');
      span.textContent = v;
      f.replaceWith(span);
    });
    c.querySelectorAll('button,script,canvas,.no-print,.bi,.spinner-border,.dropdown-menu,[data-bs-toggle]').forEach((x) => x.remove());
    c.querySelectorAll('[id]').forEach((x) => x.removeAttribute('id'));
    return c.innerHTML;
  }
  function cloneBloc(id, titre) {
    const html = cloneHTML(id);
    if (!html.replace(/<[^>]*>/g, '').trim() && !/<svg/i.test(html)) return '';
    return '<div class="rpt-sec rpt-clone">' + (titre ? '<h3>' + esc(titre) + '</h3>' : '') + html + '</div>';
  }

  // ── Assemblage & impression ────────────────────────────────────────────────
  function buildRapportHTML() {
    const d = window.__fidiData;
    if (!d) return null;
    const inputs = window.__fidiInputs || {};
    const refCle = (typeof window.etudeRef === 'function' || typeof etudeRef === 'function')
      ? (window.etudeRef || etudeRef)(d, inputs) : '';
    // Référence imprimée (couverture et pieds de page) : initiales de l'auteur de l'étude à la place de « FIDI ».
    const ref = window.FidiNomenclature ? FidiNomenclature.afficher(refCle, d.__auteur || FidiNomenclature.moi()) : refCle;
    const note = imprime('note')
      ? '<div class="rpt-block rpt-sec"><h3>Note</h3><p>' + esc(document.getElementById('etudeNote').value) + '</p></div>' : '';
    const decotes = imprime('decotes') ? decotesPage(d, ref) : '';
    const potentiel = (imprime('constructibilite') ? cloneBloc('constructInfo') : '')
      + (imprime('implantation') ? cloneBloc('implantationBody', "Surface de plancher & schéma d'implantation") : '');
    const comparables = (imprime('comparables') ? cloneBloc('topComparBody', 'Meilleures ventes comparables') : '')
      + (imprime('sections') ? cloneBloc('synthSectionTable', 'Synthèse des prix par section cadastrale') : '');
    const complements = (imprime('bati') ? cloneBloc('batimentBody', 'Caractéristiques du bâti — diagnostics DPE détaillés') : '')
      + (imprime('permis') ? cloneBloc('permisBody', 'Permis de construire & logements neufs') : '')
      + (imprime('finance') ? cloneBloc('financeBody', 'Santé financière') : '')
      + (imprime('entreprise') ? cloneBloc('entrepriseBody', "Vérifications légales d'entreprise") : '');
    const nbTrans = (window.__fidiTrans || window.__fidiTransactions || []).length;
    const sections = [
      ['Synthèse & potentiel', note + synthesePage(d, inputs, ref)],
      ['Décote surfacique du terrain', decotes],
      ['Potentiel constructible', potentiel],
      ['Marché immobilier local (DVF)', marchePage(d, ref)],
      ['Transactions de référence' + (nbTrans ? ' (' + num(nbTrans) + ' ventes)' : ''), comparables + (imprime('transactions') ? transactionsPage(d, ref) : '')],
      ['Contexte local', contextePage(d, ref)],
      ['Localisation, cadastre & urbanisme', localisationPage(d, ref)],
      ['Compléments', complements],
      ['Méthodologie, sources & mentions', imprime('methodo') ? mentionsPage(ref) : ''],
    ].filter((x) => String(x[1]).replace(/<[^>]*>/g, '').trim() || /<(img|svg)/i.test(x[1]));
    const total = sections.length;
    const html = '<style>' + RPT_CSS + '</style>'
      + coverPage(d, inputs, ref)
      + sections.map((x, i) => '<div class="rpt-page"><h2>' + (i + 1) + ' · ' + esc(x[0]) + '</h2>' + x[1] + footer(i + 1, total, ref) + '</div>').join('');
    // Écrit avec les teintes de référence, puis passé à la charte active (le doré d'alerte est conservé).
    return window.Marque ? window.Marque.recolorer(html, { secondaire: false }) : html;
  }

  // Attend le chargement des images du rapport (carte statique, graphiques)
  function waitImages(root, timeoutMs) {
    const imgs = Array.from(root.querySelectorAll('img'));
    if (!imgs.length) return Promise.resolve();
    return Promise.race([
      Promise.all(imgs.map(im => im.complete ? Promise.resolve()
        : new Promise(res => { im.onload = im.onerror = res; }))),
      new Promise(res => setTimeout(res, timeoutMs || 6000)),
    ]);
  }

  async function printRapport(onDone) {
    const html = buildRapportHTML();
    if (!html) { alert('Lancez une analyse avant d\'imprimer.'); if (onDone) onDone(); return; }
    let root = document.getElementById('rapportRoot');
    if (!root) { root = document.createElement('div'); root.id = 'rapportRoot'; document.body.appendChild(root); }
    root.innerHTML = html;
    document.body.classList.add('rapport-printing');
    await waitImages(root, 6000);
    const done = () => {
      document.body.classList.remove('rapport-printing');
      root.innerHTML = '';
      window.removeEventListener('afterprint', done);
      if (onDone) onDone();
    };
    window.addEventListener('afterprint', done);
    setTimeout(() => window.print(), 120);
  }

  window.FidiRapport = { print: printRapport, buildHTML: buildRapportHTML, modules: listeModules, setExclu };
})();
