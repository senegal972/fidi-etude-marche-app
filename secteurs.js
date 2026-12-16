// ═══════════════════════════════════════════════════════════════════════════
// Secteurs contraints d'un terrain (FidiSecteurs) : contours des zones du PPRN de
// Martinique lus sur le service officiel de la préfecture (mapserv.pprn972.fr, WFS).
// Le service ne rend aucun attribut : on demande donc les contours code par code
// (champ ZonageRegl), dans l'emprise du terrain. Sorties en UTM 20, ramenées en degrés.
// Le potentiel constructible (implantation.js) retire du terrain les secteurs où le
// règlement n'autorise pas la construction, et signale les autres.
// Hors Martinique : aucun contour de zonage de PPR n'est publié à l'échelle nationale.
// ═══════════════════════════════════════════════════════════════════════════
(function (window) {
  'use strict';

  var SERVICE = 'https://mapserv.pprn972.fr/mapserv?map=/var/www/pprn/mapfile/pprn.map';
  // Libellés officiels du service (GetStyles de la couche zone_reglementaire). « retire » = secteur ôté d'office du potentiel :
  // zones rouge et violette (construction non autorisée) et zones orange (construction soumise à un préalable — étude de risque,
  // aménagement global — donc non acquise : « sousConditions », à remettre à la main dans le potentiel si le préalable est levé).
  // Zones jaune et grise : gardées, signalées.
  var CODES_PPRN = [
    { code: '4', nom: 'Zone violette', regle: 'Pas de construction autorisée, avec possibilité d\'expropriation', effet: 'retire', couleur: '#c90cc6' },
    { code: '3', nom: 'Zone rouge', regle: 'Pas de construction autorisée, sauf exceptions précisées au règlement', effet: 'retire', couleur: '#e03131' },
    { code: '2', nom: 'Zone orange', regle: 'Prescriptions et réalisation d\'un aménagement global', effet: 'retire', sousConditions: true, couleur: '#f08c00' },
    { code: '55', nom: 'Zone orange (étude de risque)', regle: 'Prescriptions et réalisation d\'une étude de risque', effet: 'retire', sousConditions: true, couleur: '#f08c00' },
    { code: '88', nom: 'Zone orange (aménagements interdits)', regle: 'Prescriptions et interdiction de certains aménagements', effet: 'retire', sousConditions: true, couleur: '#f08c00' },
    { code: '77', nom: 'Zone orange (après aménagement global)', regle: 'Prescriptions spécifiques suite à aménagement global', effet: 'retire', sousConditions: true, couleur: '#f08c00' },
    { code: '99', nom: 'Zone orange (après aménagement global)', regle: 'Prescriptions spécifiques suite à aménagement global', effet: 'retire', sousConditions: true, couleur: '#f08c00' },
    { code: '1', nom: 'Zone jaune', regle: 'Application de prescriptions particulières', effet: 'prescriptions', couleur: '#e0b400' },
    { code: '22', nom: 'Zone grise', regle: 'Aléas non évalués', effet: 'prescriptions', couleur: '#868e96' }
  ];

  // ─── Calcul (pur, testé) ───
  // UTM (WGS 84) → longitude / latitude. Inverse de FidiCarteAleas.geoVersUtm.
  function utmVersGeo(E, N, zone) {
    var a = 6378137, f = 1 / 298.257223563, k0 = 0.9996, e2 = f * (2 - f), ep2 = e2 / (1 - e2);
    var x = E - 500000, m = N / k0, mu = m / (a * (1 - e2 / 4 - 3 * e2 * e2 / 64 - 5 * e2 * e2 * e2 / 256));
    var e1 = (1 - Math.sqrt(1 - e2)) / (1 + Math.sqrt(1 - e2));
    var p1 = mu + (3 * e1 / 2 - 27 * Math.pow(e1, 3) / 32) * Math.sin(2 * mu) + (21 * e1 * e1 / 16 - 55 * Math.pow(e1, 4) / 32) * Math.sin(4 * mu)
      + (151 * Math.pow(e1, 3) / 96) * Math.sin(6 * mu) + (1097 * Math.pow(e1, 4) / 512) * Math.sin(8 * mu);
    var s = Math.sin(p1), c = Math.cos(p1), t = Math.tan(p1);
    var C1 = ep2 * c * c, T1 = t * t, N1 = a / Math.sqrt(1 - e2 * s * s), R1 = a * (1 - e2) / Math.pow(1 - e2 * s * s, 1.5), D = x / (N1 * k0);
    var lat = p1 - (N1 * t / R1) * (D * D / 2 - (5 + 3 * T1 + 10 * C1 - 4 * C1 * C1 - 9 * ep2) * Math.pow(D, 4) / 24
      + (61 + 90 * T1 + 298 * C1 + 45 * T1 * T1 - 252 * ep2 - 3 * C1 * C1) * Math.pow(D, 6) / 720);
    var lon = (D - (1 + 2 * T1 + C1) * Math.pow(D, 3) / 6 + (5 - 2 * C1 + 28 * T1 - 3 * C1 * C1 + 8 * ep2 + 24 * T1 * T1) * Math.pow(D, 5) / 120) / c;
    return [((zone || 20) * 6 - 183) + lon * 180 / Math.PI, lat * 180 / Math.PI];
  }
  // Réponse GML du service → polygones GeoJSON en degrés. Une réponse d'erreur du service (ExceptionReport) rend null :
  // « aucun contour » et « service en défaut » ne doivent jamais être confondus.
  function lireGml(texte, zone) {
    var t = String(texte || '');
    if (!/FeatureCollection/.test(t) || /ExceptionReport/.test(t)) return null;
    var anneau = function (bloc) {
      var m = /<gml:posList[^>]*>([^<]*)<\/gml:posList>/.exec(bloc); if (!m) return null;
      var n = m[1].trim().split(/\s+/).map(Number), out = [];
      for (var i = 0; i + 1 < n.length; i += 2) { if (!isFinite(n[i]) || !isFinite(n[i + 1])) return null; out.push(utmVersGeo(n[i], n[i + 1], zone)); }
      return out.length >= 3 ? out : null;
    };
    var polys = [], re = /<gml:Polygon[\s\S]*?<\/gml:Polygon>/g, p;
    while ((p = re.exec(t))) {
      var ext = /<gml:exterior>([\s\S]*?)<\/gml:exterior>/.exec(p[0]); if (!ext) continue;
      var e = anneau(ext[1]); if (!e) continue;
      var anneaux = [e], ri = /<gml:interior>([\s\S]*?)<\/gml:interior>/g, q;
      while ((q = ri.exec(p[0]))) { var a = anneau(q[1]); if (a) anneaux.push(a); }
      polys.push(anneaux);
    }
    return polys;
  }
  // Emprise [ouest, sud, est, nord] en degrés de géométries GeoJSON.
  function emprise(geoms) {
    var b = [Infinity, Infinity, -Infinity, -Infinity];
    var voir = function (c) { if (typeof c[0] === 'number') { b[0] = Math.min(b[0], c[0]); b[1] = Math.min(b[1], c[1]); b[2] = Math.max(b[2], c[0]); b[3] = Math.max(b[3], c[1]); } else c.forEach(voir); };
    (geoms || []).forEach(function (g) { if (g && g.coordinates) voir(g.coordinates); });
    return isFinite(b[0]) ? b : null;
  }
  function urlPprn(code, utm) {
    var f = '<Filter><And><BBOX><PropertyName>msGeometry</PropertyName><Box srsName=\'EPSG:32620\'><coordinates>' + utm[0].toFixed(1) + ',' + utm[1].toFixed(1) + ' ' + utm[2].toFixed(1) + ',' + utm[3].toFixed(1) +
      '</coordinates></Box></BBOX><PropertyIsEqualTo><PropertyName>ZonageRegl</PropertyName><Literal>' + code + '</Literal></PropertyIsEqualTo></And></Filter>';
    return SERVICE + '&SERVICE=WFS&VERSION=1.1.0&REQUEST=GetFeature&TYPENAME=zone_reglementaire&FILTER=' + encodeURIComponent(f);
  }
  function enMartinique(b) { return !!b && b[1] > 14.3 && b[3] < 14.95 && b[0] > -61.3 && b[2] < -60.75; }

  var api = { CODES_PPRN: CODES_PPRN, utmVersGeo: utmVersGeo, lireGml: lireGml, emprise: emprise, urlPprn: urlPprn, enMartinique: enMartinique };

  // ─── Lecture (navigateur) ───
  var memoire = {};
  // geoms : contours du terrain (GeoJSON). Rend { etat:'ok'|'partiel'|'echec'|'hors', secteurs:[{ cle, source, nom, regle, effet, couleur, geom }], manquants:[noms] }.
  // « hors » = terrain hors Martinique : aucun contour de PPR disponible.
  api.pprn = function (geoms) {
    var b = emprise(geoms);
    if (!enMartinique(b)) return Promise.resolve({ etat: 'hors', secteurs: [], manquants: [] });
    var versUtm = window.FidiCarteAleas && window.FidiCarteAleas.geoVersUtm;
    if (!versUtm) return Promise.resolve({ etat: 'echec', secteurs: [], manquants: [] });
    var so = versUtm(b[0], b[1], 20), ne = versUtm(b[2], b[3], 20), utm = [so[0] - 5, so[1] - 5, ne[0] + 5, ne[1] + 5];
    var cle = utm.map(function (v) { return Math.round(v); }).join(',');
    if (memoire[cle]) return memoire[cle];
    var lire = function (c, essai) {
      return fetch(urlPprn(c.code, utm)).then(function (r) { return r.ok ? r.text() : null; }).then(function (t) {
        var polys = t == null ? null : lireGml(t, 20);
        if (polys == null) throw new Error('illisible');
        return polys;
      }).catch(function () { return essai ? null : lire(c, 1); });
    };
    var p = Promise.all(CODES_PPRN.map(function (c) { return lire(c, 0); })).then(function (rs) {
      var secteurs = [], manquants = [];
      rs.forEach(function (polys, i) {
        var c = CODES_PPRN[i];
        if (polys == null) { manquants.push(c.nom); return; }
        if (!polys.length) return;
        secteurs.push({ cle: 'pprn-' + c.code, source: 'PPRN', nom: c.nom, regle: c.regle, effet: c.effet, sousConditions: !!c.sousConditions, couleur: c.couleur, geom: { type: 'MultiPolygon', coordinates: polys } });
      });
      var etat = manquants.length === CODES_PPRN.length ? 'echec' : (manquants.length ? 'partiel' : 'ok');
      if (etat !== 'ok') delete memoire[cle];
      return { etat: etat, secteurs: secteurs, manquants: manquants };
    });
    memoire[cle] = p;
    return p;
  };

  window.FidiSecteurs = api;
})(typeof window === 'undefined' ? globalThis : window);
