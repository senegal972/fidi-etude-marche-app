// Carte interactive des aléas (PPRN Martinique) : même carte que « Localisation · Cadastre & Urbanisme » — fonds Plan OSM / Plan IGN /
// Photo aérienne, calques Cadastre et Zonage PLU — avec en plus le zonage réglementaire et les cartes d'aléas du service officiel de la
// préfecture (mapserv.pprn972.fr). Ce service ne rend ses images qu'en UTM 20 Nord : chaque dalle est demandée dans cette projection puis
// recalée sur la carte (transformation affine), sans quoi le zonage serait décalé de quelques mètres par rapport au cadastre.
(function (window, document) {
  'use strict';
  var SERVICE = 'https://mapserv.pprn972.fr/mapserv?map=/var/www/pprn/mapfile/pprn.map';
  // Calques du service (noms exacts de ses couches). Le premier est affiché d'office.
  var COUCHES = [
    { cle: 'zone_reglementaire', nom: 'Zonage réglementaire PPRN', actif: true },
    { cle: 'alea_inondation', nom: 'Aléa inondation' },
    { cle: 'alea_mouvement', nom: 'Aléa mouvement de terrain' },
    { cle: 'alea_submersion2010', nom: 'Aléa submersion marine (2010)' },
    { cle: 'alea_submersion2100', nom: 'Aléa submersion marine (2100)' },
    { cle: 'alea_houle', nom: 'Aléa houle' },
    { cle: 'alea_tsunami', nom: 'Aléa tsunami' },
    { cle: 'alea_liquefaction', nom: 'Aléa liquéfaction' },
    { cle: 'alea_erosion', nom: 'Aléa érosion' },
    { cle: 'alea_faille', nom: 'Aléa faille' },
    { cle: 'alea_seisme', nom: 'Aléa séisme' },
    { cle: 'alea_volcan', nom: 'Aléa volcanique' }
  ];

  // Hors Martinique : service national Géorisques (cartes en projection web, appelées en direct). Seules les couches qui se dessinent
  // à l'échelle d'une parcelle sont proposées. {T} = territoire des cartes d'inondation (FXX, GLP, GUY, MTQ, MYT, REU).
  var GEORISQUES = 'https://www.georisques.gouv.fr/services';
  var COUCHES_GR = [
    { cle: 'SUPGPU', nom: 'Périmètres des PPR (servitudes)', actif: true },
    { cle: 'ALEA_SYNT_01_02MOY_{T}', nom: 'Inondation : débordement de cours d\'eau, aléa moyen', territoires: ['FXX', 'GLP', 'MYT', 'REU'] },
    { cle: 'ALEA_SYNT_03_02MOY_{T}', nom: 'Inondation : submersion marine, aléa moyen', territoires: ['FXX', 'GLP', 'GUY', 'MTQ', 'MYT'] },
    { cle: 'ALEARG', nom: 'Retrait-gonflement des argiles' },
    { cle: 'CAVITE_LOCALISEE', nom: 'Cavités souterraines' },
    { cle: 'MVT_LOCALISE', nom: 'Mouvements de terrain recensés' },
    { cle: 'SSP_CLASSIFICATION_SIS', nom: 'Secteurs d\'information sur les sols' },
    { cle: 'INSTALLATIONS_CLASSEES_SIMPLIFIE', nom: 'Installations classées' },
    { cle: 'CANALISATIONS', nom: 'Canalisations de matières dangereuses' },
    { cle: 'ZONAGE_OLD', nom: 'Débroussaillement (zonage informatif)' }
  ];
  function territoireGr(insee) {
    var c = String(insee || '').slice(0, 3);
    return { '971': 'GLP', '972': 'MTQ', '973': 'GUY', '974': 'REU', '976': 'MYT' }[c] || 'FXX';
  }
  // Couches Géorisques proposées pour une commune (les cartes d'inondation n'existent pas pour tous les territoires).
  function couchesGeorisques(insee) {
    var t = territoireGr(insee);
    return COUCHES_GR.filter(function (c) { return !c.territoires || c.territoires.indexOf(t) >= 0; })
      .map(function (c) { return { cle: c.cle.replace('{T}', t), nom: c.nom, actif: !!c.actif }; });
  }

  // ─── Calcul (pur, testé) ────────────────────────────────────────────────────────────────────────────────────────────────
  var A = 6378137, F = 1 / 298.257223563, E2 = F * (2 - F), EP2 = E2 / (1 - E2), K0 = 0.9996;
  function geoVersUtm(lon, lat, zone) {
    var p = lat * Math.PI / 180, l = (lon - (zone * 6 - 183)) * Math.PI / 180;
    var N = A / Math.sqrt(1 - E2 * Math.pow(Math.sin(p), 2)), T = Math.pow(Math.tan(p), 2), C = EP2 * Math.pow(Math.cos(p), 2), AA = l * Math.cos(p);
    var M = A * ((1 - E2 / 4 - 3 * E2 * E2 / 64 - 5 * Math.pow(E2, 3) / 256) * p - (3 * E2 / 8 + 3 * E2 * E2 / 32 + 45 * Math.pow(E2, 3) / 1024) * Math.sin(2 * p) +
      (15 * E2 * E2 / 256 + 45 * Math.pow(E2, 3) / 1024) * Math.sin(4 * p) - (35 * Math.pow(E2, 3) / 3072) * Math.sin(6 * p));
    var x = K0 * N * (AA + (1 - T + C) * Math.pow(AA, 3) / 6 + (5 - 18 * T + T * T + 72 * C - 58 * EP2) * Math.pow(AA, 5) / 120) + 500000;
    var y = K0 * (M + N * Math.tan(p) * (AA * AA / 2 + (5 - T + 9 * C + 4 * C * C) * Math.pow(AA, 4) / 24 + (61 - 58 * T + T * T + 600 * C - 330 * EP2) * Math.pow(AA, 6) / 720));
    return [x, y];
  }
  // Dalle de la carte → image à demander au service et transformation pour la poser dans la dalle.
  // coins : UTM des coins nord-ouest, nord-est, sud-ouest, sud-est de la dalle ; taille : côté de la dalle en pixels.
  // Rend { bbox:[ouest,sud,est,nord], largeur, hauteur, t:[a,b,c,d,e,f] } ; t est la transformation de dessin (image → dalle).
  function calage(coins, taille) {
    var no = coins[0], ne = coins[1], so = coins[2], se = coins[3];
    var xs = [no[0], ne[0], so[0], se[0]], ys = [no[1], ne[1], so[1], se[1]];
    var ouest = Math.floor(Math.min.apply(null, xs)), est = Math.ceil(Math.max.apply(null, xs)), sud = Math.floor(Math.min.apply(null, ys)), nord = Math.ceil(Math.max.apply(null, ys));
    var cote = Math.max(Math.abs(ne[0] - no[0]), Math.abs(no[1] - so[1])) || 1;
    var largeur = Math.max(8, Math.round(taille * (est - ouest) / cote)), hauteur = Math.max(8, Math.round(taille * (nord - sud) / cote));
    var pasE = (est - ouest) / largeur, pasN = (nord - sud) / hauteur;
    // UTM = no + (ne − no) · px / taille + (so − no) · py / taille ; on inverse cette matrice.
    var m00 = (ne[0] - no[0]) / taille, m01 = (so[0] - no[0]) / taille, m10 = (ne[1] - no[1]) / taille, m11 = (so[1] - no[1]) / taille;
    var det = m00 * m11 - m01 * m10 || 1e-9, i00 = m11 / det, i01 = -m01 / det, i10 = -m10 / det, i11 = m00 / det;
    var dE = ouest - no[0], dN = nord - no[1];
    return { bbox: [ouest, sud, est, nord], largeur: largeur, hauteur: hauteur,
      t: [i00 * pasE, i10 * pasE, -i01 * pasN, -i11 * pasN, i00 * dE + i01 * dN, i10 * dE + i11 * dN] };
  }
  function urlImage(couche, c) {
    return SERVICE + '&SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=' + encodeURIComponent(couche) + '&STYLES=&CRS=EPSG:32620&BBOX=' + c.bbox.join(',') +
      '&WIDTH=' + c.largeur + '&HEIGHT=' + c.hauteur + '&FORMAT=image/png&TRANSPARENT=true';
  }
  function urlLegende(couche, national) {
    return (national ? GEORISQUES + '?' : SERVICE + '&') + 'SERVICE=WMS&VERSION=1.3.0&REQUEST=GetLegendGraphic&LAYER=' + encodeURIComponent(couche) + '&FORMAT=image/png&SLD_VERSION=1.1.0';
  }
  function enMartinique(lat, lon) { return lat >= 14.3 && lat <= 14.95 && lon >= -61.3 && lon <= -60.75; }

  // ─── Vue de l'écran reprise dans un document (pur, testé) ───────────────────────────────────────────────────────────────
  function ech(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  // Phrase qui dit ce que montre la carte imprimée : fond, calques affichés, contours.
  function texteVue(vue) {
    if (!vue) return '';
    var t = 'Carte telle qu\'affichée à l\'écran — fond : ' + (vue.fond || 'Plan IGN');
    if (vue.calques && vue.calques.length) t += ' ; calques : ' + vue.calques.join(', ');
    t += '. Marqueur : point indiqué.';
    if (vue.contours) t += ' Contour rose : parcelle étudiée' + (vue.contours > 1 ? ' ; violet : parcelles ajoutées' : '') + '.';
    return t;
  }
  // Carte, phrase et légendes des calques affichés, pour un document imprimé. o.unite : 'mm' (rapport A4) ou 'px'.
  function htmlVue(vue, o) {
    if (!vue || !vue.image) return '';
    o = o || {};
    var mm = o.unite === 'mm', petit = mm ? '7pt' : '8px', leg = mm ? '62mm' : '230px';
    var h = '<img class="al-vue" src="' + ech(vue.image) + '" alt="Carte des aléas telle qu\'affichée à l\'écran" style="width:100%;max-width:100%;border:1px solid #cdd6e2;border-radius:6px;display:block;">' +
      '<div class="al-vue-texte" style="font-size:' + petit + ';color:#6a7385;margin-top:3px;">' + ech(texteVue(vue)) + '</div>';
    var l = (vue.legendes || []).filter(function (x) { return x && x.url; });
    if (l.length && !o.sansLegende) h += '<div class="al-vue-legendes" style="margin-top:6px;">' + l.map(function (x) {
      return '<div style="display:inline-block;vertical-align:top;margin:0 10px 6px 0;break-inside:avoid;page-break-inside:avoid;">' +
        '<div style="font-size:' + petit + ';font-weight:700;color:#1a3a6e;margin-bottom:2px;">' + ech(x.nom) + '</div>' +
        '<img class="al-vue-legende" src="' + ech(x.url) + '" alt="Légende : ' + ech(x.nom) + '" style="max-width:' + leg + ';height:auto;display:block;"></div>';
    }).join('') + '</div>';
    return h;
  }

  var api = { texteVue: texteVue, htmlVue: htmlVue, COUCHES: COUCHES, COUCHES_GR: COUCHES_GR, couchesGeorisques: couchesGeorisques, territoireGr: territoireGr, geoVersUtm: geoVersUtm, calage: calage, urlImage: urlImage, urlLegende: urlLegende, enMartinique: enMartinique };
  window.FidiCarteAleas = api;
  if (!document) return;

  // ─── Carte ──────────────────────────────────────────────────────────────────────────────────────────────────────────────
  var etat = { carte: null, veille: null, parcelles: null, actifs: {}, fond: 'Plan IGN', autres: {}, vue: null, minuteur: null };
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function wmts(couche, format) {
    return 'https://data.geopf.fr/wmts?SERVICE=WMTS&VERSION=1.0.0&REQUEST=GetTile&LAYER=' + couche + '&STYLE=normal&TILEMATRIXSET=PM&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}&FORMAT=' + (format || 'image/png');
  }
  // Calque d'une couche du service : une image par dalle, recalée.
  function calque(couche) {
    var L = window.L;
    var C = L.GridLayer.extend({
      createTile: function (coords, fini) {
        var taille = this.getTileSize().x, toile = document.createElement('canvas'); toile.width = taille; toile.height = taille;
        var carte = this._map, z = coords.z, x0 = coords.x * taille, y0 = coords.y * taille;
        function utm(px, py) { var ll = carte.unproject([px, py], z); return geoVersUtm(ll.lng, ll.lat, 20); }
        var c = calage([utm(x0, y0), utm(x0 + taille, y0), utm(x0, y0 + taille), utm(x0 + taille, y0 + taille)], taille);
        var img = new Image(), url = urlImage(couche, c), repli = false;
        img.crossOrigin = 'anonymous';   // sans cela la carte ne peut pas être recopiée dans un document
        img.onload = function () {
          try { var g = toile.getContext('2d'); g.setTransform(c.t[0], c.t[1], c.t[2], c.t[3], c.t[4], c.t[5]); g.drawImage(img, 0, 0); } catch (e) {}
          fini(null, toile);
        };
        img.onerror = function () {
          // Service joint en direct impossible (réseau filtré) : un second essai par le relais de l'application.
          if (!repli) { repli = true; img.src = '/api/img-proxy?url=' + encodeURIComponent(url); return; }
          fini(new Error('dalle non lue'), toile);
        };
        img.src = url;
        return toile;
      }
    });
    return new C({ opacity: 0.62, maxZoom: 20, minZoom: 11, attribution: 'PPRN Martinique (préfecture 972)' });
  }
  function couleurZone(t) { try { return window.zoneColor ? window.zoneColor(t) : '#2652a0'; } catch (e) { return '#2652a0'; } }
  function chargerPlu(carte, groupe, tour) {
    var L = window.L;
    if (carte.getZoom() < 13) { groupe.clearLayers(); return; }
    var b = carte.getBounds(), poly = { type: 'Polygon', coordinates: [[[b.getWest(), b.getSouth()], [b.getEast(), b.getSouth()], [b.getEast(), b.getNorth()], [b.getWest(), b.getNorth()], [b.getWest(), b.getSouth()]]] };
    var moi = ++tour.n;
    fetch('https://apicarto.ign.fr/api/gpu/zone-urba?geom=' + encodeURIComponent(JSON.stringify(poly)))
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) {
        if (!j || moi !== tour.n || etat.carte !== carte) return;
        groupe.clearLayers();
        groupe.addLayer(L.geoJSON(j, {
          style: function (f) { var c = couleurZone(f.properties.typezone); return { color: c, weight: 1, fillColor: c, fillOpacity: 0.25 }; },
          onEachFeature: function (f, l) { var p = f.properties || {}; l.bindPopup('<b>Zone ' + esc(p.libelle || p.typezone || '') + '</b>' + (p.libelong ? '<br><small>' + esc(p.libelong) + '</small>' : '')); }
        }));
        planifier();
      }).catch(function () {});
  }
  function legende(boite) {
    if (!boite) return;
    var cles = (etat.couches || []).filter(function (c) { return etat.actifs[c.cle]; });
    boite.innerHTML = cles.length ? cles.map(function (c) {
      return '<figure><figcaption>' + esc(c.nom) + '</figcaption><img src="' + esc(urlLegende(c.cle, etat.national)) + '" alt="Légende : ' + esc(c.nom) + '" loading="lazy"></figure>';
    }).join('') : '';
    Array.prototype.forEach.call(boite.querySelectorAll('img'), function (i) { i.onerror = function () { var f = i.parentNode; if (f && f.parentNode) f.parentNode.removeChild(f); }; });
  }

  // ─── Copie de la carte affichée ─────────────────────────────────────────────────────────────────────────────────────────
  // La carte est redessinée telle qu'elle est à l'écran (même vue, mêmes calques) : dalles des fonds et des calques, contours, marqueur.
  // Rend { image, largeur, hauteur, fond, calques[], legendes[{ nom, url }], contours } ou null (carte masquée, image illisible).
  function capturer(o) {
    var L = window.L, carte = etat.carte; if (!L || !carte) return null;
    o = o || {};
    try {
      var boite = carte.getContainer(), cadre = boite.getBoundingClientRect(), l = Math.round(cadre.width), h = Math.round(cadre.height);
      if (l < 160 || h < 120) return null;
      var k = Math.min(3, Math.max(1, (o.largeur || 1300) / l));
      var toile = document.createElement('canvas'); toile.width = Math.round(l * k); toile.height = Math.round(h * k);
      var g = toile.getContext('2d'); g.fillStyle = '#eef2f7'; g.fillRect(0, 0, toile.width, toile.height); g.scale(k, k);
      // Dalles : fonds puis calques, dans l'ordre d'empilement de la carte.
      var couches = Array.prototype.slice.call(carte.getPane('tilePane').querySelectorAll('.leaflet-layer'));
      couches.sort(function (a, b) { return (parseInt(a.style.zIndex, 10) || 0) - (parseInt(b.style.zIndex, 10) || 0); });
      var dalles = 0;
      couches.forEach(function (c) {
        var op = c.style.opacity === '' ? 1 : Number(c.style.opacity); g.globalAlpha = isFinite(op) ? op : 1;
        Array.prototype.forEach.call(c.querySelectorAll('.leaflet-tile'), function (d) {
          if (d.tagName === 'IMG' && !(d.complete && d.naturalWidth)) return;
          if (!d.classList.contains('leaflet-tile-loaded')) return;
          var r = d.getBoundingClientRect(); if (r.right < cadre.left || r.left > cadre.right || r.bottom < cadre.top || r.top > cadre.bottom) return;
          g.drawImage(d, r.left - cadre.left, r.top - cadre.top, r.width, r.height); dalles++;
        });
      });
      g.globalAlpha = 1;
      if (!dalles) return null;
      // Contours (terrain, zones du PLU).
      function anneaux(ll, ferme) {
        if (!ll.length) return;
        if (Array.isArray(ll[0])) { ll.forEach(function (x) { anneaux(x, ferme); }); return; }
        ll.forEach(function (p, i) { var q = carte.latLngToContainerPoint(p); if (i) g.lineTo(q.x, q.y); else g.moveTo(q.x, q.y); });
        if (ferme) g.closePath();
      }
      var contours = 0;
      carte.eachLayer(function (c) {
        if (!(c instanceof L.Polyline) || !c.getLatLngs) return;
        var st = c.options || {}, ferme = c instanceof L.Polygon;
        g.beginPath(); anneaux(c.getLatLngs(), ferme);
        if (ferme && st.fill !== false && st.fillOpacity) { g.globalAlpha = st.fillOpacity; g.fillStyle = st.fillColor || st.color || '#3388ff'; g.fill('evenodd'); }
        if (st.stroke !== false && st.weight) {
          g.globalAlpha = st.opacity == null ? 1 : st.opacity; g.strokeStyle = st.color || '#3388ff'; g.lineWidth = st.weight; g.lineJoin = 'round';
          g.setLineDash(st.dashArray ? String(st.dashArray).split(/[ ,]+/).map(Number) : []); g.stroke(); g.setLineDash([]);
        }
        g.globalAlpha = 1;
      });
      if (etat.parcelles) contours = etat.parcelles.getLayers().length;
      // Marqueur du point indiqué.
      if (etat.point) {
        var m = carte.latLngToContainerPoint(etat.point);
        g.save(); g.translate(m.x, m.y); g.beginPath(); g.moveTo(0, 0); g.bezierCurveTo(-3, -9, -12, -17, -12, -27); g.arc(0, -27, 12, Math.PI, 0); g.bezierCurveTo(12, -17, 3, -9, 0, 0); g.closePath();
        g.fillStyle = '#2a81cb'; g.fill(); g.lineWidth = 1.5; g.strokeStyle = '#fff'; g.stroke(); g.beginPath(); g.arc(0, -27, 4.5, 0, 2 * Math.PI); g.fillStyle = '#fff'; g.fill(); g.restore();
      }
      // Sources, en bas à droite.
      var src = []; carte.eachLayer(function (c) { var a = c.getAttribution && c.getAttribution(); if (a && src.indexOf(a) < 0) src.push(a); });
      if (src.length) {
        var t = src.join(' · '); g.font = '10px Arial, sans-serif'; var lt = g.measureText(t).width + 10;
        g.fillStyle = 'rgba(255,255,255,.8)'; g.fillRect(l - lt, h - 15, lt, 15); g.fillStyle = '#333'; g.textBaseline = 'middle'; g.fillText(t, l - lt + 5, h - 7);
      }
      var actifs = (etat.couches || []).filter(function (c) { return etat.actifs[c.cle]; });
      var noms = actifs.map(function (c) { return c.nom; }); Object.keys(etat.autres).forEach(function (n) { if (etat.autres[n]) noms.push(n); });
      return { image: toile.toDataURL('image/jpeg', o.qualite || 0.88), largeur: toile.width, hauteur: toile.height, fond: etat.fond, calques: noms, contours: contours,
        legendes: actifs.map(function (c) { return { nom: c.nom, url: urlLegende(c.cle, etat.national) }; }) };
    } catch (e) { return null; }   // image d'un service non recopiable : le document garde l'image fixe
  }
  // Copie gardée à jour : elle sert quand la carte est masquée au moment d'imprimer.
  function planifier() {
    var carte = etat.carte; if (!carte) return;
    clearTimeout(etat.minuteur);
    etat.minuteur = setTimeout(function () { if (etat.carte !== carte) return; var v = capturer(); if (v) etat.vue = v; }, 900);
  }
  // Vue à reprendre dans un document : celle de l'instant si la carte est visible, sinon la dernière gardée.
  function vue(o) { return capturer(o) || ((o && (o.largeur || o.qualite)) ? null : etat.vue) || etat.vue || null; }

  function demonter() {
    clearTimeout(etat.minuteur); etat.vue = null; etat.point = null;
    if (etat.veille) { try { etat.veille.disconnect(); } catch (e) {} etat.veille = null; }
    if (etat.carte) { var c = etat.carte; etat.carte = null; try { c.stop(); c.off(); c.remove(); } catch (e) {} }
    etat.parcelles = null;
  }
  // Contours du terrain : parcelle principale et parcelles ajoutées (mêmes teintes que la carte de l'étude).
  function tracerParcelles(cadrer) {
    var L = window.L, carte = etat.carte; if (!carte) return;
    if (etat.parcelles) { carte.removeLayer(etat.parcelles); etat.parcelles = null; }
    var g = (window.__fidiGpu || {}).parcelleGeom, supp = (window.__extraParcFeatures || []).filter(function (f) { return f && f.geometry; });
    var groupe = L.featureGroup();
    if (g) groupe.addLayer(L.geoJSON({ type: 'Feature', geometry: g, properties: {} }, { interactive: false, style: { color: '#d6336c', weight: 3, fillOpacity: 0 } }));
    if (supp.length) groupe.addLayer(L.geoJSON({ type: 'FeatureCollection', features: supp }, { interactive: false, style: { color: '#8e44ad', weight: 3, fillOpacity: 0, dashArray: '4 3' } }));
    if (!groupe.getLayers().length) return;
    etat.parcelles = groupe.addTo(carte); planifier();
    if (cadrer) { try { carte.fitBounds(groupe.getBounds(), { maxZoom: 18, padding: [50, 50], animate: false }); } catch (e) {} }
  }

  // conteneur : élément qui reçoit la carte ; o : { lat, lon, legende:<élément> }.
  function monter(conteneur, o) {
    var L = window.L; demonter();
    if (!L || !conteneur || !o || o.lat == null || o.lon == null) return null;
    var carte = L.map(conteneur, { scrollWheelZoom: false, zoomAnimation: false, fadeAnimation: false }).setView([o.lat, o.lon], 17);
    etat.carte = carte; etat.actifs = {}; etat.autres = {}; etat.fond = 'Plan IGN'; etat.point = L.latLng(o.lat, o.lon);
    carte.on('layeradd', function (e) { if (e.layer instanceof L.GridLayer) e.layer.on('load', planifier); });
    etat.national = o.source === 'georisques';
    etat.couches = etat.national ? couchesGeorisques(o.insee) : COUCHES;
    function calqueDe(cle) {
      if (!etat.national) return calque(cle);
      return L.tileLayer.wms(GEORISQUES, { layers: cle, format: 'image/png', transparent: true, version: '1.3.0', opacity: 0.62, maxZoom: 20, attribution: 'Géorisques', crossOrigin: 'anonymous' });
    }
    var osm = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '© OpenStreetMap', maxZoom: 19, crossOrigin: 'anonymous' });
    var ign = L.tileLayer(wmts('GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2'), { attribution: '© IGN Géoplateforme', maxZoom: 19, crossOrigin: 'anonymous' });
    var photo = L.tileLayer(wmts('ORTHOIMAGERY.ORTHOPHOTOS', 'image/jpeg'), { attribution: '© IGN Géoplateforme', maxZoom: 20, crossOrigin: 'anonymous' });
    ign.addTo(carte);
    var cadastre = L.tileLayer(wmts('CADASTRALPARCELS.PARCELLAIRE_EXPRESS'), { maxZoom: 20, opacity: 0.9, crossOrigin: 'anonymous' });
    var plu = L.layerGroup(), tour = { n: 0 }, pluActif = false;
    var calques = {}, parCalque = [];
    etat.couches.forEach(function (c) { var k = calqueDe(c.cle); calques[c.nom] = k; parCalque.push({ calque: k, cle: c.cle }); if (c.actif) { k.addTo(carte); etat.actifs[c.cle] = true; } });
    calques['Cadastre'] = cadastre; calques['Zonage PLU (urbanisme)'] = plu;
    L.control.layers({ 'Plan OSM': osm, 'Plan IGN': ign, 'Photo aérienne': photo }, calques, { collapsed: true }).addTo(carte);
    function cleDe(k) { for (var i = 0; i < parCalque.length; i++) if (parCalque[i].calque === k) return parCalque[i].cle; return ''; }
    carte.on('overlayadd', function (e) {
      planifier();
      if (e.layer === plu) { pluActif = true; etat.autres['Zonage PLU'] = true; chargerPlu(carte, plu, tour); return; }
      if (e.layer === cadastre) { etat.autres['Cadastre'] = true; return; }
      var c = cleDe(e.layer); if (c) { etat.actifs[c] = true; legende(o.legende); }
    });
    carte.on('overlayremove', function (e) {
      planifier();
      if (e.layer === plu) { pluActif = false; etat.autres['Zonage PLU'] = false; return; }
      if (e.layer === cadastre) { etat.autres['Cadastre'] = false; return; }
      var c = cleDe(e.layer); if (c) { delete etat.actifs[c]; legende(o.legende); }
    });
    carte.on('moveend', function () { planifier(); if (pluActif) chargerPlu(carte, plu, tour); });
    carte.on('baselayerchange', function (e) { etat.fond = e.name || etat.fond; planifier(); });
    // La molette ne zoome qu'après un clic sur la carte : sinon elle arrête le défilement de la page.
    carte.on('click', function () { carte.scrollWheelZoom.enable(); });
    carte.on('mouseout', function () { carte.scrollWheelZoom.disable(); });
    L.marker([o.lat, o.lon], { interactive: false, keyboard: false }).addTo(carte);
    tracerParcelles(true);
    legende(o.legende);
    // Le bloc peut être monté alors qu'il est replié ou masqué : la carte se recalcule dès qu'il prend sa place.
    if (window.ResizeObserver) { etat.veille = new ResizeObserver(function () { if (etat.carte === carte) { try { carte.invalidateSize({ animate: false }); } catch (e) {} } }); etat.veille.observe(conteneur); }
    setTimeout(function () { if (etat.carte === carte) { try { carte.invalidateSize({ animate: false }); } catch (e) {} } }, 250);
    return carte;
  }

  // Copie du bloc pour un document imprimé : la carte vivante est remplacée par sa copie telle qu'affichée (vue, calques, contours),
  // suivie de la légende des calques ; sans copie possible, par l'image fixe du service.
  function htmlImpression(bloc, image) {
    if (!bloc) return '';
    var copie = bloc.cloneNode(true), zone = copie.querySelector('.al-carte-zone'), v = vue();
    if (zone) {
      if (v) { zone.classList.add('al-vue-zone'); zone.innerHTML = htmlVue(v); }
      else if (image) zone.innerHTML = '<img src="' + esc(image) + '" alt="Zonage réglementaire PPRN" style="width:100%;max-width:240px;border:1px solid #cdd6e2;border-radius:8px;display:block;">';
      else zone.parentNode.removeChild(zone);
    }
    return copie.innerHTML;
  }

  api.monter = monter; api.demonter = demonter; api.parcelles = function () { tracerParcelles(true); }; api.htmlImpression = htmlImpression; api.vue = vue;
})(window, typeof document === 'undefined' ? undefined : document);
