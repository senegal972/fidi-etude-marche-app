/* ============================================================
   FIDI · Avis de valeur — module autonome
   ------------------------------------------------------------
   Récupère les résultats de l'étude de marché (window.__fidiData /
   window.__fidiInputs) pour pré-remplir un avis de valeur
   professionnel, éditable, exportable en PDF (impression) et Word.
   Persistance via localStorage. Aucune dépendance hors Bootstrap.
   Exposé : window.AvisValeur.open()
   ============================================================ */
(function () {
  'use strict';

  // ── Utils ───────────────────────────────────────────────────
  var nf0 = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 });
  function num(v) { var n = parseFloat(String(v).replace(',', '.')); return isFinite(n) ? n : 0; }
  function fmt(n, dec) {
    if (n === '' || n === null || n === undefined || isNaN(Number(n))) return '—';
    return Number(n).toLocaleString('fr-FR', { minimumFractionDigits: dec || 0, maximumFractionDigits: dec || 0 });
  }
  function fmtE(n) { return (n === '' || n === null || n === undefined || isNaN(Number(n))) ? '—' : fmt(n) + ' €'; }
  // Référence affichée : initiales de l'auteur à la place de « FIDI » (nomenclature.js). La clé enregistrée ne change pas.
  function refAff(ref, auteur) { var N = window.FidiNomenclature; return N ? N.afficher(ref, auteur || N.moi()) : String(ref || ''); }
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }
  function formatDateFR(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    return d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
  }
  function getPath(o, path) { return path.split('.').reduce(function (a, k) { return a && a[k]; }, o); }
  function setPath(o, path, v) {
    var ks = path.split('.'), last = ks.pop(), t = o;
    for (var i = 0; i < ks.length; i++) t = t[ks[i]];
    t[last] = v;
  }
  function clone(x) { return JSON.parse(JSON.stringify(x)); }

  // ── Cadastre multi-parcelles ────────────────────────────────
  // Contenance retenue : somme des parcelles en mode multiple, sinon parcelle unique.
  function contenanceTotale(cad) {
    cad = cad || {};
    if (cad.mode === 'multiple' && Array.isArray(cad.parcelles) && cad.parcelles.length) {
      return cad.parcelles.reduce(function (s, p) { return s + num(p.contenance); }, 0);
    }
    return num(cad.contenance);
  }
  function parcellesRefLabel(cad) {
    cad = cad || {};
    if (cad.mode === 'multiple' && Array.isArray(cad.parcelles) && cad.parcelles.length) {
      return cad.parcelles.map(function (p) { return [p.section, p.numero].filter(Boolean).join(' '); }).filter(Boolean).join(' · ');
    }
    return [cad.section, cad.numero].filter(Boolean).join(' ');
  }

  // ── Moteur multi-méthodes v2 (LOT E) ────────────────────────
  // Miroir EXACT de netlify/functions/_avis_calcul.mjs (testé par tests/avis-marigot.test.mjs).
  // Toute modification doit être répercutée dans les deux fichiers.
  var CALC = (function () {
    var DEF = { coutShonM2: 7000, coutAnnexesM2: 1500, vetustePct: 20, gestionSaisonnierePct: 25, vacancePct: 5, poids: { comparaison: 40, solConstruction: 20, capitalisation: 40 } };
    function nn(v) { if (v == null || v === '') return 0; var x = parseFloat(String(v).replace(',', '.')); return isFinite(x) ? x : 0; }
    function arrondi(v) { v = nn(v); return v >= 1e6 ? Math.round(v / 50000) * 50000 : Math.round(v / 1000) * 1000; }
    function tri(o) { o = o || {}; return { bas: nn(o.bas), central: nn(o.central), haut: nn(o.haut) }; }
    function comparaison(input) {
      var shon = nn(input.shon), base = shon > 0 ? shon : nn(input.surfaceHab), pm = tri(input.comparaison);
      return { base: base, baseType: shon > 0 ? 'SHON' : 'habitable', bas: base * pm.bas, central: base * pm.central, haut: base * pm.haut };
    }
    function solConstruction(input) {
      var shon = nn(input.shon), shob = nn(input.shob);
      var cS = input.coutShonM2 != null ? nn(input.coutShonM2) : DEF.coutShonM2;
      var cA = input.coutAnnexesM2 != null ? nn(input.coutAnnexesM2) : DEF.coutAnnexesM2;
      var forfait = nn(input.forfait), vet = (input.vetustePct != null ? nn(input.vetustePct) : DEF.vetustePct) / 100;
      var neuf = shon * cS + Math.max(0, shob - shon) * cA + forfait, dep = neuf * (1 - vet);
      var cf = tri(input.chargeFonciere), prime = tri(input.prime);
      var calc = function (c, p) { return (c + dep) * (1 + p / 100); };
      return { batiNeuf: neuf, batiDeprecie: dep, bas: calc(cf.bas, prime.bas), central: calc(cf.central, prime.central), haut: calc(cf.haut, prime.haut) };
    }
    function revenus(lots) {
      var annuel = 0, sais = 0;
      (lots || []).forEach(function (l) {
        var nb = nn(l.nombre) || 1;
        if (l.mode === 'saisonnier') sais += nb * nn(l.semaines) * nn(l.prixSemaine);
        else annuel += nb * nn(l.loyerMensuel) * 12;
      });
      return { annuel: annuel, saisonnier: sais, brut: annuel + sais };
    }
    function capitalisation(input) {
      var r = revenus(input.lots), ch = input.charges || {};
      var gest = (ch.gestionSaisonnierePct != null ? nn(ch.gestionSaisonnierePct) : DEF.gestionSaisonnierePct) / 100;
      var vac = (ch.vacancePct != null ? nn(ch.vacancePct) : DEF.vacancePct) / 100;
      var charges = gest * r.saisonnier + vac * r.annuel + nn(ch.forfaitCharges);
      var net = r.brut - charges, taux = tri(input.taux);
      var val = function (t) { return t > 0 ? net / (t / 100) : 0; };
      return { revenuBrut: r.brut, revenuAnnuel: r.annuel, revenuSaisonnier: r.saisonnier, charges: charges, revenuNet: net, bas: val(taux.bas), central: val(taux.central), haut: val(taux.haut) };
    }
    function calculerMethodes(input) {
      input = input || {};
      var comp = comparaison(input), sc = solConstruction(input), cap = capitalisation(input);
      var actives = {
        comparaison: input.methodes ? input.methodes.comparaison !== false : true,
        solConstruction: input.methodes ? input.methodes.solConstruction !== false : true,
        capitalisation: input.methodes ? input.methodes.capitalisation !== false : true,
      };
      var p = Object.assign({}, DEF.poids, input.poids || {}), byKey = { comparaison: comp, solConstruction: sc, capitalisation: cap };
      function pond(champ) {
        var s = 0, w = 0;
        Object.keys(actives).forEach(function (k) { if (!actives[k]) return; var wk = nn(p[k]); if (wk <= 0) return; s += wk * byKey[k][champ]; w += wk; });
        return w > 0 ? s / w : 0;
      }
      var bB = pond('bas'), bC = pond('central'), bH = pond('haut');
      return { comparaison: comp, solConstruction: sc, capitalisation: cap, poids: p, actives: actives,
        synthese: { bas: arrondi(bB), central: arrondi(bC), haut: arrondi(bH), brut: { bas: bB, central: bC, haut: bH } } };
    }
    return { calculerMethodes: calculerMethodes, revenus: revenus, arrondi: arrondi, DEF: DEF };
  })();
  window.FidiAvisCalcV2 = CALC;

  // ── Modèle par défaut ───────────────────────────────────────
  // Génère une référence unique FIDI-AV-YYYY-NNN où NNN = max des avis
  // existants (localStorage) + 1. Évite l'écrasement Notion : chaque nouvel
  // avis a sa propre clé, donc son propre enregistrement dans la base.
  function nextAvisRef() {
    var y = new Date().getFullYear();
    var prefix = 'FIDI-AV-' + y + '-';
    var maxN = 0;
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (!k || k.indexOf(AVIS_PREFIX) !== 0) continue;
        var ref = k.slice(AVIS_PREFIX.length);
        if (ref.indexOf(prefix) === 0) {
          var n = parseInt(ref.slice(prefix.length), 10);
          if (n > maxN) maxN = n;
        }
      }
    } catch (e) {}
    var next = String(maxN + 1).padStart(3, '0');
    return prefix + next;
  }

  // Hash déterministe d'une chaîne (djb2) → base36. Sert à la référence stable d'avis.
  function hashStr(s) {
    var h = 5381; s = String(s || '');
    for (var i = 0; i < s.length; i++) { h = ((h << 5) + h + s.charCodeAt(i)) & 0x7fffffff; }
    return (h >>> 0).toString(36);
  }
  // Référence STABLE d'avis pour une étude donnée : même étude → même clé → UN SEUL enregistrement
  // (rechargé et écrasé, pas de prolifération d'avis numérotés).
  function stableRefForEtude(fidi, inputs) {
    var k = etudeKeyOf(fidi, inputs);
    if (!k) return '';
    return 'FIDI-AV-' + hashStr(k).toUpperCase();
  }

  // ── Charte de marque (module « Mise en page », marque.js) ───────────────
  // Enseigne, logo, couleurs et coordonnées de la charte active ; neutre si marque.js est absent.
  function charte() {
    var m = (window.Marque && (window.Marque.document ? window.Marque.document(cleAuteur()) : window.Marque.get())) || null;
    return { enseigne: m ? m.enseigne : '', logo: m ? m.logo : '', coord: (m && m.coordonnees) || {} };
  }
  function nomSociete() { return window.Marque ? window.Marque.nomDoc(cleAuteur()) : ''; }
  // Avis d'un autre compte : il garde l'identité de son auteur (Marque.chargerAuteur, posé par avis-dossiers.js).
  function cleAuteur() { try { return 'avis:' + ((state.data && state.data.metadata && state.data.metadata.ref) || ''); } catch (e) { return 'avis:'; } }
  // Les documents sont écrits avec les teintes de référence puis passés à la charte active.
  function recolor(html, opts) { var o = {}; for (var k in (opts || {})) o[k] = opts[k]; o.contexte = cleAuteur(); return window.Marque ? window.Marque.recolorer(html, o) : html; }

  function defaultData() {
    var y = new Date().getFullYear();
    return {
      metadata: { ref: nextAvisRef(), date: new Date().toISOString().slice(0, 10), lieuEtablissement: '', lieuDit: '',
        nature: 'vente' // 'vente' (défaut) | 'location' — pilote UI et rendu doc
      },
      bien: {
        type: 'Appartement', adresse: '', cp: '', commune: '', immeuble: '', etage: '',
        surfaceCarrez: '', surfaceShob: '', sejour: '', terrasse: '', parking: '',
        regime: 'Copropriété', nbLots: '', nbPieces: '', taxeFonciere: '', statut: 'occupe',
        loyer: '', bailDateDebut: '', bailDuree: '36', prixVente: '',
        refCadastrale: '', zonagePlu: '', // réinjectés depuis l'étude (cadastre + PLU/GPU)
        segment: 'ancien', // 'ancien' | 'neuf' — un comparable de l'autre catégorie n'entre pas dans le calcul
        photos: [] // [{ dataUrl, name, w, h }] max 2 photos compressees
      },
      // ── Cadastre & urbanisme (LOT D + multi-parcelles) ───────────────────
      cadastre: {
        mode: 'simple',   // 'simple' (1 parcelle) | 'multiple' (liste ci-dessous)
        section: '', numero: '', feuille: '', contenance: '',   // contenance = surface terrain (m²) — mode simple
        // Mode multiple : ensemble de parcelles (déjà divisées à réf. propres, OU contiguës de même origine, nues).
        parcelles: [],  // { section, numero, feuille, contenance, origine, nue(bool), zonage, note }
        shobAutorisee: '', shonAutorisee: '',
        zonage: '',
        voieTraversante: false, servitudes: '', voisins: '', droitsResiduels: ''
      },
      // ── Méthodes v2 en fourchette (LOT E) ────────────────────────────────
      methodesV2: {
        actif: false,   // opt-in : n'affecte l'affichage que si activé (rétrocompat)
        baseEval: 'auto', // base d'évaluation : auto | bati (appartement/lot) | terrain | deux
        comparaison: { prixM2Bas: '', prixM2Central: '', prixM2Haut: '' },   // vide → auto (P25/médiane/P75 comparables)
        solConstruction: {
          chargeFonciere: { bas: '', central: '', haut: '' },  // totaux € (vide → médiane comparables terrains × contenance)
          coutShonM2: '', coutAnnexesM2: '', forfait: '', vetustePct: '',  // vide → coûts du profil territoire ; vétusté vide → grille d'état
          prime: { bas: '', central: '', haut: '' }            // % (vide → profil territoire)
        },
        lots: [],   // { libelle, nombre, mode:'annuel'|'saisonnier', loyerMensuel, semaines, prixSemaine }
        charges: { gestionSaisonnierePct: 25, vacancePct: 5, forfaitCharges: '' },
        taux: { bas: '', central: '', haut: '' },  // % (vide → profil territoire)
        poids: { comparaison: 40, solConstruction: 20, capitalisation: 40 }
      },
      // ── Stratégie de prix (LOT F) ────────────────────────────────────────
      strategie: {
        destinataireType: 'particulier', // 'particulier' | 'professionnel' (pilote la décote terrain)
        abattementContenanceOn: true, // applique la grille surfacique (plus le terrain est grand, plus le €/m² baisse)
        abattementAlpha: 0.20,      // exposant α : €/m² décoté = €/m² × (1000/S)^α (plancher 2 €/m²) — resync depuis le zonage de l'étude
        _zoneDecote: '',            // libellé de la zone PLU ayant servi à α/K (informatif)
        promoteurK: 0.62,           // facteur prix opérateur = prix particulier × K — resync depuis le zonage de l'étude
        margeNegoPct: 8.5,          // marge de négociation par défaut — à valider
        prixPresentationManuel: '', // vide → central × (1 + marge), arrondi 50 000 €
        honorairesPct: '', honorairesCharge: 'acquéreur',  // acquéreur | vendeur
        exclureNonRegularise: false,
        // Comparatif acheter dans l'ancien / dans le neuf (vide = valeur calculée)
        comparatif: { neufPrixM2: '', ancienPrixM2: '', travaux: '', fraisNeufPct: '' }
      },
      marche: {
        sources: [{ nom: '', bas: '', moyen: '', haut: '' }],
        moyenneBas: '', moyenneMoyen: '', moyenneHaut: '', evol12m: '', evol3m: '', commentaire: ''
      },
      loyers: [{ type: '', surface: '', loyer: '', secteur: '' }],
      calcul: { tauxCapi: 6.5, decoteOccupation: 10, decoteEtat: '', decoteContraintes: '', valeurOccupeeBasseManuel: '', valeurOccupeeHauteManuel: '' },
      etat: {
        composants: { structure: 0, toiture: 0, facades: 0, electricite: 0, plomberie: 0, cuisinesdb: 0, revetements: 0, chauffage: 0 },
        entretienPct: 0, // terrain : décote d'entretien / remise en état (nettoyage, débroussaillage)
        vetusteManuel: '', commentaire: ''
      },
      loc: { adresse: '', lat: '', lon: '', sismicite: '', radon: '', ppr: '', icpe: '', risquesDetail: '', zonages: '', secteurs: '', permis: '', carteAleas: '', commentaire: '' },
      comparables: [],
      acm: { prixM2Manuel: '' },
      ponderation: { active: false,
        coefTerrasse: 0.3, coefBalcon: 0.5, coefParking: 0.5, coefJardin: 0.1,
        surfBalcon: '', surfParking: '', surfJardin: '' },
      methodes: {
        comparaison:     { on: true,  poids: 50 },
        surfacePonderee: { on: false, poids: 0 },
        capitalisation:  { on: true,  poids: 20 },
        cout:            { on: false, poids: 0, valeurTerrain: '', coutConstructionM2: '', vetustePct: '' }
      },
      // ── Mode Expert (méthodes CEE Saint Joseph) ─────────────────────────
      // Rempli progressivement par l'utilisateur en mode Expert. En mode Simple,
      // les valeurs par défaut de FidiAvisMethodes.defaults suffisent.
      expert: {
        surfaces: [], // [{ label, surface, coef }] — vide → auto-généré depuis bien.surfaceCarrez
        vetusteDetail: {}, // { poste: pct } — vide → défauts (30 %)
        sc: {
          terrain: { surfTotale: '', surfAgrement: '', prixAgrementM2: '', prixResteM2: '', decotePct: 15 },
          construction: { prixNeufM2: 850, anneeEval: new Date().getFullYear() },
          amenagements: ''
        },
        coeffEnv: {
          chargeFoncierePct: 17,
          axes: { emploi: 20, transport: 5, scolarite: 25, equipement: 15, agrement: 12, voisinage: 12 },
          mode: 'moyenne',
          coefManuel: ''
        },
        dcf: {
          horizonAn: 10,
          tauxRevalLoyer: 1.00, tauxRevalCharges: 1.00,
          tauxRemDG: 0.50, tauxActualisation: 5.90, tauxCapitalisationFin: 5.50,
          travauxImmediat: '',
          charges: { taxeFonc: '', pno: '', gestionPct: 8, impayesPct: 5, vacancePct: 5, maintenanceParM2: 8 }
        },
        pond: { sc: 1, dcf: 1, comp: 1 }, // poids relatifs des méthodes retenues
        // Contexte documentaire pro (modèle Saint Joseph — rubriques narratives)
        contexte: {
          requerant: { nom: '', adresse: '', dateVisite: '' },
          environnement: {
            commerces: '', ecoles: '', sante: '', sport: '',
            vie: '', historique: '', ressources: '', sites: '',
          },
          urbanisme: { pluZone: '', pluDate: '', reglementExtrait: '' },
          composition: [], // [{ niveau: 'RDC', pieces: 'séjour, cuisine, 3 chambres...' }]
          amenagementsExt: '',
          horsMission: "Ne sont pas considérés dans la mission : l'examen des titres de propriété ; l'application des baux éventuels ; les conséquences des servitudes qui pourraient être attachées aux immeubles ; les hypothèques pouvant être prises sur le bien ; les parties non visibles (fondations, réseaux enterrés, canalisations encastrées) supposées en état normal.",
        }
      },
      // ── Cadre locatif (utilisé uniquement si metadata.nature === 'location') ──
      locatif: {
        typeBail: 'vide',           // vide | meuble | mobilite | commercial | professionnel
        dureeBail: 36,              // mois (36 vide, 12 meublé, ...)
        loyerHC: '',                // loyer hors charges €/mois retenu
        chargesRecup: '',           // provisions charges récupérables €/mois
        depotGarantie: '',          // €/mois (1 vide, 2 meublé)
        honoraires: '',             // honoraires location HT plafond loi ALUR
        loyerM2Marche: '',          // loyer marché €/m²/mois (comparables)
        tauxCapitalisation: 6.5,    // % pour capitalisation inverse
        zoneTendue: false,          // encadrement loyers applicable ?
        loyerRef: '',               // loyer de référence si zone tendue
        loyerRefMajore: '',         // loyer réf majoré (+20 %)
        dpe: '',                    // A à G
        alertes: {                  // calculs auto
          dpeInterdit: false,       // G interdit 2025, F 2028, E 2034
          decence: true,            // logement décent (surface ≥ 9 m² + hauteur + équipement)
        },
        rendementBrutCible: '',     // rendement brut attendu %
        rendementNetCible: '',      // rendement net (après charges + PNO + TF + vacance)
        commentaire: '',
      },
      atouts: [''],
      vigilances: [''],
      conclusion: { texte: '', potentielBas: '', potentielHaut: '' },
      reserves: "Le présent avis a été établi sur la base des informations communiquées par le mandant et des données publiques de marché. Il n'engage le rédacteur qu'à hauteur d'un avis indicatif. Il ne se substitue ni à une expertise judiciaire, ni à un rapport d'évaluation au sens de la Charte de l'Expertise en Évaluation Immobilière.\n\nLa valeur retenue est susceptible d'évoluer en fonction : (i) d'éventuels diagnostics techniques défavorables (amiante, termites, électricité, DPE, ERP – risques cycloniques et sismiques en Martinique) non encore portés à notre connaissance ; (ii) de l'état réel du locataire en place (régularité des paiements, durée de bail résiduelle, indexation IRL) ; (iii) de l'évolution du marché immobilier local sur les 12 prochains mois.\n\nAucune visite physique du bien n'a été matérialisée par procès-verbal contradictoire ; l'avis repose sur les éléments documentaires transmis.",
      signataire: {
        // Société et coordonnées pré-remplies depuis la charte de marque ; le nom du signataire
        // se saisit une fois puis se mémorise (aucune identité écrite en dur dans le code).
        nom: '',                     // nom de famille
        prenom: '',                  // prénom
        fonction: '',
        email: charte().coord.email || '',
        telephone: charte().coord.telephone || '',
        societe: nomSociete(),
        adresseSociete: charte().coord.adresse || '',
        ville: '',
        codePostal: '',
        region: '',                  // île / région / département
        carteProHoguet: '',          // n° carte pro loi Hoguet + CCI émettrice
        siret: '',                   // SIRET société
        rcs: '',                     // RCS ville d'immatriculation
        logoUrl: '',                 // URL image logo (affichée en-tête)
        headerLibre: '',             // texte libre en-tête (ex : slogan)
        footerLibre: '',             // texte libre bas de page (ex : mentions légales additionnelles)
      }
    };
  }

  // ── Persistance ─────────────────────────────────────────────
  var SIGN_KEY = 'fidi:avis:signataire';           // legacy (profil unique)
  var SIGNS_KEY = 'fidi:avis:signataires';         // multi-profils [{id,label,data}]
  var SIGN_LAST_KEY = 'fidi:avis:signataire:last'; // id du dernier profil chargé
  var AVIS_PREFIX = 'fidi:avis:doc:';
  function loadSignataire() {
    try { var s = localStorage.getItem(SIGN_KEY); return s ? JSON.parse(s) : null; } catch (e) { return null; }
  }
  function saveSignataire(sig) {
    try { localStorage.setItem(SIGN_KEY, JSON.stringify(sig)); return true; } catch (e) { return false; }
  }
  function listSignatures() {
    try {
      var raw = localStorage.getItem(SIGNS_KEY);
      var arr = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(arr)) return [];
      // Migration douce : si aucun profil mais legacy présent, en fabriquer un
      if (arr.length === 0) {
        var leg = loadSignataire();
        if (leg && (leg.nom || leg.societe)) {
          var mig = { id: 'legacy', label: leg.societe || leg.nom || 'Profil par défaut', data: leg };
          arr = [mig];
          try { localStorage.setItem(SIGNS_KEY, JSON.stringify(arr)); } catch (e) {}
        }
      }
      return arr;
    } catch (e) { return []; }
  }
  function writeSignatures(arr) {
    try { localStorage.setItem(SIGNS_KEY, JSON.stringify(arr || [])); return true; } catch (e) { return false; }
  }
  function saveSignatureAs(label, data) {
    var arr = listSignatures();
    var id = 's' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    arr.push({ id: id, label: String(label || 'Sans nom').slice(0, 80), data: JSON.parse(JSON.stringify(data || {})) });
    writeSignatures(arr);
    try { localStorage.setItem(SIGN_LAST_KEY, id); } catch (e) {}
    return id;
  }
  function updateSignature(id, data, newLabel) {
    var arr = listSignatures();
    for (var i = 0; i < arr.length; i++) {
      if (arr[i].id === id) {
        arr[i].data = JSON.parse(JSON.stringify(data || {}));
        if (newLabel) arr[i].label = String(newLabel).slice(0, 80);
        writeSignatures(arr);
        return true;
      }
    }
    return false;
  }
  function deleteSignature(id) {
    var arr = listSignatures().filter(function (x) { return x.id !== id; });
    return writeSignatures(arr);
  }
  function findSignature(id) {
    var arr = listSignatures();
    for (var i = 0; i < arr.length; i++) if (arr[i].id === id) return arr[i];
    return null;
  }
  function currentSignatureId() {
    try { return localStorage.getItem(SIGN_LAST_KEY) || ''; } catch (e) { return ''; }
  }
  function setCurrentSignatureId(id) {
    try { localStorage.setItem(SIGN_LAST_KEY, id || ''); } catch (e) {}
  }

  // ── Taux de capitalisation — auto par région + secteur ────────
  // Baseline observée marché DOM + fourchettes métier CEE.
  // Chaque agent peut surcharger via `state.data.calcul.tauxCapi` (vente)
  // ou `state.data.locatif.tauxCapitalisation` (location).
  var CAPI_TAUX = {
    // DOM
    martinique: { centre: 5.75, peri: 6.25, standard: 6.75, rural: 7.50, difficile: 8.50 },
    guadeloupe: { centre: 5.75, peri: 6.25, standard: 6.75, rural: 7.50, difficile: 8.50 },
    guyane:     { centre: 6.25, peri: 7.00, standard: 7.50, rural: 8.50, difficile: 9.50 },
    reunion:    { centre: 5.50, peri: 6.00, standard: 6.50, rural: 7.50, difficile: 8.50 },
    mayotte:    { centre: 6.50, peri: 7.50, standard: 8.00, rural: 9.00, difficile: 10.00 },
    // Métropole (3 strates par taille de marché)
    metropole_paris: { centre: 3.00, peri: 4.00, standard: 4.50, rural: 5.50, difficile: 6.50 },
    metropole_grand: { centre: 4.00, peri: 4.75, standard: 5.25, rural: 6.00, difficile: 7.00 },
    metropole_moyen: { centre: 5.00, peri: 5.75, standard: 6.25, rural: 7.00, difficile: 8.00 },
    metropole_petit: { centre: 5.75, peri: 6.50, standard: 7.00, rural: 7.75, difficile: 8.75 },
  };
  var CAPI_REGION_LABEL = {
    martinique: 'Martinique', guadeloupe: 'Guadeloupe', guyane: 'Guyane',
    reunion: 'La Réunion', mayotte: 'Mayotte',
    metropole_paris: 'Île-de-France dense', metropole_grand: 'Grande métropole',
    metropole_moyen: 'Ville moyenne', metropole_petit: 'Petite ville / rural',
  };
  var CAPI_TIER_LABEL = {
    centre: 'Centre-ville / chef-lieu', peri: 'Périphérie proche',
    standard: 'Ancien standard / bourgs', rural: 'Rural / éloigné',
    difficile: 'Locatif difficile (vétusté, vacance élevée)',
  };
  // Centres-villes / chefs-lieux par CP (liste extensible)
  var CAPI_CENTRES_CP = {
    '97200': true, '97110': true, '97300': true, '97400': true, '97600': true,
    '75001': true, '75002': true, '75003': true, '75004': true, '75005': true,
    '75006': true, '75007': true, '75008': true, '75009': true, '75010': true,
    '75011': true, '75012': true, '75013': true, '75014': true, '75015': true,
    '75016': true, '75017': true, '75018': true, '75019': true, '75020': true,
    '13001': true, '13002': true, '13006': true,
    '69001': true, '69002': true, '69003': true, '69005': true, '69006': true,
    '31000': true, '33000': true, '34000': true, '35000': true, '44000': true,
    '54000': true, '59000': true, '67000': true, '76000': true,
  };
  // CP périphérie DOM (bagne autour des chefs-lieux)
  var CAPI_PERI_CP = {
    // Martinique — couronne Fort-de-France
    '97232': true, '97233': true, '97234': true, '97231': true, '97224': true,
    '97228': true, '97229': true, '97215': true, '97220': true,
    // Guadeloupe — couronne Pointe-à-Pitre / Basse-Terre
    '97139': true, '97170': true, '97180': true, '97190': true, '97142': true,
    '97120': true, '97122': true,
    // Guyane — couronne Cayenne
    '97354': true, '97355': true, '97356': true, '97351': true,
    // Réunion — couronne Saint-Denis
    '97490': true, '97491': true, '97417': true, '97420': true, '97460': true,
  };
  function detectCapiRegion(cp) {
    var s = String(cp || '').trim();
    if (/^971/.test(s)) return 'guadeloupe';
    if (/^972/.test(s)) return 'martinique';
    if (/^973/.test(s)) return 'guyane';
    if (/^974/.test(s)) return 'reunion';
    if (/^976/.test(s)) return 'mayotte';
    if (/^75/.test(s) || /^92/.test(s) || /^93/.test(s) || /^94/.test(s)) return 'metropole_paris';
    if (/^13[0-9]{3}$/.test(s) || /^69[0-9]{3}$/.test(s) || /^31/.test(s) ||
        /^33/.test(s) || /^59/.test(s) || /^67/.test(s) || /^44/.test(s)) return 'metropole_grand';
    if (!s) return 'metropole_moyen';
    // Départements ruraux typiques
    if (/^(04|05|09|12|15|19|23|43|46|48|55|58|82)/.test(s)) return 'metropole_petit';
    return 'metropole_moyen';
  }
  function detectCapiTier(cp, bien) {
    var s = String(cp || '').trim();
    var etat = String((bien && bien.etat) || '').toLowerCase();
    // État catastrophique → locatif difficile
    if (etat.indexOf('ruine') >= 0 || etat.indexOf('rénover') >= 0 || etat.indexOf('renover') >= 0) return 'difficile';
    if (CAPI_CENTRES_CP[s]) return 'centre';
    if (CAPI_PERI_CP[s]) return 'peri';
    // CP se terminant par 00 ou 10 souvent = chef-lieu → centre par défaut si non listé
    if (/00$/.test(s) && !/^97/.test(s)) return 'standard';
    return 'standard';
  }
  function suggestTauxCapi(bien, forceTier) {
    var cp = (bien && bien.cp) || '';
    var region = detectCapiRegion(cp);
    var tier = forceTier || detectCapiTier(cp, bien);
    var table = CAPI_TAUX[region] || CAPI_TAUX.metropole_moyen;
    var taux = table[tier] != null ? table[tier] : table.standard;
    return {
      taux: taux, region: region, tier: tier,
      regionLabel: CAPI_REGION_LABEL[region] || region,
      tierLabel: CAPI_TIER_LABEL[tier] || tier,
      rationale: 'Auto : ' + (CAPI_REGION_LABEL[region] || region) +
        ' · ' + (CAPI_TIER_LABEL[tier] || tier) +
        ' → ' + taux.toFixed(2) + ' % (fourchette CEE ±0,5 %)',
    };
  }
  // Expose pour usage étude + inspection console
  window.FIDI_TauxCapi = { suggest: suggestTauxCapi, regions: CAPI_REGION_LABEL, tiers: CAPI_TIER_LABEL, table: CAPI_TAUX };

  // ── Base clients (destinataires) — locale + CRM optionnel ─────
  var CLIENTS_KEY = 'fidi:clients';                // [{id,label,nom,adresse,cp,ville,email,telephone,type,notes,source}]
  var CLIENT_LAST_KEY = 'fidi:clients:last';       // id dernier client chargé
  var CRM_ENABLED_KEY = 'fidi:crm:enabled';        // '1' | ''
  var CRM_CACHE_KEY = 'fidi:crm:cache:clients:v2'; // v2 : carnet cloisonné par compte (l'ancien cache, commun à tous, est effacé)
  try { localStorage.removeItem('fidi:crm:cache:clients'); } catch (e) {}    // cache résultats CRM
  function listClients() {
    try {
      var raw = localStorage.getItem(CLIENTS_KEY);
      var arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr : [];
    } catch (e) { return []; }
  }
  function writeClients(arr) {
    try { localStorage.setItem(CLIENTS_KEY, JSON.stringify(arr || [])); return true; } catch (e) { return false; }
  }
  function saveClientAs(client) {
    var arr = listClients();
    var id = 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    var lbl = client.label || client.nom || 'Sans nom';
    arr.push(Object.assign({ id: id, label: String(lbl).slice(0, 80), source: 'local' }, client));
    writeClients(arr);
    try { localStorage.setItem(CLIENT_LAST_KEY, id); } catch (e) {}
    return id;
  }
  function updateClient(id, patch, newLabel) {
    var arr = listClients();
    for (var i = 0; i < arr.length; i++) {
      if (arr[i].id === id) {
        arr[i] = Object.assign({}, arr[i], patch);
        if (newLabel) arr[i].label = String(newLabel).slice(0, 80);
        writeClients(arr);
        return true;
      }
    }
    return false;
  }
  function deleteClient(id) {
    var arr = listClients().filter(function (x) { return x.id !== id; });
    return writeClients(arr);
  }
  function findClient(id) {
    // Cherche dans local ET cache CRM (sinon sélection d'un client CRM échoue)
    var arr = listClientsMerged();
    for (var i = 0; i < arr.length; i++) if (arr[i].id === id) return arr[i];
    return null;
  }
  function isCrmClient(id) { return typeof id === 'string' && id.indexOf('crm:') === 0; }
  function currentClientId() {
    try { return localStorage.getItem(CLIENT_LAST_KEY) || ''; } catch (e) { return ''; }
  }
  function setCurrentClientId(id) {
    try { localStorage.setItem(CLIENT_LAST_KEY, id || ''); } catch (e) {}
  }
  function crmEnabled() {
    try { return localStorage.getItem(CRM_ENABLED_KEY) === '1'; } catch (e) { return false; }
  }
  function setCrmEnabled(on) {
    try { localStorage.setItem(CRM_ENABLED_KEY, on ? '1' : ''); } catch (e) {}
  }
  // Import CRM Notion (best-effort). Callback reçoit un objet {ok, items, configured, hint, error, http}.
  function fetchCrmClients(cb) {
    if (!crmEnabled()) { cb({ ok: false, error: 'CRM désactivé', items: [], configured: false }); return; }
    try {
      fetch('/api/crm-clients', { headers: { 'Accept': 'application/json' }, credentials: 'same-origin' })
        .then(function (r) {
          return r.json().then(function (j) { return { j: j, http: r.status, ok: r.ok }; })
            .catch(function () { return { j: {}, http: r.status, ok: r.ok }; });
        })
        .then(function (res) {
          var j = res.j || {};
          var items = Array.isArray(j.items) ? j.items : [];
          if (res.ok && items.length) {
            try { localStorage.setItem(CRM_CACHE_KEY, JSON.stringify(items)); } catch (e) {}
          }
          cb({
            ok: !!res.ok,
            http: res.http,
            configured: j.configured !== false,
            items: items,
            hint: j.hint || '',
            error: j.error || (res.ok ? '' : 'HTTP ' + res.http),
          });
        })
        .catch(function (e) { cb({ ok: false, error: 'Réseau: ' + (e && e.message || 'inconnu'), items: [], configured: false }); });
    } catch (e) { cb({ ok: false, error: e.message, items: [], configured: false }); }
  }
  // Normalise un nom pour le rapprochement local ↔ CRM (minuscule, sans accents/espaces multiples)
  function normNom(s) {
    return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9]+/g, ' ').trim();
  }
  function listClientsMerged() {
    var local = listClients();
    var crm = [];
    if (crmEnabled()) {
      try {
        var raw = localStorage.getItem(CRM_CACHE_KEY);
        crm = raw ? JSON.parse(raw) : [];
        if (!Array.isArray(crm)) crm = [];
      } catch (e) {}
    }
    // Index CRM par email, téléphone ET nom normalisé (pour compléter les locaux incomplets)
    var crmByEmail = {}, crmByTel = {}, crmByNom = {};
    crm.forEach(function (c) {
      if (c.email) crmByEmail[String(c.email).toLowerCase()] = c;
      if (c.telephone) crmByTel[String(c.telephone).replace(/[^0-9]/g, '')] = c;
      var n = normNom(c.nom || c.label);
      if (n) crmByNom[n] = c;
    });
    // Enrichit chaque client (local ou CRM) : complète les champs vides depuis un homonyme CRM
    function enrich(c) {
      var match = null;
      if (c.email && crmByEmail[String(c.email).toLowerCase()]) match = crmByEmail[String(c.email).toLowerCase()];
      else if (c.telephone && crmByTel[String(c.telephone).replace(/[^0-9]/g, '')]) match = crmByTel[String(c.telephone).replace(/[^0-9]/g, '')];
      else { var n = normNom(c.nom || c.label); if (n && crmByNom[n]) match = crmByNom[n]; }
      if (match) {
        return Object.assign({}, c, {
          email: c.email || match.email || '',
          telephone: c.telephone || match.telephone || '',
          adresse: c.adresse || match.adresse || '',
          ville: c.ville || match.ville || '',
          cp: c.cp || match.cp || '',
        });
      }
      return c;
    }
    var seen = {};
    var out = [];
    local.forEach(function (c) {
      var k = (c.email || c.telephone || c.id || '').toLowerCase();
      seen[k] = true; out.push(enrich(c));
    });
    crm.forEach(function (c) {
      var k = (c.email || c.telephone || c.id || '').toLowerCase();
      if (!seen[k]) out.push(Object.assign({}, c, { source: 'crm' }));
    });
    return out;
  }
  function listSavedAvis() {
    var out = [];
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        // Les clés « …::hist » sont l'historique d'un avis, pas un avis.
        if (k && k.indexOf(AVIS_PREFIX) === 0 && k.indexOf('::') < 0) out.push(k.slice(AVIS_PREFIX.length));
      }
    } catch (e) {}
    // Tri par date (metadata.date) décroissante puis par ref : le plus récent d'abord.
    return out.sort(function (a, b) {
      var da = '', db = '';
      try { da = (JSON.parse(localStorage.getItem(AVIS_PREFIX + a)).metadata || {}).date || ''; } catch (e) {}
      try { db = (JSON.parse(localStorage.getItem(AVIS_PREFIX + b)).metadata || {}).date || ''; } catch (e) {}
      if (da !== db) return da < db ? 1 : -1;   // date desc
      return a < b ? 1 : -1;                    // ref desc
    });
  }

  // Dernier avis sauvegardé correspondant à l'étude courante (même __srcKey) et à la nature demandée.
  // Sans étude chargée (freshKey vide) : dernier avis de cette nature, toutes études confondues.
  function findLatestAvisForEtude(freshKey, nature) {
    var refs = listSavedAvis();   // déjà triés du plus récent au plus ancien
    for (var i = 0; i < refs.length; i++) {
      try {
        var d = JSON.parse(localStorage.getItem(AVIS_PREFIX + refs[i]));
        if (!d) continue;
        var natD = (d.metadata && d.metadata.nature) || 'vente';
        if (nature && natD !== nature) continue;
        if (freshKey && d.__srcKey && d.__srcKey !== freshKey) continue;  // autre étude
        return { ref: refs[i], data: d };
      } catch (e) {}
    }
    return null;
  }

  // ── Pré-remplissage depuis l'étude de marché ────────────────
  function typeFromInput(t) {
    t = String(t || '').toLowerCase();
    if (t === 'maison') return 'Maison';
    if (t === 'appartement') return 'Appartement';
    if (t === 'terrain') return 'Terrain';
    if (t === 'local') return 'Local commercial';
    if (t === 'tous' || t === 'immeuble') return 'Immeuble';
    return 'Appartement';
  }
  // Un type de bien « Terrain … » (à bâtir / agricole / naturel / loisirs).
  function isTerrain(t) { return String(t || '').indexOf('Terrain') === 0; }
  // Nature fine du terrain d'après le zonage PLU (GPU) : à bâtir / agricole / naturel-ONF.
  // NB : AU (à urbaniser) commence par 'A' mais reste constructible → testé AVANT 'A'.
  function terrainNatureFromGpu() {
    var z = String((((window.__fidiGpu || {}).zone) || {}).typezone || '').toUpperCase();
    if (z.indexOf('AU') === 0 || z.charAt(0) === 'U') return 'a-batir';
    if (z.charAt(0) === 'A') return 'agricole';
    if (z.charAt(0) === 'N') return 'naturel';
    return '';
  }
  function evolutionFromDvf(dvfAnnees, typeBien) {
    var tb = String(typeBien || '');
    var field = tb.indexOf('terrain') >= 0 ? 'prix_m2_terrain' : (tb.indexOf('maison') >= 0 ? 'prix_m2_maison' : 'prix_m2_appart');
    var pts = (dvfAnnees || []).filter(function (r) { return r[field]; }).map(function (r) { return [r.annee, Number(r[field])]; });
    if (pts.length < 2) return null;
    pts.sort(function (a, b) { return a[0] - b[0]; });
    var p0 = pts[0][1], pn = pts[pts.length - 1][1];
    if (!p0 || !pn) return null;
    var evol = Math.round(((pn - p0) / p0) * 100);
    return { pct: evol, periode: pts[0][0] + '–' + pts[pts.length - 1][0] };
  }
  function risquesToVigilances(risques, scoreAxes) {
    var out = [];
    if (!risques) risques = {};
    var sismo = risques.sismicite;
    var zone = (sismo && typeof sismo === 'object') ? (sismo.zone || '') : '';
    if (zone) {
      var z = String(zone).replace(/zone/i, '').trim();
      out.push('Zone de sismicité ' + z + ' — application des normes parasismiques (contexte antillais).');
    }
    var radon = risques.radon;
    var cat = (radon && typeof radon === 'object') ? (radon.classe || '') : '';
    if (cat && String(cat).trim() === '3') out.push('Potentiel radon de catégorie 3 (élevé) sur la commune.');
    var syn = Array.isArray(risques.synthese) ? risques.synthese : [];
    if (syn.length) out.push('Risques recensés sur la commune : ' + syn.join(', ') + '.');
    if (scoreAxes && scoreAxes.risques && scoreAxes.risques.detail &&
        scoreAxes.risques.detail.toLowerCase().indexOf('aucun risque') < 0) {
      out.push('Risques naturels : ' + scoreAxes.risques.detail + '.');
    }
    if (scoreAxes && scoreAxes.dpe && scoreAxes.dpe.detail &&
        /énergivore|médiocre|F-G/i.test(scoreAxes.dpe.detail)) {
      out.push('Performance énergétique du secteur : ' + scoreAxes.dpe.detail + '.');
    }
    return out;
  }
  function atoutsFromScore(score) {
    var out = [];
    if (!score) return out;
    if (score.verdict && score.total != null) out.push('Potentiel de marché jugé « ' + score.verdict + ' » (' + score.total + '/100, étude de marché).');
    var ax = score.axes || {};
    if (ax.attractivite && ax.attractivite.detail) out.push(ax.attractivite.detail + '.');
    if (ax.activite && ax.activite.detail) out.push(ax.activite.detail + '.');
    if (ax.tendance && ax.tendance.detail && /hausse/i.test(ax.tendance.detail)) out.push('Tendance des prix : ' + ax.tendance.detail + '.');
    return out;
  }

  // Extraction des risques pour la section Localisation (persistés dans l'avis)
  function extractLocRisques(fidi) {
    var r = (fidi && fidi.risques) || {}, out = { sismicite: '', radon: '', ppr: '', detail: '' };
    var sismo = r.sismicite;
    if (sismo && typeof sismo === 'object' && sismo.zone) {
      out.sismicite = sismo.libelle || ('Zone ' + String(sismo.zone).replace(/zone/i, '').trim());
    }
    var radon = r.radon;
    if (radon && typeof radon === 'object' && radon.classe) out.radon = 'Catégorie ' + String(radon.classe).trim();
    // PPRN / synthèse : liste des risques recensés (gaspar)
    var syn = Array.isArray(r.synthese) ? r.synthese : [];
    if (syn.length) out.ppr = Array.from(new Set(syn)).join(' ; ');
    if (fidi && fidi.score && fidi.score.axes && fidi.score.axes.risques) out.detail = fidi.score.axes.risques.detail || '';
    return out;
  }
  // Carte statique IGN Géoplateforme (sans clé API) centrée sur le bien
  function ignStaticMapUrl(lat, lon) {
    if (!lat || !lon) return '';
    var dLat = 0.010, dLon = 0.015;
    var bbox = (lat - dLat) + ',' + (lon - dLon) + ',' + (lat + dLat) + ',' + (lon + dLon);
    var p = { SERVICE: 'WMS', VERSION: '1.3.0', REQUEST: 'GetMap', LAYERS: 'GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2', STYLES: '', CRS: 'EPSG:4326', BBOX: bbox, WIDTH: 640, HEIGHT: 420, FORMAT: 'image/png' };
    var ign = 'https://data.geopf.fr/wms-r/wms?' + Object.keys(p).map(function (k) { return k + '=' + encodeURIComponent(p[k]); }).join('&');
    // Servi via proxy same-origin pour rester exportable en PDF (html2canvas)
    return '/api/img-proxy?url=' + encodeURIComponent(ign);
  }
  function renderLocalisation(d) {
    var L = d.loc || {};
    var hasGeo = L.lat && L.lon;
    var mapsUrl = hasGeo ? 'https://www.google.com/maps?q=' + L.lat + ',' + L.lon : '';
    var mapImg = hasGeo ? ignStaticMapUrl(num(L.lat), num(L.lon)) : '';
    return head('Localisation & risques', 'Carte du bien, risques naturels et PPRN') +
      (hasGeo
        ? '<div class="av-cartes"><figure class="av-carte"><div class="av-map-wrap"><img class="av-map-img" src="' + esc(mapImg) + '" alt="Carte de localisation (IGN)"/><span class="av-map-pin" title="Bien">📍</span></div><figcaption>Situation du bien (fond IGN)</figcaption></figure>' +
          (L.carteAleas ? '<figure class="av-carte"><div class="av-map-wrap"><img class="av-map-img" src="' + esc(L.carteAleas) + '" alt="Zonage réglementaire du PPRN et cadastre"/>' + (L.carteAleasVue ? '' : '<span class="av-map-pin" title="Bien">📍</span>') + '</div><figcaption>' + (L.carteAleasVue ? 'Carte des aléas telle qu\'affichée dans l\'étude' : 'Zonage réglementaire du PPRN et parcelles cadastrales') + ' <span class="av-prefill-flag">étude</span></figcaption></figure>' : '') + '</div>'
        : '<div class="av-tip" style="padding:.8rem;">Lancez une analyse dans l\'étude (ou renseignez latitude/longitude) pour afficher la carte.</div>') +
      '<div style="display:flex;gap:.4rem;flex-wrap:wrap;margin:.5rem 0;">' +
      (mapsUrl ? '<a class="btn btn-sm btn-outline-primary" href="' + mapsUrl + '" target="_blank" rel="noopener"><i class="bi bi-geo-alt me-1"></i>Voir sur Google Maps</a>' : '') +
      '<a class="btn btn-sm btn-outline-secondary" href="https://www.georisques.gouv.fr/" target="_blank" rel="noopener"><i class="bi bi-shield-exclamation me-1"></i>Géorisques</a>' +
      (hasGeo ? '<button class="btn btn-sm btn-outline-danger" type="button" onclick="avisEnrichirRisques()" title="Interroge Géorisques + ONF + IDG régionale (KaruGéo/GéoMartinique/GéoGuyane) par coordonnées"><i class="bi bi-download me-1"></i>Enrichir depuis Géorisques + IDG</button>' : '') +
      '</div>' +
      '<div class="av-grid-2">' + fld('Adresse', 'loc.adresse', { flag: true }) +
      '<div class="av-grid-2">' + fld('Latitude', 'loc.lat') + fld('Longitude', 'loc.lon') + '</div></div>' +
      '<div class="av-box"><div class="av-box-title">Risques naturels & technologiques</div><div class="av-grid-2">' +
      fld('Sismicité', 'loc.sismicite', { flag: true }) + fld('Radon', 'loc.radon', { flag: true }) +
      fld('PPRN', 'loc.ppr', { flag: true, tip: 'Plan(s) de prévention des risques naturels' }) +
      fld('Synthèse risques', 'loc.risquesDetail', { flag: true }) +
      '</div>' +
      fld('Zones de risque sur le terrain', 'loc.secteurs', { flag: true, ta: true, rows: 2, ajuste: true, tip: 'Secteurs du PPRN qui couvrent le terrain et surface constructible restante (potentiel constructible de l\'étude)' }) +
      fld('Zonages réglementaires', 'loc.zonages', { flag: true, ta: true, rows: 2, ajuste: true, tip: 'Forêt publique, 50 pas géométriques, archéologie, zone agricole (relevé de l\'étude)' }) +
      fld('Permis délivrés sur la parcelle', 'loc.permis', { flag: true, ta: true, rows: 2, ajuste: true, tip: 'Permis et autorisations d\'urbanisme qui citent la parcelle, relevés par l\'étude dans la base nationale Sitadel (depuis 2013). Le relevé arrive quelques secondes après l\'analyse.' }) +
      fld('Installations classées (ICPE)', 'loc.icpe', { flag: true }) +
      '</div>' +
      fld('Commentaire localisation / environnement', 'loc.commentaire', { type: 'textarea', rows: 2 });
  }

  // Clé d'identité de l'étude source : sert à détecter qu'une NOUVELLE étude a été
  // lancée (adresse / type / coordonnées différents) pour re-préremplir l'avis.
  function etudeKeyOf(fidi, inputs) {
    if (!fidi) return '';
    var loc = fidi.localisation || {};
    var addr = (inputs && inputs.adresse) || loc.label || '';
    var type = fidi.type_bien || (inputs && inputs.typeBien) || '';
    return [addr, type, loc.lat, loc.lon].join('|');
  }

  // ── Données de l'étude reprises telles quelles : règlement du PLU et zonage des risques au point ──
  function reglePluEtude() { var r = window.__fidiPluRegle; return r && r.found ? r : null; }
  // Phrase lisible des règles lues dans le règlement (emprise, hauteur, reculs, pleine terre). '' si rien n'a été lu.
  function reglePluTexte(r, zone) {
    if (!r) return '';
    var g = r.regles || {}, m = [];
    var recul = function (x) {
      if (!x) return '';
      var t = [];
      if (x.m != null) t.push(String(x.m).replace('.', ',') + ' m minimum');
      if (x.formule) t.push('H/2');
      if (x.en_limite) t.push('implantation en limite possible selon conditions');
      return t.join(', ');
    };
    if (r.emprise_txt) m.push('emprise au sol ' + r.emprise_txt);
    else if (r.emprise_pct > 0) m.push('emprise au sol ' + r.emprise_pct + ' %');
    if (r.hauteur_txt) m.push('hauteur ' + r.hauteur_txt);
    if (recul(g.recul_voie)) m.push('recul sur voie : ' + recul(g.recul_voie));
    if (recul(g.recul_limites)) m.push('recul sur limites : ' + recul(g.recul_limites));
    if (g.pleine_terre && g.pleine_terre.pct != null) m.push('pleine terre ' + g.pleine_terre.pct + ' %');
    if (!m.length) return '';
    return 'D\'après le règlement du PLU' + (zone ? ' (zone ' + zone + ')' : '') + ', lu par l\'étude de marché : ' + m.join(' ; ') + '. À confirmer sur le règlement en vigueur.';
  }
  // Zonage réglementaire des risques au point étudié (bloc « aléas » de l'étude). '' si l'étude ne l'a pas établi.
  function aleasEtudeTexte() {
    var a = window.__fidiAleas; if (!a || !Array.isArray(a.aleas)) return '';
    if (a.source === 'mq') {
      var l = a.aleas.map(function (x) { return x.label + (x.niveau ? ' (' + x.niveau + ')' : ''); }).filter(Boolean);
      if (!a.reglemente && !l.length) return 'Au point étudié : hors zonage réglementaire du PPRN';
      return 'Au point étudié : ' + (a.zoneCode ? 'zone ' + a.zoneCode + ' du PPRN' : 'zonage réglementaire du PPRN') + (l.length ? ' — ' + l.slice(0, 6).join(', ') : '');
    }
    var pres = a.aleas.filter(function (x) { return x.present; }).map(function (x) { return x.label + (x.precision ? ' (' + x.precision + ')' : ''); });
    return pres.length ? 'Au point étudié : ' + pres.slice(0, 6).join(', ') : '';
  }

  // Parcelles du terrain étudié : la parcelle principale (GPU) puis celles ajoutées dans l'étude (contours lus au cadastre,
  // `__extraParcFeatures`). Une surface ajoutée à la main, sans référence (`__terrainExtra`), devient une ligne sans numéro.
  function parcellesEtude() {
    var gpu = window.__fidiGpu || {}, p = gpu.parcelle || {}, out = [];
    if (Array.isArray(gpu.parcelles) && gpu.parcelles.length > 1) return gpu.parcelles.filter(function (x) { return x && (x.section || x.numero || x.contenance); });
    if (p.section || p.numero || Number(p.contenance) > 0) out.push({ section: p.section || '', numero: p.numero ? String(p.numero) : '', feuille: p.feuille || '', contenance: Number(p.contenance) || 0 });
    var somme = 0;
    (window.__extraParcFeatures || []).forEach(function (f) {
      var pp = (f && f.properties) || {}, c = Math.round(Number(pp.contenance) || 0);
      if (!(pp.section || pp.numero || c)) return;
      somme += c; out.push({ section: pp.section || '', numero: pp.numero ? String(pp.numero) : '', feuille: pp.feuille || '', contenance: c });
    });
    var ajoute = (window.__terrainExtra || []).reduce(function (a, b) { return a + (Number(b) || 0); }, 0);
    if (Math.round(ajoute - somme) > 0) out.push({ section: '', numero: '', feuille: '', contenance: Math.round(ajoute - somme), note: 'Surface ajoutée dans l\'étude, sans référence cadastrale' });
    return out;
  }
  // Potentiel constructible calculé par l'étude (implantation.js) : emprise au sol maximale et surface de plancher.
  function potentielEtude() {
    var r = window.__fidiImplantation; if (!r) return null;
    var emprise = Math.round(Number(r.emprise_max_m2 != null ? r.emprise_max_m2 : r.emprise_m2) || 0), sdp = Math.round(Number(r.sdp) || 0);
    return (emprise > 0 || sdp > 0) ? { emprise: emprise, sdp: sdp, retire: Math.round(Number(r.retire_m2) || 0), restant: Math.round(Number(r.restant_m2) || 0), surface: Math.round(Number(r.surface) || 0) } : null;
  }
  // Champ rempli d'office : remplacé tant que l'utilisateur ne l'a pas modifié (la dernière valeur posée est gardée dans `_auto`).
  function poserAuto(obj, cle, valeur, anciennes) {
    if (!obj || valeur == null || valeur === '') return;
    obj._auto = obj._auto || {};
    var actuel = obj[cle], v = String(valeur);
    var libre = actuel == null || actuel === '' || String(actuel) === String(obj._auto[cle]) || (anciennes || []).some(function (a) { return a != null && String(a) === String(actuel); });
    if (libre) { obj[cle] = v; obj._auto[cle] = v; }
  }
  // Zonages réglementaires relevés par l'étude (forêt publique, 50 pas, archéologie, zone agricole) : une phrase par zonage présent.
  function zonagesEtudeTexte(fidi) {
    var r = fidi && fidi.zonages; if (!r || !r.couvert || !Array.isArray(r.zonages)) return '';
    var Z = window.FidiZonages, t = [];
    r.zonages.forEach(function (z) {
      if (z.etat !== 'present' && z.etat !== 'arrete_carte') return;
      var m = z.surface_m2 ? ' (environ ' + fmt(Math.round(z.surface_m2)) + ' m²)' : '';
      t.push(z.titre + ' : ' + ((Z && Z.ETATS && Z.ETATS[z.etat]) || 'présent') + m + (z.indicatif ? ' — indicatif' : ''));
    });
    var non = r.zonages.filter(function (z) { return z.etat === 'non_releve'; }).map(function (z) { return z.titre; });
    if (non.length) t.push('Non relevé (source indisponible) : ' + non.join(', '));
    return t.join(' ; ');
  }
  // Secteurs de risque qui couvrent le terrain (potentiel constructible de l'étude) : nom, surface, effet.
  function secteursEtudeTexte() {
    var r = window.__fidiImplantation; if (!r || !Array.isArray(r.secteurs) || !r.secteurs.length) return '';
    var t = r.secteurs.filter(function (x) { return x && x.m2 > 0; }).map(function (x) {
      return (x.nom || 'Secteur') + ' : environ ' + fmt(Math.round(x.m2)) + ' m²' + (x.retire ? ' (retiré du terrain constructible)' : ' (constructible sous prescriptions)');
    });
    if (!t.length) return '';
    return 'Sur le terrain' + (r.surface ? ' (' + fmt(Math.round(r.surface)) + ' m²)' : '') + ' — ' + t.join(' ; ') + (r.restant_m2 != null ? '. Terrain constructible restant : environ ' + fmt(Math.round(r.restant_m2)) + ' m²' : '') + '.';
  }

  // Ré-injecte les champs « ÉTUDE » géographiques & cadastraux sur un avis EXISTANT.
  // Appelé par le prefill ET à chaque ouverture (resync), pour que les zones à badge « étude »
  // (localisation & risques, cadastre, droits à bâtir, zonage) reflètent toujours l'étude courante.
  function injectEtudeGeoCadastre(d, fidi, inputs) {
    if (!d || !fidi) return d;
    var loc = fidi.localisation || {};
    var score = fidi.score || {};
    // Localisation & risques
    d.loc = d.loc || {};
    d.loc.adresse = (inputs && inputs.adresse) || loc.label || d.loc.adresse || '';
    if (loc.lat != null) d.loc.lat = String(loc.lat);
    if (loc.lon != null) d.loc.lon = String(loc.lon);
    var lr = extractLocRisques(fidi);
    if (lr.sismicite) d.loc.sismicite = lr.sismicite;
    if (lr.radon) d.loc.radon = lr.radon;
    // Zonage réglementaire des risques au point (carte PPRN de l'étude) : complète la liste des risques de la commune.
    var aleasPoint = aleasEtudeTexte();
    if (lr.ppr || aleasPoint) d.loc.ppr = [lr.ppr, aleasPoint].filter(Boolean).join(' — ');
    if (lr.detail) d.loc.risquesDetail = lr.detail;
    // Carte du zonage des risques avec le cadastre (PPRN de Martinique), zonages réglementaires et secteurs qui couvrent le terrain.
    try {
      var al = window.__fidiAleas || {};
      // Carte telle qu'affichée dans l'étude (vue, calques, contours du terrain) ; à défaut l'image fixe du service, marqueur ajouté.
      var vueAl = null;
      try { vueAl = (window.FidiCarteAleas && window.FidiCarteAleas.vue) ? window.FidiCarteAleas.vue({ largeur: 900, qualite: 0.8 }) : null; } catch (eV) { vueAl = null; }
      if (vueAl && vueAl.image) {
        d.loc.carteAleas = vueAl.image; d.loc.carteAleasVue = true;
        d.loc.carteAleasTexte = window.FidiCarteAleas.texteVue(vueAl); d.loc.carteAleasLegendes = (vueAl.legendes || []).slice(0, 6);
      } else if (al.mapImg && !(d.loc.carteAleasVue && d.loc.carteAleas)) {
        d.loc.carteAleas = String(al.mapImg); d.loc.carteAleasVue = false; d.loc.carteAleasTexte = ''; d.loc.carteAleasLegendes = [];
      }
      poserAuto(d.loc, 'zonages', zonagesEtudeTexte(fidi));
      poserAuto(d.loc, 'secteurs', secteursEtudeTexte());
      // Permis délivrés sur la parcelle (relevé de l'étude, permis-parcelle.js).
      if (window.FidiPermisParcelle && window.FidiPermisParcelle.texteAvis) poserAuto(d.loc, 'permis', window.FidiPermisParcelle.texteAvis(fidi.permis_parcelle));
      var icp = fidi.risques && fidi.risques.icpe, ic = icp == null ? null : (Array.isArray(icp) ? icp.length : (typeof icp === 'object' ? icp.count : icp));
      if (ic != null && ic !== '') poserAuto(d.loc, 'icpe', ic + ' installation' + (Number(ic) > 1 ? 's' : '') + ' classée' + (Number(ic) > 1 ? 's' : '') + ' dans le périmètre de l\'étude');
    } catch (e) {}
    try {
      var estMed = Number((fidi.estimation || {}).valeur_med) || 0;
      if (estMed > 0 && d.bien && !d.bien._prixVerifie && num(d.bien.prixVente) === estMed) { d.bien.prixVente = ''; d.bien._prixRetire = true; }
      if (d.bien) d.bien._prixVerifie = true;
    } catch (e) {}
    // Référence de l'étude de marché dont l'avis est tiré (traçabilité entre les deux documents).
    try { var refEt = typeof window.currentEtudeRef === 'function' ? window.currentEtudeRef() : (typeof currentEtudeRef === 'function' ? currentEtudeRef() : ''); if (refEt) { d.metadata = d.metadata || {}; d.metadata.refEtude = String(refEt); } } catch (e) {}

    // Impact des contraintes sur la valeur retenu par l'étude (contraintes-valeur.js) : repris à chaque ouverture, il suit l'étude.
    try { d.cadastre = d.cadastre || {}; var ce = (fidi.estimation || {}).contraintes; d.cadastre.contraintesEtude = ce && num(ce.perte_pct) > 0 ? JSON.parse(JSON.stringify(ce)) : null; } catch (e) {}

    // Fiche descriptive du bien de l'étude (« Valoriser le bien », valorisation.js) : reprise à chaque ouverture ; elle complète
    // les champs de l'avis restés vides (pièces, terrasse, surface) sans jamais remplacer une saisie.
    try {
      if (d.bien && fidi.fiche_bien) {
        var fb = JSON.parse(JSON.stringify(fidi.fiche_bien)), V0 = window.FidiValorisation;
        d.bien.fiche = fb;
        if (!d.bien.nbPieces && Number(fb.pieces) > 0) d.bien.nbPieces = String(Math.round(Number(fb.pieces)));
        if (!d.bien.terrasse && V0 && V0.surfaceExterieure(fb) > 0) d.bien.terrasse = String(V0.surfaceExterieure(fb));
        if (!d.bien.surfaceCarrez && !isTerrain(d.bien.type) && Number(fb.habitable) > 0) d.bien.surfaceCarrez = String(fb.habitable);
      }
    } catch (e) {}

    // Cadastre / urbanisme (GPU)
    var gpu = window.__fidiGpu || {};
    var parc = gpu.parcelle || {};
    var zoneG = gpu.zone || {};
    var contenance = Number(parc.contenance) || 0;
    if (parc.numero || parc.section) d.bien.refCadastrale = [parc.section, parc.numero].filter(Boolean).join(' ');
    var zonageStr = [zoneG.typezone, zoneG.libelle].filter(Boolean).join(' — ');
    if (zonageStr) d.bien.zonagePlu = zonageStr;

    d.cadastre = d.cadastre || {};
    if (!Array.isArray(d.cadastre.parcelles)) d.cadastre.parcelles = [];
    if (!d.cadastre.mode) d.cadastre.mode = 'simple';
    var gpuParcelles = parcellesEtude();
    var contenanceSeule = contenance;                       // parcelle principale seule (valeurs posées avant la 1.70)
    if (gpuParcelles && gpuParcelles.length > 1) {
      // Les parcelles de l'étude sont reprises ; celles que l'utilisateur a ajoutées à la main dans l'avis sont gardées à la suite.
      var manuelles = (d.cadastre.mode === 'multiple' ? d.cadastre.parcelles : []).filter(function (p) { return p && !/^(Étude|Surface ajoutée dans l'étude)/.test(String(p.note || '')) && !gpuParcelles.some(function (g) { return String(g.section || '') === String(p.section || '') && String(g.numero || '') === String(p.numero || ''); }); });
      var anciennes = {}; (d.cadastre.parcelles || []).forEach(function (p) { anciennes[String(p.section || '') + '|' + String(p.numero || '')] = p; });
      d.cadastre.mode = 'multiple';
      d.cadastre.parcelles = gpuParcelles.map(function (p) {
        var a = anciennes[String(p.section || '') + '|' + String(p.numero || '')] || {};
        return { section: p.section || '', numero: p.numero ? String(p.numero) : '', feuille: p.feuille ? String(p.feuille) : (a.feuille || ''),
          contenance: p.contenance ? String(Math.round(Number(p.contenance))) : '', origine: p.origine || a.origine || '',
          nue: a.nue != null ? a.nue : isTerrain(d.bien.type), zonage: a.zonage || zonageStr, note: p.note || 'Étude' };
      }).concat(manuelles);
    } else {
      if (parc.section && !d.cadastre.section) d.cadastre.section = parc.section;
      if (parc.numero && !d.cadastre.numero) d.cadastre.numero = String(parc.numero);
      if (parc.feuille && !d.cadastre.feuille) d.cadastre.feuille = String(parc.feuille);
      if (contenance > 0 && !num(d.cadastre.contenance)) d.cadastre.contenance = String(Math.round(contenance));
    }
    if (zonageStr) d.cadastre.zonage = zonageStr;
    // Droits à bâtir : 1) valeur fournie par l'étude si présente ; 2) sinon estimation INDICATIVE
    //    SHOB ≈ contenance × emprise médiane de la zone (même gabarit que l'étude, § constructibilité).
    var terrainCad = contenanceTotale(d.cadastre) || contenance;
    var cst = fidi.constructibilite || (fidi.estimation && fidi.estimation.constructibilite) || (zoneG && zoneG.constructibilite) || null;
    var shonEt = cst ? (Number(cst.shon || cst.shon_autorisee || cst.surface_constructible) || 0) : 0;
    var shobEt = cst ? (Number(cst.shob || cst.shob_autorisee || cst.emprise_max) || 0) : 0;
    // Règlement du PLU lu par l'étude : son emprise au sol prime sur l'estimation par la médiane de la zone.
    var regle = reglePluEtude();
    if (!(shobEt > 0) && regle && regle.emprise_pct > 0 && terrainCad > 0) shobEt = Math.round(terrainCad * regle.emprise_pct / 100);
    var txtRegle = reglePluTexte(regle, zoneG.libelle);
    // Texte repris tant que l'utilisateur ne l'a pas réécrit (un texte saisi à la main n'est jamais remplacé).
    if (txtRegle && (!d.cadastre.droitsResiduels || /^D'après le règlement du PLU/.test(d.cadastre.droitsResiduels))) d.cadastre.droitsResiduels = txtRegle;
    if (!(shobEt > 0) && terrainCad > 0) {
      var cp = (loc.postcode) || (d.bien && d.bien.cp) || '';
      var emp = empriseMedianeZone(zoneG.typezone, cp);   // fraction 0..1, 0 si non constructible
      if (emp > 0) shobEt = Math.round(terrainCad * emp);
    }
    // Valeur que l'avis posait avant la 1.70 (parcelle principale seule) : reconnue pour être remplacée par celle du terrain entier.
    var shobAncien = 0;
    if (contenanceSeule > 0 && terrainCad > contenanceSeule) {
      if (regle && regle.emprise_pct > 0) shobAncien = Math.round(contenanceSeule * regle.emprise_pct / 100);
      else { var empA = empriseMedianeZone(zoneG.typezone, (loc.postcode) || (d.bien && d.bien.cp) || ''); if (empA > 0) shobAncien = Math.round(contenanceSeule * empA); }
    }
    // Potentiel constructible de l'étude (reculs, zones de risque retirées, espaces verts) : il prime sur l'estimation par l'emprise.
    var pot = potentielEtude();
    d.cadastre.potentielEtude = pot;
    if (pot && pot.emprise > 0) shobEt = pot.emprise;
    // Surface de plancher : pour un terrain seulement — pour un bien bâti, elle servirait de base à la comparaison à la place de la surface habitable.
    if (pot && pot.sdp > 0 && isTerrain(d.bien.type)) shonEt = pot.sdp;
    if (shonEt > 0) poserAuto(d.cadastre, 'shonAutorisee', Math.round(shonEt));
    if (shobEt > 0) poserAuto(d.cadastre, 'shobAutorisee', Math.round(shobEt), [shobAncien || null]);
    // Terrain multi-parcelles : la surface du bien = contenance TOTALE (somme), pas la 1re parcelle.
    if (isTerrain(d.bien.type)) {
      var _ct = contenanceTotale(d.cadastre);
      if (_ct > 0) d.bien.surfaceCarrez = String(Math.round(_ct));
      // Décote terrain alignée sur les tableaux de l'étude : α (abattement de contenance,
      // fonction de la surface globale) + K (facteur opérateur) dérivés du zonage PLU.
      // Resynchronisés à chaque ouverture de l'avis (champ piloté par l'étude).
      d.strategie = d.strategie || {};
      var _zt = zoneTypeFrom(d);
      var _cpz = (loc.postcode) || (d.bien && d.bien.cp) || '';
      d.strategie.abattementContenanceOn = true;
      d.strategie.abattementAlpha = avisTerrainAlpha(_zt, _cpz);
      d.strategie.promoteurK = avisPromoteurK(_zt, _cpz);
      d.strategie._zoneDecote = _zt ? (_zt + ' — ' + zoneLabelFr(_zt)) : zoneLabelFr('');
    }
    // Vigilances / atouts issus du score (rafraîchis)
    var vig = risquesToVigilances(fidi.risques, score.axes);
    if (vig.length) d.vigilances = vig;
    var at = atoutsFromScore(score);
    if (at.length) d.atouts = at;
    return d;
  }

  // Emprise au sol médiane INDICATIVE par type de zone PLU (miroir du gabarit de l'étude,
  // index.html § constructRules). Retourne une fraction 0..1 ; 0 si non constructible (A/N/inconnu).
  function empriseMedianeZone(typezone, cp) {
    var z = String(typezone || '').toUpperCase();
    var centre = /^(97200|97110|97300|97400|97600)/.test(String(cp || ''));
    if (z.indexOf('AU') === 0) return 0.40;               // 30–50 %
    if (z.charAt(0) === 'U') return centre ? 0.70 : 0.50; // 60–80 % centre, 40–60 % courant
    return 0;                                             // A / N / inconnu : pas d'estimation auto
  }

  // ── Grille de décote terrain alignée sur l'étude de marché ──────────────────
  // Miroir EXACT de index.html (terrainAlpha / promoteurK). α (abattement de
  // contenance, dépend de la surface via (1000/S)^α) et K (facteur opérateur
  // promoteur) sont dérivés du zonage PLU, comme dans les tableaux de l'étude.
  function zoneTypeFrom(d) {
    var z = String((((window.__fidiGpu || {}).zone) || {}).typezone || '').toUpperCase();
    if (z) return z;
    // Avis rouvert hors étude : 1er token du zonage persisté (ex. « UGf1 — … » → « UGF1 »).
    var s = String((d && ((d.cadastre && d.cadastre.zonage) || (d.bien && d.bien.zonagePlu))) || '').trim().toUpperCase();
    return s ? s.split(/[\s—–-]/)[0] : '';
  }
  function avisTerrainAlpha(z, cp) {
    z = String(z || '').toUpperCase();
    if (z.indexOf('AU') === 0) return 0.28;
    if (z.charAt(0) === 'U') return /^(97200|97110|97300|97400)/.test(String(cp || '')) ? 0.15 : 0.22;
    if (z.charAt(0) === 'A' || z.charAt(0) === 'N') return 0.35;
    return 0.25;
  }
  function avisPromoteurK(z, cp) {
    z = String(z || '').toUpperCase();
    if (z.indexOf('AU') === 0) return 0.60;
    if (z.charAt(0) === 'U') return /^(97200|97110|97300|97400)/.test(String(cp || '')) ? 0.70 : 0.65;
    if (z.charAt(0) === 'A' || z.charAt(0) === 'N') return 0.55;
    return 0.62;
  }
  function zoneLabelFr(z) {
    z = String(z || '').toUpperCase();
    if (z.indexOf('AU') === 0) return 'zone à urbaniser (AU)';
    if (z.charAt(0) === 'U') return 'zone urbaine (U)';
    if (z.charAt(0) === 'A') return 'zone agricole (A)';
    if (z.charAt(0) === 'N') return 'zone naturelle (N)';
    return 'zonage non déterminé';
  }

  function buildPrefillFromEtude(fidi, inputs) {
    var d = defaultData();
    var sig = loadSignataire();
    if (sig) d.signataire = Object.assign({}, d.signataire, sig);
    if (!fidi) return d;
    // Référence STABLE liée à l'étude → un seul enregistrement par étude (écrasé, pas de doublon).
    var _sref = stableRefForEtude(fidi, inputs);
    if (_sref) d.metadata.ref = _sref;

    var loc = fidi.localisation || {};
    var est = fidi.estimation || {};
    var score = fidi.score || {};
    var typeBien = (fidi.type_bien || (inputs && inputs.typeBien) || '').toLowerCase();

    d.bien.type = typeFromInput(typeBien);
    // Terrain : précise la nature d'après le zonage PLU (GPU) pour coller aux options
    // harmonisées avec l'étude (à bâtir / agricole / naturel-ONF).
    if (d.bien.type === 'Terrain') {
      var tnat = terrainNatureFromGpu();
      d.bien.type = tnat === 'agricole' ? 'Terrain agricole'
                  : tnat === 'naturel'  ? 'Terrain naturel (ONF)'
                  : 'Terrain à bâtir';
    }
    // Sécurité métier : une parcelle en zone AGRICOLE (A) ou NATURELLE (N) avec une
    // contenance cadastrale ne peut pas être une maison/appartement (valeur foncière
    // au barème de zone). Le zonage prime alors sur le type saisi dans l'étude.
    var _gnat = terrainNatureFromGpu();
    var _cont = Number((((window.__fidiGpu || {}).parcelle) || {}).contenance) || 0;
    if (_cont > 0 && (_gnat === 'agricole' || _gnat === 'naturel') && !isTerrain(d.bien.type)) {
      d.bien.type = _gnat === 'agricole' ? 'Terrain agricole' : 'Terrain naturel (ONF)';
    }
    if (typeBien === 'maison' && !isTerrain(d.bien.type)) d.bien.regime = 'Monopropriété';
    // Adresse : on tente de séparer la voie du code postal/commune
    d.bien.adresse = (inputs && inputs.adresse) || loc.label || '';
    d.bien.cp = loc.postcode || '';
    d.bien.commune = loc.city || '';
    if (inputs && inputs.surface) d.bien.surfaceCarrez = String(inputs.surface);
    else if (fidi.surface) d.bien.surfaceCarrez = String(fidi.surface);

    var prixM2 = est.prix_m2 || null;
    var surf = num(d.bien.surfaceCarrez);
    if (prixM2) {
      var bas = surf > 0 && est.valeur_min ? Math.round(est.valeur_min / surf) : Math.round(prixM2 * 0.85);
      var haut = surf > 0 && est.valeur_max ? Math.round(est.valeur_max / surf) : Math.round(prixM2 * 1.20);
      d.marche.moyenneBas = String(bas);
      d.marche.moyenneMoyen = String(prixM2);
      d.marche.moyenneHaut = String(haut);
    }
    // Le « prix de cession / proposé » reste vide : l'estimation de l'étude n'est pas un prix convenu, et le document
    // l'annonçait comme tel (« le bien est proposé / a été cédé pour un prix de … »). Il se saisit s'il existe.
    // Avis créé depuis une étude : bien libre par défaut (l'occupation, et sa décote, se choisissent à l'accueil).
    d.bien.statut = 'libre';

    // Sources : médiane locale + une ligne par année DVF.
    // IMPORTANT : pour un TERRAIN, on n'affiche QUE le €/m² terrain (prix_m2_terrain) — jamais
    // le €/m² bâti (maison/appart), qui inclut la construction et fausse la lecture (souhait métier).
    var isTer = isTerrain(d.bien.type);
    var sources = [];
    var med = isTer
      ? (fidi.valoris && fidi.valoris.terrain) || null
      : (fidi.valoris && (fidi.valoris[typeBien] || fidi.valoris.tous)) || null;
    if (med && med.prix_median_m2) {
      sources.push({ nom: isTer ? 'DVF — médiane terrains (data.gouv.fr)' : 'DVF — médiane locale (data.gouv.fr)', bas: '', moyen: String(med.prix_median_m2), haut: '' });
    }
    var field = isTer ? 'prix_m2_terrain' : (typeBien.indexOf('maison') >= 0 ? 'prix_m2_maison' : 'prix_m2_appart');
    (fidi.dvf_annees || []).forEach(function (r) {
      if (r[field]) sources.push({ nom: (isTer ? 'DVF terrains ' : 'DVF ') + r.annee, bas: '', moyen: String(r[field]), haut: '' });
    });
    // Terrain sans donnée DVF terrain : on préfère AUCUNE ligne plutôt que des €/m² bâti trompeurs.
    if (sources.length) d.marche.sources = sources;
    else if (isTer) d.marche.sources = [{ nom: 'À compléter — DVF terrains à bâtir (peu de ventes en DOM)', bas: '', moyen: '', haut: '' }];

    var evo = evolutionFromDvf(fidi.dvf_annees, isTer ? 'terrain' : typeBien);
    var tendDetail = score.axes && score.axes.tendance ? score.axes.tendance.detail : '';
    if (evo) d.marche.commentaire = 'Évolution observée ' + (evo.pct >= 0 ? '+' : '') + evo.pct + ' % sur la période ' + evo.periode + (tendDetail ? ' (' + tendDetail + ')' : '') + '.';
    else if (tendDetail) d.marche.commentaire = tendDetail + '.';

    // Localisation, risques, cadastre & urbanisme (helper réutilisé au resync d'ouverture)
    injectEtudeGeoCadastre(d, fidi, inputs);

    // ── Réinjection spécifique TERRAIN (à bâtir / agricole / naturel-ONF) ──
    var gpu = window.__fidiGpu || {};
    var parc = gpu.parcelle || {};
    var zoneG = gpu.zone || {};
    var contenance = Number(parc.contenance) || 0;
    if (isTerrain(d.bien.type)) {
      d.bien.regime = 'Monopropriété';
      var nature = terrainNatureFromGpu();
      // Surface : la contenance cadastrale TOTALE (somme des parcelles en multi-parcelles) prime.
      var contTot = contenanceTotale(d.cadastre) || contenance;
      if (contTot > 0) d.bien.surfaceCarrez = String(Math.round(contTot));
      contenance = contTot;   // le reste du bloc (prix = €/m² × contenance) utilise le total
      if (nature === 'agricole' || nature === 'naturel') {
        // ── AGRICOLE / NATUREL : le marché DVF (constructions) ne s'applique PAS. ──
        // On récupère le €/m² de zone déjà calculé par l'étude (estimation corrigée),
        // sinon on retombe sur le barème DOM/métropole. Les lignes DVF construction
        // sont remplacées par une source unique « barème de zone ».
        var cpT = loc.postcode || '';
        var dom = /^97/.test(String(cpT));
        var pAgri = 0;
        if (fidi.estimation && fidi.estimation.zonage_nature === nature) pAgri = Number(fidi.estimation.prix_m2) || 0;
        if (!(pAgri > 0)) pAgri = (nature === 'agricole') ? (dom ? 2.5 : 1.0) : (dom ? 0.8 : 0.4);
        var r2 = function (x) { return Math.round(x * 100) / 100; };
        d.marche.moyenneMoyen = String(pAgri);
        d.marche.moyenneBas = String(r2(pAgri * 0.85));
        d.marche.moyenneHaut = String(r2(pAgri * 1.20));
        d.marche.sources = [{
          nom: (nature === 'agricole' ? 'Barème terrain agricole (SAFER / marché DOM)' : 'Barème terrain naturel-forestier (ONF / DOM)'),
          bas: '', moyen: String(pAgri), haut: ''
        }];
        d.marche.commentaire = 'Valeur foncière au barème de zone (' + nature + '), terrain non constructible. Les prix DVF au m² (constructions bâties) ne s\'appliquent pas à ce type de bien.';
        d.marche.evol12m = ''; d.marche.evol3m = '';
        if (contenance > 0) {
          d.methodes.cout = Object.assign({}, d.methodes.cout, { valeurTerrain: String(Math.round(pAgri * contenance)) });
        }
      } else {
        // ── TERRAIN À BÂTIR : prix DVF construction (décote de contenance ailleurs). ──
        var estT = (fidi.estimations && fidi.estimations.terrain) || est || {};
        var pM2Terrain = Number(estT.prix_m2) || 0;
        if (pM2Terrain > 0) {
          d.marche.moyenneMoyen = String(Math.round(pM2Terrain));
          d.marche.moyenneBas = String(Math.round(pM2Terrain * 0.85));
          d.marche.moyenneHaut = String(Math.round(pM2Terrain * 1.15));
          if (contenance > 0) {
            d.methodes.cout = Object.assign({}, d.methodes.cout, { valeurTerrain: String(Math.round(pM2Terrain * contenance)) });
          }
        }
      }
      // Trace la nature retenue en vigilance (le foncier n'est ni notaire ni expertisé)
      var natLbl = nature === 'agricole' ? 'Terrain à vocation agricole (zone A) — valeur foncière agricole, pas de constructibilité.'
                 : nature === 'naturel' ? 'Terrain en zone naturelle/forestière (zone N / ONF) — valeur foncière naturelle, inconstructible.'
                 : nature === 'a-batir' ? 'Terrain en zone urbaine/à urbaniser — potentiel constructible (décote de contenance appliquée).'
                 : '';
      if (natLbl) { d.vigilances = (d.vigilances || []); d.vigilances.push(natLbl); }
    }

    // Destinataire : reporte le nom saisi dans l'étude (les coordonnées complètes se
    // chargent depuis la base clients si le destinataire y est mémorisé).
    d.metadata = d.metadata || {};
    // Lieu d'établissement = commune du bien évalué (souhait métier).
    if (loc.city) d.metadata.lieuEtablissement = loc.city;
    var dest = destinataireEtude(inputs);
    if (dest && !d.metadata.client) d.metadata.client = dest;
    // Appariement du destinataire à un client mémorisé (local OU cache CRM) pour
    // compléter les coordonnées. Tolérant : accents, casse, espaces multiples et
    // suffixe numérique de dédoublonnage (« Dupont 2 »). Ne remplit que les champs
    // vides — ne JAMAIS écraser une coordonnée déjà saisie.
    var who = String(d.metadata.client || dest || '').trim();
    if (who) {
      try {
        var dn = normNom(who);
        var dnBase = dn.replace(/\s+\d+$/, '');               // retire « …2 » de dédoublonnage
        var list = listClientsMerged() || [];
        function _pick(pred) { for (var i = 0; i < list.length; i++) { if (pred(list[i])) return list[i]; } return null; }
        var match =
          _pick(function (c) { var n = normNom(c.nom || c.label); return n && (n === dn || n === dnBase); }) ||
          _pick(function (c) { var n = normNom(c.nom || c.label); return n && dnBase && (n.indexOf(dnBase) === 0 || dnBase.indexOf(n) === 0); }) ||
          _pick(function (c) { var n = normNom(c.label || c.nom); return n && dnBase && n.indexOf(dnBase) >= 0; });
        if (match) {
          if (!d.metadata.adresseClient && match.adresse) d.metadata.adresseClient = match.adresse;
          if (!d.metadata.emailClient && match.email) d.metadata.emailClient = match.email;
          if (!d.metadata.telephoneClient && match.telephone) d.metadata.telephoneClient = match.telephone;
          if (match.type) { d.strategie = d.strategie || {}; d.strategie.destinataireType = (String(match.type).toLowerCase().indexOf('pro') >= 0 ? 'professionnel' : 'particulier'); }
        }
      } catch (e) {}
    }
    // Empreinte de l'étude source (détection de changement → re-préremplissage)
    d.__srcKey = etudeKeyOf(fidi, inputs);

    return d;
  }

  // ── Calculs ─────────────────────────────────────────────────
  function median(a) {
    if (!a.length) return 0;
    var s = a.slice().sort(function (x, y) { return x - y; });
    var m = Math.floor(s.length / 2);
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  }
  // ── Neuf / ancien ───────────────────────────────────────────
  // Un logement neuf et un logement ancien ne se vendent pas au même prix : un comparable de
  // l'autre segment que le bien évalué est montré mais n'entre pas dans le €/m² retenu.
  function segmentBien(data) { return (data.bien && data.bien.segment) === 'neuf' ? 'neuf' : 'ancien'; }
  function segmentComparable(cp) {
    if (cp.segment === 'neuf' || cp.segment === 'ancien') return cp.segment;
    if (cp.etat === 'Neuf') return 'neuf';
    // Les ventes DVF de l'étude sont des mutations « Vente » (les ventes sur plan, VEFA, sont exclues).
    if (cp.nature === 'vendu' && cp.source === 'DVF') return 'ancien';
    return '';
  }
  // La distinction ne s'applique qu'à la vente d'un bien bâti.
  function segmentApplicable(data) {
    return !isTerrain((data.bien || {}).type) && ((data.metadata || {}).nature || 'vente') !== 'location';
  }
  function comparableEcarte(data, cp) {
    if (!segmentApplicable(data)) return false;
    var s = segmentComparable(cp);
    return !!s && s !== segmentBien(data);
  }
  // Comparables exploitables (cochés « inclus », surface et prix renseignés), avec leur €/m².
  function comparablesDetail(data) {
    var out = [];
    (data.comparables || []).forEach(function (cp) {
      if (cp.inclus === false) return;
      var su = num(cp.surface), pr = num(cp.prix);
      if (!(su > 0 && pr > 0)) return;
      out.push({ cp: cp, surface: su, prix: pr, m2: pr / su, m2Adj: (pr / su) * (1 + num(cp.ajustementPct) / 100),
        segment: segmentComparable(cp), vendu: cp.nature === 'vendu', ecarte: comparableEcarte(data, cp) });
    });
    return out;
  }

  // Statistiques ACM : €/m² ajustés des comparables inclus
  function acmStats(data) {
    var arr = [];
    (data.comparables || []).forEach(function (cp) {
      if (cp.inclus === false || comparableEcarte(data, cp)) return;
      var su = num(cp.surface), pr = num(cp.prix);
      if (su > 0 && pr > 0) arr.push((pr / su) * (1 + num(cp.ajustementPct) / 100));
    });
    var mean = arr.length ? arr.reduce(function (a, b) { return a + b; }, 0) / arr.length : 0;
    return { count: arr.length, median: arr.length ? Math.round(median(arr)) : 0, mean: Math.round(mean) };
  }
  // €/m² ACM retenu : override manuel > médiane comparables > moyenne de l'étude (fallback)
  function acmRetenuM2(data) {
    if (data.acm && data.acm.prixM2Manuel) return num(data.acm.prixM2Manuel);
    var st = acmStats(data);
    if (st.count) return st.median;
    return num(data.marche.moyenneMoyen);
  }
  function surfacePonderee(data) {
    var b = data.bien, po = data.ponderation || {};
    return num(b.surfaceCarrez)
      + num(b.terrasse) * num(po.coefTerrasse)
      + num(po.surfBalcon) * num(po.coefBalcon)
      + num(po.surfParking) * num(po.coefParking)
      + num(po.surfJardin) * num(po.coefJardin);
  }

  // Contraintes du terrain (zones de risque retirées du potentiel constructible, servitudes…) : décote reprise de l'étude de marché
  // (`estimation.contraintes`, contraintes-valeur.js) tant que le champ « Décote de contraintes » est vide ; une saisie prime, 0 l'annule.
  function contraintesAvis(data) {
    var c = (data && data.calcul) || {}, e = (data && data.cadastre && data.cadastre.contraintesEtude) || null;
    var saisie = c.decoteContraintes !== '' && c.decoteContraintes != null;
    var pct = saisie ? num(c.decoteContraintes) : (e ? num(e.perte_pct) : 0);
    pct = Math.max(0, Math.min(95, Math.round(pct * 10) / 10));
    return { pct: pct, saisie: saisie, etude: e };
  }
  // Phrase de détail (écran et document) : d'où vient la décote de contraintes.
  function contraintesTexte(data) {
    var K = contraintesAvis(data), e = K.etude, t = [];
    if (!(K.pct > 0)) return '';
    var p = function (x) { return String(Math.round(num(x) * 10) / 10).replace('.', ',') + ' %'; };
    if (e && num(e.retire_m2) > 0) t.push('environ ' + fmt(Math.round(num(e.retire_m2))) + ' m² sur ' + fmt(Math.round(num(e.surface))) + ' m² retirés du potentiel constructible' +
      ((e.secteurs || []).length ? ' (' + e.secteurs.join(', ') + ')' : '') + ', la partie non constructible gardant ' + p(e.residuelPct) + ' de sa valeur' + (num(e.partTerrainPct) < 100 ? ', le terrain comptant pour ' + p(e.partTerrainPct) + ' de la valeur du bien' : ''));
    if (e) (e.autres || []).forEach(function (a) { if (a && a.nom) t.push(a.nom + ' (−' + p(a.pct) + ')'); });
    var origine = e ? (K.saisie && Math.abs(K.pct - num(e.perte_pct)) > 0.05 ? 'L\'étude de marché retenait −' + p(e.perte_pct) + ' ; l\'avis retient −' + p(K.pct) + '. ' : 'Décote reprise de l\'étude de marché. ') : 'Décote fixée par l\'auteur de l\'avis. ';
    return origine + (t.length ? 'Détail : ' + t.join(' ; ') + '. ' : '') + 'Pourcentage indicatif, sans barème officiel, à confirmer par des ventes comparables.';
  }

  // Grand terrain : le prix au m² de référence (parcelle d'environ 1 000 m²) baisse avec la surface — prix × (1000 / S)^α, plancher 2 €/m² —
  // puis × K pour un acquéreur professionnel. Même règle que les tableaux de l'étude ; partagée par « Valeur vénale retenue » et la fourchette.
  function abattementTerrain(data) {
    var b = data.bien || {}, st = data.strategie || {}, S = contenanceTotale(data.cadastre) || num(b.surfaceCarrez);
    var estTer = isTerrain(b.type);
    var on = estTer && S > 0 && String(st.abattementContenanceOn) !== 'false';
    var alpha = num(st.abattementAlpha) || 0.20;
    var K = (estTer && st.destinataireType === 'professionnel') ? (num(st.promoteurK) || 0.62) : 1;
    return { on: on, alpha: alpha, K: K, surface: S,
      brut: function (p) { return (on && p > 0) ? Math.max(2, p * Math.pow(1000 / S, alpha)) : p; },
      prix: function (p) { return ((on && p > 0) ? Math.max(2, p * Math.pow(1000 / S, alpha)) : p) * K; } };
  }

  function compute(data) {
    var b = data.bien, m = data.marche, c = data.calcul, M = data.methodes || {};
    var s = num(b.surfaceCarrez), p = num(b.prixVente), loyer = num(b.loyer);
    var taux = num(c.tauxCapi), decote = num(c.decoteOccupation);
    var occ = b.statut === 'occupe';

    var prixM2 = s > 0 && p > 0 ? p / s : 0;
    var rendementBrut = p > 0 && loyer > 0 ? (loyer * 12 / p) * 100 : 0;

    // Référence étude (comparaison brute, conservée pour affichage)
    var AB0 = abattementTerrain(data);                       // terrain : prix au m² ramené à la taille du terrain, comme dans l'étude
    var vlBas = Math.round(s * AB0.prix(num(m.moyenneBas)));
    var vlMoy = Math.round(s * AB0.prix(num(m.moyenneMoyen)));
    var vlHaut = Math.round(s * AB0.prix(num(m.moyenneHaut)));

    // ── Méthodes ──
    var acmRef = acmRetenuM2(data), AB = abattementTerrain(data);
    var acm = (AB.on || AB.K !== 1) ? Math.round(AB.prix(acmRef)) : acmRef;   // terrain : prix au m² ramené à la taille du terrain
    var stats = acmStats(data);
    var sPond = surfacePonderee(data);
    var valComparaison = acm > 0 && s > 0 ? Math.round(acm * s / 1000) * 1000 : 0;
    var valSurfPond = acm > 0 && sPond > 0 ? Math.round(acm * sPond / 1000) * 1000 : 0;
    var valeurCapi = loyer > 0 && taux > 0 ? Math.round((loyer * 12 / (taux / 100)) / 500) * 500 : 0;
    // Vétusté / état → décote d'état (auto depuis la grille, override via calcul.decoteEtat)
    var vetuste = vetusteGlobale(data);
    var decoteEtat = (c.decoteEtat !== '' && c.decoteEtat != null) ? num(c.decoteEtat) : vetuste;
    var cout = M.cout || {};
    var vetCout = num(cout.vetustePct) || vetuste; // la méthode coût utilise la vétusté si non saisie
    var valCout = (num(cout.coutConstructionM2) > 0 && s > 0)
      ? Math.round((num(cout.valeurTerrain) + num(cout.coutConstructionM2) * s * (1 - vetCout / 100)) / 1000) * 1000
      : 0;

    var methodes = [
      { key: 'comparaison', label: 'Comparaison directe (ACM)', on: !!(M.comparaison && M.comparaison.on), poids: num(M.comparaison && M.comparaison.poids), val: valComparaison },
      { key: 'surfacePonderee', label: 'Surface pondérée', on: !!(M.surfacePonderee && M.surfacePonderee.on), poids: num(M.surfacePonderee && M.surfacePonderee.poids), val: valSurfPond },
      { key: 'capitalisation', label: 'Capitalisation du revenu', on: !!(M.capitalisation && M.capitalisation.on), poids: num(M.capitalisation && M.capitalisation.poids), val: valeurCapi },
      { key: 'cout', label: 'Coût (sol + construction)', on: !!(M.cout && M.cout.on), poids: num(M.cout && M.cout.poids), val: valCout }
    ];
    // Formule en clair et, quand la méthode ne peut pas être calculée, ce qui manque (affichés dans « Valeur vénale retenue »).
    var uS = isTerrain(b.type) ? 'm² de terrain' : 'm²';
    var srcAcm = (data.acm && data.acm.prixM2Manuel) ? 'prix saisi' : (stats.count ? 'médiane de ' + stats.count + ' comparable' + (stats.count > 1 ? 's' : '') : 'prix moyen du marché (étude)');
    var F = {
      comparaison: { f: valComparaison ? (acm !== acmRef
          ? fmt(Math.round(acmRef)) + ' €/m² (' + srcAcm + ') ramené à ' + fmt(Math.round(acm)) + ' €/m² pour un terrain de ' + fmt(s) + ' m²' + (AB.K !== 1 ? ' et un acquéreur professionnel' : '') + ' × ' + fmt(s) + ' ' + uS
          : fmt(Math.round(acm)) + ' €/m² (' + srcAcm + ') × ' + fmt(s) + ' ' + uS) : '', m: !(s > 0) ? 'surface du bien à renseigner (rubrique « Le bien »)' : 'aucun prix au m² : ajoutez des comparables ou saisissez le prix ci-dessous' },
      surfacePonderee: { f: valSurfPond ? fmt(Math.round(acm)) + ' €/m² × ' + fmt(Math.round(sPond * 10) / 10) + ' m² pondérés (surface + annexes × coefficient)' : '', m: !(acm > 0) ? 'aucun prix au m²' : 'surface du bien à renseigner' },
      capitalisation: { f: valeurCapi ? fmt(loyer) + ' € de loyer × 12 mois ÷ ' + String(taux).replace('.', ',') + ' %' : '', m: !(loyer > 0) ? 'loyer mensuel à renseigner (rubrique « Le bien »)' : 'taux de capitalisation à renseigner' },
      cout: { f: valCout ? fmtE(num(cout.valeurTerrain)) + ' de terrain + ' + fmt(num(cout.coutConstructionM2)) + ' €/m² × ' + fmt(s) + ' m² − ' + vetCout + ' % de vétusté' : '', m: !(s > 0) ? 'surface du bien à renseigner' : 'coût de construction au m² à renseigner ci-dessous' }
    };
    methodes.forEach(function (e) { e.formule = F[e.key].f; e.manque = e.val > 0 ? '' : F[e.key].m; });
    var wsum = 0, vsum = 0;
    methodes.forEach(function (e) {
      e.actif = e.on && e.val > 0 && e.poids > 0;
      if (e.actif) { wsum += e.poids; vsum += e.val * e.poids; }
    });
    methodes.forEach(function (e) { e.contribution = e.actif ? Math.round(e.val * e.poids / wsum) : 0; e.part = e.actif ? Math.round(e.poids / wsum * 100) : 0; });
    var valPonderee = wsum > 0 ? Math.round((vsum / wsum) / 1000) * 1000 : 0;

    // Valeur retenue (fourchette) — pondérée, décote d'état puis d'occupation, override manuel conservé
    var central = valPonderee || vlMoy;
    var centralEtat = Math.round(central * (1 - decoteEtat / 100));
    var decoteContr = contraintesAvis(data).pct;
    var centralContr = Math.round(centralEtat * (1 - decoteContr / 100));
    var centralFinal = occ ? centralContr * (1 - decote / 100) : centralContr;
    var autoBas = Math.round(centralFinal * 0.95 / 1000) * 1000;
    var autoHaut = Math.round(centralFinal * 1.05 / 1000) * 1000;
    var voccBas = c.valeurOccupeeBasseManuel ? num(c.valeurOccupeeBasseManuel) : autoBas;
    var voccHaut = c.valeurOccupeeHauteManuel ? num(c.valeurOccupeeHauteManuel) : autoHaut;

    return {
      prixM2: prixM2, rendementBrut: rendementBrut, valeurCapi: valeurCapi,
      vlBas: vlBas, vlMoy: vlMoy, vlHaut: vlHaut,
      acmM2: acm, acmRefM2: acmRef, acmMedian: stats.median, acmMean: stats.mean, acmCount: stats.count,
      surfacePond: sPond, valComparaison: valComparaison, valSurfPond: valSurfPond, valCout: valCout,
      methodes: methodes, valPonderee: valPonderee,
      vetuste: vetuste, decoteEtat: decoteEtat, centralEtat: centralEtat, decoteContr: decoteContr, centralContr: centralContr,
      central: central, centralFinal: Math.round(centralFinal), repliMarche: !valPonderee && vlMoy > 0, autoBas: autoBas, autoHaut: autoHaut,
      bornesSaisies: !!(c.valeurOccupeeBasseManuel || c.valeurOccupeeHauteManuel),
      voccBas: voccBas, voccHaut: voccHaut
    };
  }

  // ── État ────────────────────────────────────────────────────
  // mode : 'simple' (défaut, formulaire allégé) ou 'expert' (méthodes CEE complètes)
  var state = { data: null, section: 'metadata', preview: true, modal: null, built: false,
                mode: (function(){ try { return localStorage.getItem('fidi:avis:mode') || 'simple'; } catch(e){ return 'simple'; } })() };

  // Nature courante (vente ou location) — pilote UI et rendu doc
  function natureCourante() {
    return (state.data && state.data.metadata && state.data.metadata.nature) || 'vente';
  }

  // Sections visibles selon le mode + la nature
  // Filtre visibilité : chaque section n'apparaît que si pertinente pour la
  // nature courante (vente vs location) et le mode (simple vs expert).
  // Directive Qwen : matrice stricte, pas de mélange des rubriques.
  function visibleSections() {
    var nat = natureCourante();
    var isVente = nat === 'vente', isLoc = nat === 'location';
    var isExpert = state.mode === 'expert';
    var out = [];
    var i = 1;
    function add(id, label) { out.push({ id: id, label: (i++) + '. ' + label }); }

    // Communes
    add('metadata',     'Référence');
    add('bien',         isLoc ? 'Le bien (mis en location)' : 'Le bien');
    add('cadastre',     'Cadastre & urbanisme');
    add('etat',         'État & vétusté');
    add('localisation', 'Localisation & risques');

    // Marché — vente OU location (contenu différent, libellé différent)
    add('marche',       isLoc ? 'Marché locatif local' : 'Marché immobilier local');

    // Comparables — libellé différent
    add('comparables',  isLoc ? 'Comparables loyers' : 'Comparables ventes (ACM)');

    // Loyers section :
    // - En VENTE : reste "Loyers" (bien occupé, rendement pour info)
    // - En LOCATION : masquée (redondant avec Comparables loyers)
    if (isVente) add('loyers', 'Loyers de référence');

    // Valeur : rebranding
    add('calcul',       isLoc ? 'Valeur locative retenue' : 'Valeur vénale retenue');

    // Fourchette multi-méthodes (LOT E) — vente uniquement
    if (isVente) add('methodesv2', 'Fourchette multi-méthodes');
    // Stratégie de prix & coût acquéreur (LOT F) — vente uniquement
    if (isVente) add('strategie', 'Stratégie & coût acquéreur');

    // Cadre locatif : LOCATION uniquement (rubrique dédiée)
    if (isLoc) add('locatif', 'Cadre locatif & obligations');

    // Communes finales
    add('swot',       'Atouts & vigilance');
    add('conclusion', 'Conclusion');
    add('reserves',   'Réserves & limites');
    add('signature',  'Signataire');

    // Expert : méthodes CEE uniquement en VENTE (Sol+Construction, DCF, coeff env)
    if (isExpert && isVente) add('methodes', 'Méthodes CEE (Sol+Construction, DCF, pondération)');

    return out;
  }

  // ── Avancement de l'avis : ce qui reste à compléter, rubrique par rubrique ───────────────────
  // Renvoie la liste des éléments essentiels encore vides d'une rubrique ([] = complète ; null = rien d'exigé).
  function manquesRubrique(id) {
    var d = state.data; if (!d) return null;
    var vide = function (v) { return v == null || String(v).trim() === ''; };
    var m = [], md = d.metadata || {}, b = d.bien || {}, cad = d.cadastre || {};
    var loc = natureCourante() === 'location';
    if (id === 'metadata') {
      if (vide(md.client) && !md.sansDestinataire) m.push('le destinataire');
      if (vide(md.date)) m.push('la date');
      if (vide(md.lieuEtablissement)) m.push('le lieu d\'établissement');
    } else if (id === 'bien') {
      if (vide(b.type)) m.push('le type de bien');
      if (vide(b.adresse)) m.push('l\'adresse');
      if (vide(b.commune)) m.push('la commune');
      if (!(num(b.surfaceCarrez) > 0)) m.push('la surface');
    } else if (id === 'cadastre') {
      var parcelles = Array.isArray(cad.parcelles) ? cad.parcelles.filter(function (x) { return x && (x.section || x.numero); }) : [];
      if (vide(cad.section) && vide(cad.numero) && !parcelles.length) m.push('la référence cadastrale');
      if (!(contenanceTotale(cad) > 0)) m.push('la contenance');
    } else if (id === 'localisation') {
      if (vide((d.loc || {}).adresse)) m.push('l\'adresse de localisation');
    } else if (id === 'marche') {
      var mar = d.marche || {}, src = (mar.sources || []).filter(function (x) { return x && num(x.moyen) > 0; });
      if (!(num(mar.moyenneMoyen) > 0) && !src.length) m.push('un prix de marché au m²');
    } else if (id === 'comparables') {
      var n = (d.comparables || []).filter(function (x) { return x && (num(x.prix) > 0 || num(x.prixM2) > 0 || num(x.loyer) > 0); }).length;
      if (n < 3) m.push('au moins 3 comparables (' + n + ' saisi' + (n > 1 ? 's' : '') + ')');
    } else if (id === 'loyers') {
      if (!loc) return null;
      var lo = (d.loyers || []).filter(function (x) { return x && num(x.loyer) > 0; }).length;
      if (!lo && !(num((d.locatif || {}).loyerHC) > 0)) m.push('un loyer de référence');
    } else if (id === 'calcul') {
      // Valeur retenue et stratégie de prix doivent concorder : sinon le document affiche deux valeurs.
      if (loc) return null;
      try { var F = syntheseFinale(d); if (!F.coherent && F.retenue.central > 0) m.push('un écart de ' + fmt(Math.abs(Math.round(F.ecartPct))) + ' % entre la valeur retenue et la stratégie de prix'); } catch (e) { return null; }
    } else if (id === 'conclusion') {
      if (vide((d.conclusion || {}).texte)) m.push('le texte de conclusion');
    } else if (id === 'signature') {
      if (vide((d.signataire || {}).nom)) m.push('le nom du signataire');
    } else return null;
    return m;
  }
  // Marque les onglets, la liste du téléphone et la barre d'avancement.
  function majAvancement() {
    if (!state.data) return;
    var secs = visibleSections(), total = 0, faites = 0, reste = [];
    secs.forEach(function (sec) {
      var m = manquesRubrique(sec.id);
      var tab = document.querySelector('#avisModal .av-tab[data-sec="' + sec.id + '"]');
      var opt = document.querySelector('#avSecSelect option[value="' + sec.id + '"]');
      var marque = m === null ? '' : (m.length ? '●' : '✓');
      if (tab) {
        tab.classList.toggle('av-tab-ok', m !== null && !m.length); tab.classList.toggle('av-tab-manque', !!(m && m.length));
        tab.title = m && m.length ? 'À compléter : ' + m.join(', ') : (m ? 'Rubrique complète' : '');
      }
      if (opt) opt.textContent = sec.label + (marque ? '  ' + marque : '');
      if (m === null) return;
      total++; if (!m.length) faites++; else reste.push({ id: sec.id, label: sec.label, manque: m });
    });
    var barre = document.getElementById('avAvancement'); if (!barre) return;
    var pct = total ? Math.round(faites / total * 100) : 100;
    var ouvert = barre.getAttribute('data-ouvert') === '1' && reste.length;
    barre.innerHTML = '<div class="av-av-ligne"><span class="av-av-jauge" aria-hidden="true"><i style="width:' + pct + '%"></i></span>' +
      '<span class="av-av-texte">' + (reste.length ? '<b>' + faites + ' / ' + total + '</b> rubriques complètes' : '<b>Avis complet</b> — prêt à être édité') + '</span>' +
      (reste.length ? '<button type="button" class="av-av-bouton" data-av-reste aria-expanded="' + (ouvert ? 'true' : 'false') + '">' + (ouvert ? 'Masquer' : 'Voir ce qui reste') + '</button>' : '') + '</div>' +
      (ouvert ? '<ul class="av-av-liste">' + reste.map(function (r) {
        return '<li><button type="button" data-av-aller="' + r.id + '">' + esc(r.label) + '</button><span>' + esc(r.manque.join(', ')) + '</span></li>';
      }).join('') + '</ul>' : '');
  }
  var avancementTimer = null;
  function planifierAvancement() { clearTimeout(avancementTimer); avancementTimer = setTimeout(majAvancement, 250); }
  try {
    document.addEventListener('click', function (e) {
      var t = e.target.closest ? e.target.closest('#avAvancement [data-av-reste], #avAvancement [data-av-aller]') : null; if (!t) return;
      var barre = document.getElementById('avAvancement');
      if (t.hasAttribute('data-av-reste')) { barre.setAttribute('data-ouvert', barre.getAttribute('data-ouvert') === '1' ? '0' : '1'); majAvancement(); }
      else { barre.setAttribute('data-ouvert', '0'); showSection(t.getAttribute('data-av-aller')); }
    });
  } catch (e) {}

  // Re-rend la barre d'onglets (appelé après bascule de mode)
  function renderTabs() {
    var wrap = document.querySelector('#avisModal .av-tabs');
    if (!wrap) return;
    wrap.innerHTML = visibleSections().map(function (s) {
      return '<button class="av-tab' + (s.id === state.section ? ' active' : '') + '" data-sec="' + s.id + '">' + esc(s.label) + '</button>';
    }).join('');
    majNavMobile();
  }
  // Téléphone : les onglets (15 rubriques) sont remplacés par une liste et deux flèches.
  function estMobile() { try { return window.matchMedia('(max-width: 768px)').matches; } catch (e) { return false; } }
  function navMobileHTML() {
    return '<button type="button" class="av-nav-fleche" data-action="prev" aria-label="Rubrique précédente"><i class="bi bi-chevron-left"></i></button>' +
      '<select id="avSecSelect" aria-label="Rubrique de l\'avis">' + visibleSections().map(function (s) {
        return '<option value="' + s.id + '"' + (s.id === state.section ? ' selected' : '') + '>' + esc(s.label) + '</option>';
      }).join('') + '</select>' +
      '<button type="button" class="av-nav-fleche" data-action="next" aria-label="Rubrique suivante"><i class="bi bi-chevron-right"></i></button>';
  }
  function majNavMobile() {
    var nav = document.querySelector('#avisModal .av-nav-mobile');
    if (nav) nav.innerHTML = navMobileHTML();
  }
  // Fenêtre redimensionnée ou téléphone tourné : le libellé du bouton suit.
  try { window.addEventListener('resize', function () { majBoutonApercu(); }); } catch (e) {}
  // Bouton « Aperçu » : sur téléphone l'aperçu remplace la saisie, le bouton sert alors à y revenir.
  function majBoutonApercu() {
    var b = document.querySelector('#avisModal [data-action="toggle-preview"]');
    if (!b) return;
    var retour = state.preview && estMobile();
    b.innerHTML = retour ? '<i class="bi bi-pencil me-1"></i>Saisie' : '<i class="bi bi-eye me-1"></i>Aperçu';
    b.classList.toggle('active', !!state.preview);
  }

  // Rétrocompat : garantit la présence des blocs "expert" et "locatif"
  // sur les études anciennes chargées depuis localStorage ou Notion.
  function ensureExpertBlock(d) {
    if (!d) return d;
    var def = defaultData();
    if (!d.expert) d.expert = def.expert;
    if (!d.locatif) d.locatif = def.locatif;
    if (!d.cadastre) d.cadastre = def.cadastre;
    else Object.keys(def.cadastre).forEach(function (k) { if (d.cadastre[k] == null) d.cadastre[k] = def.cadastre[k]; });
    if (!Array.isArray(d.cadastre.parcelles)) d.cadastre.parcelles = [];
    if (!d.cadastre.mode) d.cadastre.mode = 'simple';
    if (!d.methodesV2) d.methodesV2 = def.methodesV2;
    if (!d.strategie) d.strategie = def.strategie;
    if (!d.strategie.comparatif) d.strategie.comparatif = def.strategie.comparatif;
    if (d.bien && d.bien.segment !== 'neuf') d.bien.segment = 'ancien';
    // Migration : l'ancien loyer unique (bien.loyer) devient un lot unique si aucun lot défini.
    if (d.methodesV2 && (!d.methodesV2.lots || !d.methodesV2.lots.length) && d.bien && num(d.bien.loyer) > 0) {
      d.methodesV2.lots = [{ libelle: 'Bien loué', nombre: 1, mode: 'annuel', loyerMensuel: num(d.bien.loyer), semaines: '', prixSemaine: '' }];
    }
    if (!d.metadata) d.metadata = def.metadata;
    if (!d.metadata.nature) d.metadata.nature = 'vente';
    if (d.bien && !Array.isArray(d.bien.photos)) d.bien.photos = [];
    // Rétrocompat signataire enrichi (champs ville/région/logo/carte pro etc.)
    if (d.signataire) {
      var sdef = def.signataire;
      Object.keys(sdef).forEach(function (k) { if (d.signataire[k] == null) d.signataire[k] = sdef[k]; });
      // Rétrocompat nom/prénom : ancien champ "nom" contenait "Prénom Nom" en un seul bloc.
      if (d.signataire.prenom == null || d.signataire.prenom === '') {
        var full = String(d.signataire.nom || '').trim();
        if (full.indexOf(' ') > 0) {
          var parts = full.split(/\s+/);
          d.signataire.prenom = parts.shift();      // 1er mot = prénom
          d.signataire.nom = parts.join(' ');       // reste = nom
        }
      }
    }
    return d;
  }

  var SECTIONS = [
    { id: 'metadata', label: '1. Référence' },
    { id: 'bien', label: '2. Le bien' },
    { id: 'cadastre', label: '2b. Cadastre & urbanisme' },
    { id: 'etat', label: '3. État & vétusté' },
    { id: 'localisation', label: '4. Localisation & risques' },
    { id: 'marche', label: '5. Marché' },
    { id: 'comparables', label: '6. Comparables (ACM)' },
    { id: 'loyers', label: '7. Loyers' },
    { id: 'calcul', label: '8. Valeur' },
    { id: 'swot', label: '9. Atouts & vigilance' },
    { id: 'conclusion', label: '10. Conclusion' },
    { id: 'reserves', label: '11. Réserves' },
    { id: 'signature', label: '12. Signataire' }
  ];

  var PORTAILS = ['Leboncoin', 'SeLoger', 'Bien’ici', 'Logic-Immo', 'PAP', 'Figaro Immo', 'DVF', 'Autre'];
  var ETATS = ['', 'Neuf', 'Excellent', 'Bon', 'À rafraîchir', 'À rénover'];
  var VET_COMPOSANTS = [
    { key: 'structure', label: 'Structure / gros œuvre', poids: 25 },
    { key: 'toiture', label: 'Toiture / étanchéité', poids: 15 },
    { key: 'facades', label: 'Façades & menuiseries ext.', poids: 15 },
    { key: 'electricite', label: 'Électricité', poids: 10 },
    { key: 'plomberie', label: 'Plomberie / sanitaires', poids: 10 },
    { key: 'cuisinesdb', label: 'Cuisine / salle de bains', poids: 10 },
    { key: 'revetements', label: 'Revêtements sols & murs', poids: 10 },
    { key: 'chauffage', label: 'Chauffage / climatisation', poids: 5 }
  ];
  var VET_NIVEAUX = [
    { label: 'Neuf', v: 0 }, { label: 'Bon', v: 10 }, { label: 'Moyen', v: 25 },
    { label: 'À rénover', v: 50 }, { label: 'Vétuste / HS', v: 80 }
  ];
  // Terrain : la « décote d'état » n'est pas une vétusté de bâti mais un coût de
  // remise en état (débroussaillage, évacuation, nettoyage) selon l'entretien.
  var TERRAIN_ENTRETIEN = [
    { label: 'Parcelle entretenue / propre', v: 0 },
    { label: 'Enherbée — débroussaillage léger', v: 3 },
    { label: 'Friche / encombrée — nettoyage à prévoir', v: 8 },
    { label: 'Fortement encombrée / dépôt à évacuer', v: 15 }
  ];
  function vetusteGlobale(data) {
    if (data.etat && data.etat.vetusteManuel !== '' && data.etat.vetusteManuel != null) return num(data.etat.vetusteManuel);
    // Terrain : décote = entretien de la parcelle (pas de grille de vétusté bâti)
    if (data.bien && isTerrain(data.bien.type)) return num(data.etat && data.etat.entretienPct);
    var co = (data.etat && data.etat.composants) || {};
    var s = 0; VET_COMPOSANTS.forEach(function (c) { s += c.poids * num(co[c.key]); });
    return Math.round(s / 100);
  }
  function comparableTemplate(over) {
    return Object.assign({
      nature: 'annonce', source: 'Leboncoin', type: '', secteur: '', surface: '', prix: '',
      date: '', etat: '', etage: '', exposition: '', annexes: '', lien: '', ajustementPct: '', inclus: true, note: ''
    }, over || {});
  }

  // ── Champs réutilisables ────────────────────────────────────
  function fld(label, path, opts) {
    opts = opts || {};
    var type = opts.type || 'text';
    if (opts.ta) type = 'textarea';
    var raw = getPath(state.data, path);
    var v = esc(raw == null ? '' : raw);
    var attrs = 'data-p="' + path + '"' + (opts.step ? ' step="' + opts.step + '"' : '') + (opts.ph ? ' placeholder="' + esc(opts.ph) + '"' : '');
    var input;
    if (type === 'textarea') input = '<textarea rows="' + (opts.rows || 3) + '"' + (opts.ajuste ? ' class="av-ajuste"' : '') + ' ' + attrs + '>' + v + '</textarea>';
    else if (type === 'select') {
      input = '<select ' + attrs + '>' + opts.options.map(function (o) {
        return '<option' + (String(o) === String(getPath(state.data, path)) ? ' selected' : '') + '>' + esc(o) + '</option>';
      }).join('') + '</select>';
    } else if (type === 'checkbox') {
      input = '<label class="d-inline-flex align-items-center gap-1"><input type="checkbox"' + (raw ? ' checked' : '') + ' ' + attrs + '/> <span class="small text-muted">(oui/non)</span></label>';
    } else input = '<input type="' + type + '" value="' + v + '" ' + attrs + '/>';
    return '<div class="av-field"><label>' + esc(label) + (opts.flag ? '<span class="av-prefill-flag">étude</span>' : '') + '</label>' + input +
      (opts.tip ? '<div class="av-tip">' + esc(opts.tip) + '</div>' : '') + '</div>';
  }

  function fldRaw(path, value, type, step) {
    return '<input type="' + (type || 'text') + '"' + (step ? ' step="' + step + '"' : '') +
      ' value="' + esc(value == null ? '' : value) + '" data-p="' + path + '"/>';
  }

  function renderSection(id) {
    var d = state.data, b = d.bien;
    if (id === 'metadata') {
      var _cli = listClientsMerged();
      var _cur = currentClientId();
      var _crmOn = crmEnabled();
      var _cliOpts = '<option value="">— Nouveau destinataire (aucun profil) —</option>' +
        _cli.map(function (c) {
          var lbl = (c.label || c.nom || '(sans nom)').replace(/"/g, '&quot;');
          var src = c.source === 'crm' ? ' [CRM]' : '';
          var sel = c.id === _cur ? ' selected' : '';
          return '<option value="' + c.id + '"' + sel + '>' + lbl + src + '</option>';
        }).join('');
      return head('Référence et destinataire', "Identifiants administratifs de l'avis + coordonnées client. Les destinataires peuvent être mémorisés pour réutilisation.") +
        (d.metadata.refEtude ? '<div class="av-tip" style="margin-bottom:.6rem;"><i class="bi bi-link-45deg"></i> Avis établi à partir de l\'étude de marché <b>' + esc(refAff(d.metadata.refEtude, d.metadata.auteur)) + '</b> : bien, cadastre, zonage, risques et marché en sont repris.</div>' : '') +
        fld('Référence interne', 'metadata.ref', { tip: 'Clé du dossier, à ne pas modifier. À l\'écran et sur le document, « FIDI » est remplacé par les initiales de l\'auteur.' }) +
        '<div class="av-grid-3">' + fld("Date d'établissement", 'metadata.date', { type: 'date' }) +
        fld("Lieu d'établissement (ville du bien)", 'metadata.lieuEtablissement', { flag: true, tip: 'Doit correspondre à la commune du bien évalué' }) +
        fld('Lieu-dit', 'metadata.lieuDit', { flag: true, ph: 'ex : Quartier Morne Vert' }) + '</div>' +

        '<div class="av-sec-head" style="margin-top:1rem;"><h5 style="font-size:1rem;">Base de destinataires (clients)</h5></div>' +
        '<div class="d-flex flex-wrap gap-2 align-items-end mb-2">' +
          '<div style="flex:1; min-width:240px;">' +
            '<label class="form-label small mb-1">Sélectionner un client mémorisé (tapez pour filtrer)</label>' +
            '<input type="search" class="form-control form-control-sm mb-1" placeholder="🔍 Rechercher (nom, email, société…)" data-action="filter-client" oninput="(function(inp){var s=(inp.value||\'\').toLowerCase().trim();var sel=inp.parentNode.querySelector(\'select[data-action=pick-client]\');if(!sel)return;Array.prototype.forEach.call(sel.options,function(o){if(!o.value){o.hidden=false;return;}o.hidden=s && o.textContent.toLowerCase().indexOf(s)<0;});})(this)"/>' +
            '<select class="form-select form-select-sm" data-action="pick-client" size="6" style="min-height:auto;">' + _cliOpts + '</select>' +
          '</div>' +
          '<button class="btn btn-sm btn-outline-primary" data-action="save-client-as"><i class="bi bi-person-plus me-1"></i>Enregistrer comme nouveau client</button>' +
          '<button class="btn btn-sm btn-outline-secondary" data-action="update-client"' + (_cur ? '' : ' disabled') + '><i class="bi bi-save me-1"></i>Mettre à jour</button>' +
          '<button class="btn btn-sm btn-outline-danger" data-action="del-client"' + (_cur ? '' : ' disabled') + '><i class="bi bi-trash me-1"></i>Supprimer</button>' +
        '</div>' +
        '<div class="d-flex flex-wrap gap-2 align-items-center mb-2 small">' +
          '<label style="cursor:pointer;">' +
            '<input type="checkbox" data-action="toggle-crm"' + (_crmOn ? ' checked' : '') + ' style="vertical-align:-2px;margin-right:4px;"/>' +
            'Activer connecteur CRM (Notion FIDI)' +
          '</label>' +
          (_crmOn ? '<button class="btn btn-sm btn-outline-info" data-action="crm-sync"><i class="bi bi-arrow-repeat me-1"></i>Synchroniser CRM</button>' : '') +
          (_crmOn ? '<button class="btn btn-sm btn-outline-success" data-action="crm-create" title="Envoyer les coordonnées ci-dessous dans la base Notion Contacts"><i class="bi bi-cloud-upload me-1"></i>Créer dans CRM</button>' : '') +
          '<span class="text-muted">' + _cli.length + ' client(s) au total' + (_crmOn ? ' — CRM actif' : ' — mode local uniquement') + '</span>' +
        '</div>' +

        '<div class="av-sec-head" style="margin-top:1rem;"><h5 style="font-size:1rem;">Coordonnées du destinataire</h5></div>' +
        '<div class="av-grid-2">' +
          fld('Nom / société', 'metadata.client', { ph: 'Ex : Mme Dupont / SCI Bellevue' }) +
          fld('Adresse postale', 'metadata.adresseClient', { ph: 'Ex : 12 rue de la Paix, 97200 Fort-de-France' }) +
        '</div>' +
        '<div class="av-grid-2">' +
          fld('E-mail', 'metadata.emailClient', { type: 'email', ph: 'client@exemple.com' }) +
          fld('Téléphone', 'metadata.telephoneClient', { type: 'tel', ph: '+596 6 96 12 34 56' }) +
        '</div>';
    }
    if (id === 'bien') {
      var occ = b.statut === 'occupe';
      var isLoc = natureCourante() === 'location';
      // Bloc photos : rendu compact miniatures + bouton ajouter
      var photos = Array.isArray(b.photos) ? b.photos : [];
      var photosHtml =
        '<div class="av-box" style="margin-top:.6rem;">' +
          '<div class="av-box-title"><i class="bi bi-camera me-1"></i>Photos du bien (max 2 — apparaîtront en A5 dans le document)</div>' +
          '<div style="display:flex;gap:.6rem;flex-wrap:wrap;align-items:flex-start;">' +
            photos.map(function (p, i) {
              return '<div style="position:relative;">' +
                '<img src="' + esc(p.dataUrl) + '" alt="Photo bien" style="width:120px;height:90px;object-fit:cover;border:1px solid #bfbfbf;border-radius:4px;"/>' +
                '<button type="button" class="btn btn-sm btn-danger" style="position:absolute;top:-8px;right:-8px;border-radius:50%;width:22px;height:22px;padding:0;line-height:1;font-weight:700;" data-action="photo-del" data-idx="' + i + '" title="Supprimer cette photo">×</button>' +
                '<div class="text-muted small mt-1" style="max-width:120px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' + esc(p.name || ('photo' + (i + 1))) + '</div>' +
              '</div>';
            }).join('') +
            (photos.length < 2 ?
              '<label style="display:flex;flex-direction:column;align-items:center;justify-content:center;width:120px;height:90px;border:2px dashed #bfbfbf;border-radius:4px;cursor:pointer;color:#5c6470;">' +
                '<i class="bi bi-plus-lg" style="font-size:24px;"></i>' +
                '<span style="font-size:11px;">Ajouter photo</span>' +
                '<input type="file" accept="image/*" data-action="photo-add" style="display:none;"/>' +
              '</label>'
              : '<div class="text-muted small" style="align-self:center;">2 photos maximum atteintes.</div>'
            ) +
          '</div>' +
          '<div class="av-tip small mt-2">Les photos sont compressées automatiquement (~800 px, JPEG). Elles apparaîtront dans le document PDF au format A5 (une par ligne).</div>' +
        '</div>';
      var descTop = isLoc ? "Description du bien mis en location" : "Description précise et situation locative";
      // En LOCATION : bloc "prix de cession" masqué, on ne saisit que le loyer HC dans la section Cadre locatif dédiée
      // En VENTE : bloc "loyer occupé" conservé (bien occupé = argument valorisation)
      return head('Identification du bien', descTop) +
        '<div class="av-grid-2">' +
        fld('Type de bien', 'bien.type', { type: 'select', options: ['Maison', 'Appartement', 'Villa', 'Immeuble', 'Terrain à bâtir', 'Terrain agricole', 'Terrain naturel (ONF)', 'Terrain de loisirs', 'Local commercial'], flag: true }) +
        fld('Régime juridique', 'bien.regime', { type: 'select', options: ['Copropriété', 'Monopropriété', 'Indivision', 'Lotissement'] }) + '</div>' +
        fld('Adresse', 'bien.adresse', { flag: true, ph: 'ex : Chemin Galette' }) +
        '<div class="av-grid-3">' + fld('Code postal', 'bien.cp', { flag: true }) + fld('Commune', 'bien.commune', { flag: true }) + fld('Étage', 'bien.etage', { ph: '4e et dernier' }) + '</div>' +
        '<div class="av-grid-2">' + fld('Réf. cadastrale', 'bien.refCadastrale', { flag: true, ph: 'ex : AH 0702' }) + fld('Zonage PLU', 'bien.zonagePlu', { flag: true, ph: 'ex : UGm1 — zone urbaine' }) + '</div>' +
        '<div class="d-flex gap-2 mb-2">' +
          '<button type="button" class="btn btn-sm btn-outline-primary" onclick="avisPrefillBati()" title="Pré-remplit description immeuble depuis les données publiques ADEME + RNB"><i class="bi bi-buildings me-1"></i>Pré-remplir bâti (ADEME/RNB)</button>' +
          '<span class="text-muted small align-self-center">Récupère année approximative + DPE dominant + surface via ADEME et RNB (BDNB CSTB complète nécessite abonnement CSTB, non intégrée).</span>' +
        '</div>' +
        (b.fiche && window.FidiValorisation && window.FidiValorisation.resumeComposition && !isTerrain(b.type)
          ? '<div class="av-tip" style="margin-bottom:.6rem;"><i class="bi bi-stars"></i> Fiche du bien reprise de l\'étude : <b>' + esc(window.FidiValorisation.resumeComposition(b.fiche) || 'pièces, annexes et atouts') + '</b>. Elle figure dans le document, à la suite de la description. Pour la modifier : bouton « Valoriser le bien » de l\'étude, puis rouvrez l\'avis.</div>' : '') +
        fld('Description immeuble', 'bien.immeuble', { tip: 'Année de livraison, niveaux, ascenseur…', ph: 'Résidence 2009 – R+3 – 16 lots' }) +
        (isTerrain(b.type) || isLoc ? '' : '<div class="av-grid-2">' + fld('Bien neuf ou ancien', 'bien.segment', { type: 'select', options: ['ancien', 'neuf'], tip: 'neuf = jamais habité, vendu par le promoteur. Les comparables de l\'autre catégorie sont écartés du calcul.' }) + '<div class="av-field"></div></div>') +
        '<div class="av-grid-4">' + fld(isTerrain(b.type) ? 'Surface du terrain (m²)' : (isLoc ? 'Surface habitable (m²)' : 'Surface Carrez (m²)'), 'bien.surfaceCarrez', { type: 'number', flag: true, tip: isTerrain(b.type) ? 'Contenance cadastrale (m²)' : (isLoc ? 'Loi Boutin en location, Carrez en copro à la vente' : 'Loi Carrez (obligatoire vente copro)') }) + fld('Surface SHOB (m²)', 'bien.surfaceShob', { type: 'number' }) + fld('Séjour (m²)', 'bien.sejour', { type: 'number' }) + fld('Terrasse/Balcon (m²)', 'bien.terrasse', { type: 'number', step: '0.01' }) + '</div>' +
        '<div class="av-grid-4">' + fld('Nombre de pièces', 'bien.nbPieces', { type: 'number', ph: 'ex : 4' }) + fld('Stationnement', 'bien.parking', { ph: '1 place couverte' }) + fld('Nb. lots (copro)', 'bien.nbLots', { type: 'number' }) + fld('Taxe foncière (€/an)', 'bien.taxeFonciere', { type: 'number' }) + '</div>' +
        // En location : uniquement mention "bien libre à louer / actuellement occupé" (info)
        (isLoc ?
          '<div class="av-box"><div style="display:flex;gap:1rem;margin-bottom:.6rem;">' +
            '<label style="font-weight:600;font-size:.85rem;cursor:pointer;"><input type="radio" name="avStatut" value="libre" data-radio="bien.statut"' + (!occ ? ' checked' : '') + '/> Libre pour location</label>' +
            '<label style="font-weight:600;font-size:.85rem;cursor:pointer;"><input type="radio" name="avStatut" value="occupe" data-radio="bien.statut"' + (occ ? ' checked' : '') + '/> Bail en cours (renouvellement / avenant)</label>' +
          '</div>' +
          (occ ? '<div class="av-grid-3">' + fld('Loyer actuel HC (€/mois)', 'bien.loyer', { type: 'number', tip: 'Loyer du bail en cours — sera comparé au loyer marché' }) + fld('Début du bail', 'bien.bailDateDebut', { type: 'date' }) + fld('Durée bail (mois)', 'bien.bailDuree', { type: 'number' }) + '</div>' : '') +
          '<div class="av-tip small">Saisissez le loyer marché retenu (VLM) dans la section « Cadre locatif ».</div>' +
          '</div>'
          :
          '<div class="av-box"><div style="display:flex;gap:1rem;margin-bottom:.6rem;">' +
          '<label style="font-weight:600;font-size:.85rem;cursor:pointer;"><input type="radio" name="avStatut" value="libre" data-radio="bien.statut"' + (!occ ? ' checked' : '') + '/> Bien libre</label>' +
          '<label style="font-weight:600;font-size:.85rem;cursor:pointer;"><input type="radio" name="avStatut" value="occupe" data-radio="bien.statut"' + (occ ? ' checked' : '') + '/> Bien occupé (locataire en place)</label></div>' +
          (occ ? '<div class="av-grid-3">' + fld('Loyer mensuel (€)', 'bien.loyer', { type: 'number' }) + fld('Début du bail', 'bien.bailDateDebut', { type: 'date' }) + fld('Durée bail (mois)', 'bien.bailDuree', { type: 'number' }) + '</div>' : '') +
          '</div>' +
          fld('Prix de cession / proposé (€)', 'bien.prixVente', { type: 'number', flag: true, tip: "Net vendeur, hors frais d'agence" })
        ) + photosHtml;
    }
    if (id === 'cadastre') {
      var cad = d.cadastre || {};
      var multi = cad.mode === 'multiple';
      var terrain = contenanceTotale(cad) || num(b.surfaceCarrez);
      var nbParc = multi ? (cad.parcelles || []).length : (cad.section || cad.numero ? 1 : 0);
      var shon = num(cad.shonAutorisee), shob = num(cad.shobAutorisee);
      var ratioShonTerrain = (shon && terrain) ? (shon / terrain) : null;   // droits à bâtir / m² sol
      var ratioShobShon = (shob && shon) ? (shob / shon) : null;
      function kpiTile(lbl, val, tip) {
        return '<div style="flex:1;min-width:110px;background:#f4f6fa;border:1px solid #dee2e6;border-radius:8px;padding:.5rem .7rem;">' +
          '<div style="font-size:.68rem;color:#5c6470;text-transform:uppercase;letter-spacing:.03em;">' + esc(lbl) + '</div>' +
          '<div style="font-size:1.05rem;font-weight:700;color:#1a4b8e;">' + val + '</div>' +
          (tip ? '<div style="font-size:.66rem;color:#888;">' + esc(tip) + '</div>' : '') + '</div>';
      }
      // Éditeur d'une parcelle de la liste (mode multiple)
      var parcRows = (cad.parcelles || []).map(function (p, i) {
        function li(key, ph, type) { return '<input type="' + (type || 'text') + '" placeholder="' + esc(ph) + '" value="' + esc(p[key]) + '" data-list="cadastre.parcelles" data-idx="' + i + '" data-key="' + key + '"/>'; }
        return '<div class="av-cmp">' +
          '<div class="av-cmp-head">' +
            '<span style="background:#1a4b8e;color:#fff;font-size:.6rem;font-weight:700;border-radius:3px;padding:1px 6px;">P' + (i + 1) + '</span>' +
            '<label class="av-cmp-inc"><input type="checkbox"' + (p.nue ? ' checked' : '') + ' data-list="cadastre.parcelles" data-idx="' + i + '" data-key="nue"/> nue (non bâtie)</label>' +
            '<button class="av-del" data-listdel="cadastre.parcelles" data-idx="' + i + '" title="Supprimer">✕</button>' +
          '</div>' +
          '<div class="av-grid-4">' +
            '<div class="av-field"><label>Section</label>' + li('section', 'AX') + '</div>' +
            '<div class="av-field"><label>Numéro</label>' + li('numero', '7') + '</div>' +
            '<div class="av-field"><label>Feuille</label>' + li('feuille', '000 AX 01') + '</div>' +
            '<div class="av-field"><label>Contenance (m²)</label>' + li('contenance', '', 'number') + '</div>' +
          '</div>' +
          '<div class="av-grid-2">' +
            '<div class="av-field"><label>Origine cadastrale (parcelle mère)</label>' + li('origine', 'ex : AX 3 (avant division)') + '</div>' +
            '<div class="av-field"><label>Zonage</label>' + li('zonage', 'Ub, N, A…') + '</div>' +
          '</div>' +
          '<div class="av-field"><label>Note</label>' + li('note', 'observation sur cette parcelle') + '</div>' +
        '</div>';
      }).join('');

      var refCad = parcellesRefLabel(cad) || (b.refCadastrale || '—');
      return head('Cadastre & urbanisme', 'Référence parcellaire, contenance, droits à bâtir (SHOB/SHON) et lecture du plan') +
        '<div style="display:flex;gap:.5rem;flex-wrap:wrap;margin-bottom:.6rem;">' +
          kpiTile('Référence', esc(refCad), cad.feuille && !multi ? 'feuille ' + esc(cad.feuille) : (multi ? nbParc + ' parcelle(s)' : '')) +
          kpiTile('Terrain total', terrain ? fmt(terrain) + ' m²' : '—', multi ? 'somme des ' + nbParc + ' parcelles' : 'contenance cadastrale') +
          kpiTile('SHON / terrain', ratioShonTerrain != null ? ratioShonTerrain.toFixed(2) : '—', 'droits à bâtir par m² de sol') +
          kpiTile('SHOB / SHON', ratioShobShon != null ? ratioShobShon.toFixed(2) : '—', 'ratio surfaces') +
        '</div>' +
        // Bascule simple / multiple
        '<div class="av-box" style="padding:.5rem .7rem;margin-bottom:.6rem;">' +
          '<div style="display:flex;gap:1.2rem;flex-wrap:wrap;">' +
            '<label style="font-weight:600;font-size:.85rem;cursor:pointer;"><input type="radio" name="avCadMode" value="simple" data-radio="cadastre.mode"' + (!multi ? ' checked' : '') + '/> Parcelle unique</label>' +
            '<label style="font-weight:600;font-size:.85rem;cursor:pointer;"><input type="radio" name="avCadMode" value="multiple" data-radio="cadastre.mode"' + (multi ? ' checked' : '') + '/> Ensemble de parcelles</label>' +
          '</div>' +
          '<div class="av-tip" style="margin-top:.3rem;">« Ensemble de parcelles » : plusieurs parcelles déjà divisées (réf. propres), ou parcelles contiguës de même <b>origine</b> cadastrale, non bâties. La contenance retenue pour la valorisation = somme des contenances.</div>' +
        '</div>' +
        '<div style="display:flex;flex-wrap:wrap;gap:.4rem;margin-bottom:.6rem;">' +
          '<label class="btn btn-sm btn-outline-primary mb-0"><i class="bi bi-file-earmark-pdf me-1"></i>Importer le PDF « Informations parcelles »' +
            '<input type="file" accept="application/pdf" data-action="cadastre-pdf" style="display:none;"/></label>' +
          '<button class="btn btn-sm btn-outline-secondary" data-action="cadastre-ign" title="Pré-remplir section/numéro/contenance depuis les coordonnées GPS (API Carto IGN)"><i class="bi bi-geo-alt me-1"></i>Pré-remplir depuis GPS (IGN)</button>' +
          '<a class="btn btn-sm btn-outline-secondary" href="https://www.cadastre.gouv.fr/scpc/rechercherPlan.do" target="_blank" rel="noopener"><i class="bi bi-box-arrow-up-right me-1"></i>Ouvrir cadastre.gouv.fr</a>' +
        '</div>' +
        '<div class="av-tip" style="margin-bottom:.5rem;">Le PDF est lu <b>localement dans le navigateur</b> (pdf.js). ' + (multi ? 'En mode « ensemble », l\'import <b>ajoute</b> une parcelle à la liste.' : 'Aucun fichier n\'est envoyé au serveur.') + '</div>' +
        (multi
          ? '<div class="av-box"><div class="av-box-title">Parcelles (' + nbParc + ') — contenance totale ' + (terrain ? fmt(terrain) + ' m²' : '—') + '</div>' +
              (parcRows || '<div class="av-tip">Aucune parcelle. Ajoutez-en, ou importez un PDF « Informations parcelles ».</div>') +
              '<button class="av-add" data-listadd="cadastre.parcelles" style="border:1px solid var(--av-blue);border-radius:6px;padding:.25rem .6rem;margin-top:.4rem;">+ Ajouter une parcelle</button>' +
            '</div>'
          : '<div class="av-box"><div class="av-box-title">Parcelle</div>' +
              '<div class="av-grid-4">' +
                fld('Section', 'cadastre.section', { ph: 'ex : AX' }) +
                fld('Numéro', 'cadastre.numero', { ph: 'ex : 7' }) +
                fld('Feuille', 'cadastre.feuille', { ph: 'ex : 000 AX 01' }) +
                fld('Contenance (m²)', 'cadastre.contenance', { type: 'number', tip: 'Surface cadastrale du terrain' }) +
              '</div>' +
            '</div>') +
        '<div class="av-box"><div class="av-box-title">Droits à bâtir</div>' +
          '<div class="av-grid-3">' +
            fld('SHOB autorisée (m²)', 'cadastre.shobAutorisee', { type: 'number', tip: 'Surface hors œuvre brute constructible' }) +
            fld('SHON autorisée (m²)', 'cadastre.shonAutorisee', { type: 'number', tip: 'Surface hors œuvre nette (base de la méthode comparaison si renseignée)' }) +
            fld('Zonage', 'cadastre.zonage', { ph: 'ex : Ub, N, A…', tip: 'Zone du PLU/POS applicable' }) +
          '</div>' +
        '</div>' +
        '<div class="av-box"><div class="av-box-title">Lecture du plan</div>' +
          '<label class="d-inline-flex align-items-center gap-1 mb-2"><input type="checkbox"' + (cad.voieTraversante ? ' checked' : '') + ' data-p="cadastre.voieTraversante"/> <span class="small">Voie traversante / accès partagé</span></label>' +
          fld('Servitudes', 'cadastre.servitudes', { ta: true, rows: 2, ph: 'passage, tréfonds, vue, réseaux…' }) +
          fld('Voisinage', 'cadastre.voisins', { ta: true, rows: 2, ph: 'nature des parcelles contiguës' }) +
          fld('Droits résiduels / potentiel', 'cadastre.droitsResiduels', { ta: true, rows: 2, ph: 'droits à bâtir non consommés, division possible…' }) +
        '</div>';
    }
    if (id === 'methodesv2') return renderMethodesV2();
    if (id === 'strategie') return renderStrategie();
    if (id === 'etat') {
      // ── TERRAIN : état d'entretien de la parcelle (pas de vétusté de bâti) ──
      if (d.bien && isTerrain(d.bien.type)) {
        var curEnt = num(getPath(d, 'etat.entretienPct'));
        var entSel = '<select data-p="etat.entretienPct">' + TERRAIN_ENTRETIEN.map(function (n) {
          return '<option value="' + n.v + '"' + (n.v === curEnt ? ' selected' : '') + '>' + esc(n.label) + ' (−' + n.v + ' %)</option>';
        }).join('') + '</select>';
        var Lr = d.loc || {};
        var risq = [
          Lr.sismicite && ('Sismicité : ' + Lr.sismicite),
          Lr.radon && ('Radon : ' + Lr.radon),
          Lr.ppr && ('PPR / risques : ' + Lr.ppr),
          Lr.risquesDetail
        ].filter(Boolean).join(' · ') || 'Aucun risque particulier recensé dans l\'étude.';
        return head('État de la parcelle & contraintes', 'Terrain : la décote reflète l\'entretien (nettoyage / débroussaillage / évacuation) et les contraintes — pas la vétusté d\'un bâti.') +
          '<div class="av-box"><div class="av-box-title">État d\'entretien de la parcelle</div>' +
          '<div class="av-field"><label>Niveau d\'entretien → décote de remise en état</label>' + entSel + '</div>' +
          '<div class="av-tip small">La décote couvre le coût de remise en état avant valorisation (débroussaillage, évacuation de dépôts, nettoyage).</div></div>' +
          '<div class="av-box"><div class="av-box-title">Risques &amp; contraintes (repris de l\'étude)</div><div class="small">' + esc(risq) + '</div></div>' +
          (function () { var K = contraintesAvis(state.data), e = K.etude; return '<div class="av-box"><div class="av-box-title">Contraintes du terrain — décote sur la valeur</div>' +
          fld('Décote de contraintes (%)', 'calcul.decoteContraintes', { type: 'number', tip: e ? 'Vide = celle de l\'étude de marché (−' + String(e.perte_pct).replace('.', ',') + ' %). 0 = aucune.' : 'Zones de risque non constructibles, servitudes… Vide = aucune (l\'étude n\'en retient pas).' }) +
          '<div class="av-tip small">' + (K.pct > 0 ? esc(contraintesTexte(state.data)) : (e ? 'Décote de l\'étude annulée dans cet avis.' : 'L\'étude de marché ne retient aucune décote de contraintes. Elle se règle dans l\'étude (« Estimation vénale » → impact des contraintes) et se reprend ici à l\'ouverture de l\'avis.')) + '</div></div>'; })() +
          '<div class="av-grid-2">' +
          fld("Décote d'état appliquée (%)", 'calcul.decoteEtat', { type: 'number', tip: "Vide = égale à la décote d'entretien ci-dessus" }) +
          fld('Décote manuelle (%)', 'etat.vetusteManuel', { type: 'number', tip: "Vide = décote d'entretien de la parcelle" }) +
          '</div>' +
          '<div class="av-result"><div class="av-r-row hl"><span>Décote d\'entretien retenue</span><span data-vet-global>—</span></div></div>' +
          fld('Commentaire sur l\'état / contraintes', 'etat.commentaire', { type: 'textarea', rows: 2 });
      }
      function nivSel(key) {
        var cur = num(getPath(d, 'etat.composants.' + key));
        return '<select data-p="etat.composants.' + key + '">' + VET_NIVEAUX.map(function (n) {
          return '<option value="' + n.v + '"' + (n.v === cur ? ' selected' : '') + '>' + n.label + ' (' + n.v + ' %)</option>';
        }).join('') + '</select>';
      }
      var rows = VET_COMPOSANTS.map(function (cmp) {
        return '<div class="av-method-row"><span class="av-method-on">' + esc(cmp.label) + ' <span style="opacity:.5;font-weight:400;">· ' + cmp.poids + ' %</span></span>' +
          '<span style="flex:1;min-width:160px;">' + nivSel(cmp.key) + '</span></div>';
      }).join('');
      return head('État & vétusté du bien', 'Grille d\'expertise → décote d\'état appliquée à la valeur') +
        '<div class="av-tip" style="margin-bottom:.5rem;">Préréglages rapides (ajustables ensuite composant par composant) :</div>' +
        '<div style="display:flex;flex-wrap:wrap;gap:.4rem;margin-bottom:.8rem;">' +
        '<button class="btn btn-sm btn-outline-success" data-action="etat-preset" data-preset="0">Neuf</button>' +
        '<button class="btn btn-sm btn-outline-success" data-action="etat-preset" data-preset="10">Bon état</button>' +
        '<button class="btn btn-sm btn-outline-secondary" data-action="etat-preset" data-preset="25">À rafraîchir</button>' +
        '<button class="btn btn-sm btn-outline-warning" data-action="etat-preset" data-preset="50">Abîmé / endommagé</button>' +
        '<button class="btn btn-sm btn-outline-danger" data-action="etat-preset" data-preset="80">En ruine</button>' +
        '</div>' +
        '<div class="av-box"><div class="av-box-title">Grille de vétusté (pondérée)</div>' + rows + '</div>' +
        '<div class="av-grid-2">' +
        fld('Vétusté manuelle (%)', 'etat.vetusteManuel', { type: 'number', tip: 'Vide = calcul automatique depuis la grille' }) +
        fld("Décote d'état appliquée (%)", 'calcul.decoteEtat', { type: 'number', tip: 'Vide = égale à la vétusté globale' }) +
        '</div>' +
        '<div class="av-result"><div class="av-r-row hl"><span>Vétusté globale calculée</span><span data-vet-global>—</span></div></div>' +
        (function () { var K = contraintesAvis(state.data), e = K.etude; return '<div class="av-box"><div class="av-box-title">Contraintes du terrain — décote sur la valeur</div>' +
          fld('Décote de contraintes (%)', 'calcul.decoteContraintes', { type: 'number', tip: e ? 'Vide = celle de l\'étude de marché (−' + String(e.perte_pct).replace('.', ',') + ' %). 0 = aucune.' : 'Zones de risque non constructibles, servitudes… Vide = aucune (l\'étude n\'en retient pas).' }) +
          '<div class="av-tip small">' + (K.pct > 0 ? esc(contraintesTexte(state.data)) : (e ? 'Décote de l\'étude annulée dans cet avis.' : 'L\'étude de marché ne retient aucune décote de contraintes. Elle se règle dans l\'étude (« Estimation vénale » → impact des contraintes) et se reprend ici à l\'ouverture de l\'avis.')) + '</div></div>'; })() +
        fld('Commentaire sur l\'état', 'etat.commentaire', { type: 'textarea', rows: 2 });
    }
    if (id === 'localisation') {
      return renderLocalisation(d);
    }
    if (id === 'marche') {
      var isLocM = natureCourante() === 'location';
      var rows = d.marche.sources.map(function (s, i) {
        var ph = isLocM ? 'ex : Carte des loyers DHUP 2024' : 'ex : DVF 2024';
        return '<div class="av-row" style="grid-template-columns:1fr 70px 70px 70px 28px;">' +
          '<input type="text" placeholder="' + ph + '" value="' + esc(s.nom) + '" data-list="marche.sources" data-idx="' + i + '" data-key="nom"/>' +
          '<input type="number" placeholder="Bas" value="' + esc(s.bas) + '" data-list="marche.sources" data-idx="' + i + '" data-key="bas"/>' +
          '<input type="number" placeholder="Moyen" value="' + esc(s.moyen) + '" data-list="marche.sources" data-idx="' + i + '" data-key="moyen"/>' +
          '<input type="number" placeholder="Haut" value="' + esc(s.haut) + '" data-list="marche.sources" data-idx="' + i + '" data-key="haut"/>' +
          '<button class="av-del" data-listdel="marche.sources" data-idx="' + i + '" title="Supprimer">✕</button></div>';
      }).join('');
      var subLbl = isLocM ? 'Loyers médians €/m²/mois (Carte des loyers DHUP/MEF, observatoires locaux)' : 'Sources et prix au m² constatés';
      var unite = isLocM ? '€/m²/mois' : '€/m²';
      var srcLbl = isLocM ? 'Sources de loyers pratiqués' : 'Sources de prix au m²';
      // Aide : bouton auto-fill depuis Carte des loyers DHUP (déjà chargée pour l'étude)
      var autoBtn = isLocM ? '<button class="btn btn-sm btn-outline-primary ms-2" type="button" onclick="factRemplirLoyersDHUP()" title="Récupérer automatiquement les loyers de la commune depuis la Carte des loyers DHUP/MEF"><i class="bi bi-download me-1"></i>Auto-remplir depuis DHUP</button>' : '';
      var nb = isLocM ?
        '<div class="alert alert-info small py-2 mb-2"><i class="bi bi-info-circle me-1"></i><strong>Note importante :</strong> DVF (données publiques) ne contient QUE des ventes, pas de loyers. Les loyers de marché proviennent de la <b>Carte des loyers DHUP/MEF</b> (loyer médian €/m²/mois par commune) et des comparables importés depuis les portails d\'annonces.</div>' : '';
      return head(isLocM ? 'Analyse du marché locatif' : 'Analyse du marché local', subLbl) +
        nb +
        '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:.4rem;flex-wrap:wrap;gap:.4rem;"><label style="font-weight:700;font-size:.78rem;">' + srcLbl + ' <span class="av-prefill-flag">étude</span></label>' +
        '<div>' + autoBtn + '<button class="av-add" data-listadd="marche.sources">+ Ajouter une source</button></div></div>' + rows +
        '<div class="av-box"><div class="av-box-title">' + (isLocM ? 'Loyer médian retenu pour le calcul' : 'Moyenne retenue pour le calcul') + '</div><div class="av-grid-3">' +
        fld((isLocM ? 'Bas' : 'Prix bas') + ' (' + unite + ')', 'marche.moyenneBas', { type: 'number', step: '0.01', flag: true }) + fld((isLocM ? 'Médiane' : 'Prix moyen') + ' (' + unite + ')', 'marche.moyenneMoyen', { type: 'number', step: '0.01', flag: true }) + fld((isLocM ? 'Haut' : 'Prix haut') + ' (' + unite + ')', 'marche.moyenneHaut', { type: 'number', step: '0.01', flag: true }) + '</div></div>' +
        '<div class="av-grid-2">' + fld('Évolution 12 mois', 'marche.evol12m', { ph: isLocM ? '+2 % (loyers)' : '+3 %' }) + fld('Évolution 3 mois', 'marche.evol3m', { ph: '+0.5 %' }) + '</div>' +
        fld('Commentaire de tendance', 'marche.commentaire', { type: 'textarea', rows: 2, flag: true }) +
        (isLocM && Array.isArray(d.marche.sourcesDvf) && d.marche.sourcesDvf.length ? (
          '<div class="av-box" style="margin-top:1rem;border-left:3px solid var(--fidi-blue,#1a4b8e);background:#f0f6ff;">' +
            '<div class="av-box-title" style="color:#1a4b8e;"><i class="bi bi-cash-coin me-1"></i>Sources DVF (ventes €/m²) — contrôle par capitalisation</div>' +
            '<div class="small text-muted mb-2">Ces prix de VENTE (€/m²) ne sont <b>pas</b> des loyers. Ils servent au contrôle par la méthode de capitalisation (valeur vénale = loyer annuel ÷ taux de capi). Ne pas les mélanger avec les loyers ci-dessus.</div>' +
            d.marche.sourcesDvf.map(function (s, i) {
              return '<div class="av-row" style="grid-template-columns:1fr 70px 70px 70px 28px;">' +
                '<input type="text" placeholder="ex : DVF 2024" value="' + esc(s.nom) + '" data-list="marche.sourcesDvf" data-idx="' + i + '" data-key="nom"/>' +
                '<input type="number" placeholder="Bas" value="' + esc(s.bas) + '" data-list="marche.sourcesDvf" data-idx="' + i + '" data-key="bas"/>' +
                '<input type="number" placeholder="Moyen €/m²" value="' + esc(s.moyen) + '" data-list="marche.sourcesDvf" data-idx="' + i + '" data-key="moyen"/>' +
                '<input type="number" placeholder="Haut" value="' + esc(s.haut) + '" data-list="marche.sourcesDvf" data-idx="' + i + '" data-key="haut"/>' +
                '<button class="av-del" data-listdel="marche.sourcesDvf" data-idx="' + i + '" title="Supprimer">✕</button></div>';
            }).join('') +
            '<div class="text-end mt-1"><button class="av-add" data-listadd="marche.sourcesDvf">+ Ajouter une source DVF</button></div>' +
          '</div>'
        ) : '');
    }
    if (id === 'comparables') {
      var isLocCmp = natureCourante() === 'location';
      var nbDvf = isLocCmp ? 0 : (window.__fidiTransactions || []).length;
      var lblPrix = isLocCmp ? 'Loyer HC (€/mois)' : 'Prix (€)';
      var lblM2   = isLocCmp ? '€/m²/mois' : '€/m²';
      var lblM2Adj= isLocCmp ? '€/m²/mois ajusté' : '€/m² ajusté';
      var cards = (d.comparables || []).map(function (cp, i) {
        var vendu = cp.nature === 'vendu';
        var badge = vendu
          ? '<span style="background:#198754;color:#fff;font-size:.6rem;font-weight:700;border-radius:3px;padding:1px 5px;">' + (isLocCmp ? 'LOUÉ · référence' : 'VENDU · DVF') + '</span>'
          : '<span style="background:#0d6efd;color:#fff;font-size:.6rem;font-weight:700;border-radius:3px;padding:1px 5px;">ANNONCE</span>';
        function li(key, ph, type) {
          return '<input type="' + (type || 'text') + '" placeholder="' + esc(ph) + '" value="' + esc(cp[key]) + '" data-list="comparables" data-idx="' + i + '" data-key="' + key + '"/>';
        }
        function sel(key, opts) {
          return '<select data-list="comparables" data-idx="' + i + '" data-key="' + key + '">' + opts.map(function (o) {
            return '<option' + (String(o) === String(cp[key]) ? ' selected' : '') + '>' + esc(o) + '</option>';
          }).join('') + '</select>';
        }
        var segCp = segmentComparable(cp), ecarteCp = cp.inclus !== false && comparableEcarte(d, cp);
        var selSeg = '<select data-list="comparables" data-idx="' + i + '" data-key="segment" data-rerender="1">' +
          [['', 'non précisé'], ['ancien', 'Ancien'], ['neuf', 'Neuf']].map(function (o) {
            return '<option value="' + o[0] + '"' + (o[0] === segCp ? ' selected' : '') + '>' + o[1] + '</option>';
          }).join('') + '</select>';
        var badgeEcarte = ecarteCp ? ' <span style="background:#b8860b;color:#fff;font-size:.6rem;font-weight:700;border-radius:3px;padding:1px 5px;" title="Le bien évalué est ' + segmentBien(d) + ' : ce comparable ' + esc(segCp) + ' est montré mais n\'entre pas dans le €/m² retenu.">' + (segCp === 'neuf' ? 'NEUF' : 'ANCIEN') + ' · HORS CALCUL</span>' : '';
        return '<div class="av-cmp' + (cp.inclus === false || ecarteCp ? ' av-cmp-off' : '') + '">' +
          '<div class="av-cmp-head">' +
          '<label class="av-cmp-inc"><input type="checkbox"' + (cp.inclus === false ? '' : ' checked') + ' data-list="comparables" data-idx="' + i + '" data-key="inclus"/> inclus</label>' +
          badge + badgeEcarte + sel('source', PORTAILS) + li('type', 'Type (T2…)') +
          '<button class="av-del" data-listdel="comparables" data-idx="' + i + '" title="Supprimer">✕</button></div>' +
          '<div class="av-grid-4">' +
          '<div class="av-field"><label>Surface (m²)</label>' + li('surface', '', 'number') + '</div>' +
          '<div class="av-field"><label>' + lblPrix + '</label>' + li('prix', '', 'number') + '</div>' +
          '<div class="av-field"><label>' + lblM2 + '</label><div class="av-cmp-calc" data-acm-m2="' + i + '">—</div></div>' +
          '<div class="av-field"><label>Ajustement %</label>' + li('ajustementPct', '0', 'number') + '</div>' +
          '</div><div class="av-grid-4">' +
          '<div class="av-field"><label>' + lblM2Adj + '</label><div class="av-cmp-calc hl" data-acm-adj="' + i + '">—</div></div>' +
          '<div class="av-field"><label>État</label>' + sel('etat', ETATS) + '</div>' +
          '<div class="av-field"><label>Étage / expo</label>' + li('etage', 'ex : 2e / Sud') + '</div>' +
          '<div class="av-field"><label>Secteur</label>' + li('secteur', 'quartier') + '</div>' +
          '</div>' +
          (segmentApplicable(d)
            ? '<div class="av-grid-4"><div class="av-field"><label>Neuf ou ancien</label>' + selSeg + '</div>' +
              '<div class="av-field" style="grid-column:span 3;"><label>Lien annonce (traçabilité)</label>' + li('lien', 'https://…') + '</div></div>'
            : '<div class="av-field"><label>Lien annonce (traçabilité)</label>' + li('lien', 'https://…') + '</div>') +
          '</div>';
      }).join('');
      var titre = isLocCmp ? 'Comparables loyers (VLM)' : 'Analyse comparative de marché (ACM)';
      var sub = isLocCmp ? 'Loyers pratiqués localement (annonces + baux réels), avec ajustements — sert à calibrer la Valeur Locative de Marché' : 'Comparables vendus (DVF) et annonces des portails, avec ajustements';
      var estTerCmp = isTerrain((d.bien || {}).type);
      var veilleLbl = estTerCmp ? '🔎 Rechercher des terrains similaires' : '🔎 Rechercher les annonces similaires';
      return head(titre, sub) +
        '<div class="av-tip" style="margin-bottom:.6rem;">Astuce : un <b>ajustement</b> positif si le comparable est <i>meilleur</i> que le bien (on rehausse sa valeur de référence), négatif s\'il est moins bien. Les comparables « inclus » alimentent le €/m² retenu.</div>' +
        // Deux voies pour collecter les comparables — au choix de l'utilisateur.
        '<div class="av-box" style="background:#eef4ff;border:1px solid #b6d0ff;margin-bottom:.6rem;padding:.5rem .7rem;">' +
          '<div style="font-weight:600;font-size:.82rem;color:#1a4b8e;margin-bottom:.2rem;">Deux façons de récupérer les comparables (au choix) :</div>' +
          '<div style="font-size:.78rem;">1. <b>Automatique</b> — bouton « ' + esc(veilleLbl) + ' » : l\'outil relève les annonces affichées par les portails cochés ci-dessous.<br/>' +
          '2. <b>Extension FIDI ACM</b> (gratuite) — vous collectez les annonces depuis SeLoger / LeBonCoin / DomImmo, puis « Importer depuis l\'extension ».</div>' +
        '</div>' +
        '<div style="display:flex;flex-wrap:wrap;gap:.4rem;margin-bottom:.6rem;">' +
        (isLocCmp ? '' : '<button class="btn btn-sm btn-outline-success" data-action="import-dvf"><i class="bi bi-download me-1"></i>Importer ventes DVF proches (' + nbDvf + ')</button>') +
        '<button class="av-add" data-listadd="comparables" style="border:1px solid var(--av-blue);border-radius:6px;padding:.25rem .6rem;">+ Ajouter une annonce</button>' +
        '<button class="btn btn-sm btn-outline-secondary" data-action="toggle-paste"><i class="bi bi-clipboard me-1"></i>Coller une annonce</button>' +
        '<button class="btn btn-sm btn-outline-primary" data-action="import-extension"><i class="bi bi-download me-1"></i>Importer depuis l\'extension</button>' +
        '<button class="btn btn-sm btn-primary" data-action="veille-annonces"><i class="bi bi-search me-1"></i>' + esc(veilleLbl) + '</button>' +
        '</div>' +
        '<div id="avVeilleBox" style="margin-bottom:.6rem;">' + renderVeilleBox() + '</div>' +
        '<div id="avExtImport" style="display:none;margin-bottom:.6rem;padding:.6rem;background:#f4f6fa;border:1px solid #dee2e6;border-radius:6px;"></div>' +
        '<div id="avPasteWrap" style="display:none;margin-bottom:.6rem;">' +
        '<textarea id="avPasteText" rows="3" placeholder="Collez ici le texte d\'une annonce (le prix, la surface et le type seront extraits automatiquement)…" style="width:100%;font-size:.8rem;"></textarea>' +
        '<button class="btn btn-sm btn-primary mt-1" data-action="parse-paste"><i class="bi bi-magic me-1"></i>Analyser le texte</button></div>' +
        (cards || '<div class="av-tip" style="padding:1rem;text-align:center;">Aucun comparable. Importez les ventes DVF ou ajoutez une annonce.</div>') +
        '<div class="av-box" id="avAcmSynth">' + renderAcmSynth() + '</div>';
    }
    if (id === 'loyers') {
      // Terrain : les loyers de référence n'ont pas de sens (pas de bâti à louer).
      // Onglet neutralisé mais débloquable à la demande.
      if (isTerrain(b.type) && !d.__loyersUnlocked) {
        return head('Loyers de référence', 'Sans objet pour un terrain') +
          '<div class="av-box" style="text-align:center;padding:1.4rem;">' +
            '<div class="mb-2" style="font-size:1.5rem;">🔒</div>' +
            '<div class="fw-semibold mb-1">Onglet sans objet pour un terrain</div>' +
            '<div class="small text-muted mb-3">Un terrain (agricole, naturel ou à bâtir) n\'a pas de loyer de référence. L\'onglet est neutralisé pour éviter des données incohérentes dans l\'avis.</div>' +
            '<button class="btn btn-sm btn-outline-secondary" data-action="unlock-loyers"><i class="bi bi-unlock me-1"></i>Débloquer quand même</button>' +
          '</div>';
      }
      var lrows = d.loyers.map(function (l, i) {
        return '<div class="av-row" style="grid-template-columns:1fr 70px 70px 1fr 28px;">' +
          '<input type="text" placeholder="Studio T1" value="' + esc(l.type) + '" data-list="loyers" data-idx="' + i + '" data-key="type"/>' +
          '<input type="number" placeholder="Surf." value="' + esc(l.surface) + '" data-list="loyers" data-idx="' + i + '" data-key="surface"/>' +
          '<input type="number" placeholder="Loyer" value="' + esc(l.loyer) + '" data-list="loyers" data-idx="' + i + '" data-key="loyer"/>' +
          '<input type="text" placeholder="Secteur" value="' + esc(l.secteur) + '" data-list="loyers" data-idx="' + i + '" data-key="secteur"/>' +
          '<button class="av-del" data-listdel="loyers" data-idx="' + i + '" title="Supprimer">✕</button></div>';
      }).join('');
      return head('Loyers comparables', b.statut === 'occupe' ? 'Démontre la cohérence du loyer du bien occupé' : 'Optionnel si le bien est libre') +
        '<div style="display:flex;flex-wrap:wrap;gap:.4rem;margin-bottom:.6rem;">' +
          '<button class="av-add" data-listadd="loyers">+ Ajouter un comparable</button>' +
          '<button class="btn btn-sm btn-outline-success" type="button" onclick="avisImportLoyersEtude()" title="Génère des loyers de référence par typologie depuis la Carte des loyers DHUP de la commune"><i class="bi bi-download me-1"></i>Importer depuis l\'étude (DHUP)</button>' +
          '<button class="btn btn-sm btn-outline-primary" data-action="import-extension-loyers"><i class="bi bi-download me-1"></i>Importer depuis l\'extension</button>' +
        '</div>' +
        '<div id="avExtImportLoyers" style="display:none;margin-bottom:.6rem;padding:.6rem;background:#f4f6fa;border:1px solid #dee2e6;border-radius:6px;"></div>' +
        lrows;
    }
    if (id === 'calcul') {
      var M = d.methodes, po = d.ponderation;
      var acmPlace = acmStats(d).median || num(d.marche.moyenneMoyen) || 0;
      var REGL = {
        comparaison: '<div class="av-grid-2">' +
          fld('Prix au m² retenu (€/m²)', 'acm.prixM2Manuel', { type: 'number', ph: acmPlace ? String(acmPlace) : '', tip: 'Vide = ' + (acmStats(d).count ? 'médiane des comparables inclus' : 'prix moyen du marché repris de l\'étude') + (acmPlace ? ' : ' + fmt(acmPlace) + ' €/m²' : '') }) + '</div>',
        surfacePonderee: '<div class="av-grid-4">' +
          '<div class="av-field"><label>Terrasse ' + (d.bien.terrasse ? '(' + esc(d.bien.terrasse) + ' m²)' : '') + ' × coef</label>' + fldRaw('ponderation.coefTerrasse', d.ponderation.coefTerrasse, 'number', '0.01') + '</div>' +
          '<div class="av-field"><label>Balcon : m² × coef</label><div class="av-inline2">' + fldRaw('ponderation.surfBalcon', d.ponderation.surfBalcon, 'number') + fldRaw('ponderation.coefBalcon', d.ponderation.coefBalcon, 'number', '0.01') + '</div></div>' +
          '<div class="av-field"><label>Parking : m² × coef</label><div class="av-inline2">' + fldRaw('ponderation.surfParking', d.ponderation.surfParking, 'number') + fldRaw('ponderation.coefParking', d.ponderation.coefParking, 'number', '0.01') + '</div></div>' +
          '<div class="av-field"><label>Jardin : m² × coef</label><div class="av-inline2">' + fldRaw('ponderation.surfJardin', d.ponderation.surfJardin, 'number') + fldRaw('ponderation.coefJardin', d.ponderation.coefJardin, 'number', '0.01') + '</div></div></div>',
        capitalisation: (function () {
          var sTiers = Object.keys(CAPI_TIER_LABEL).map(function (k) { return '<option value="' + k + '">' + CAPI_TIER_LABEL[k] + '</option>'; }).join('');
          var rat = (d.calcul && d.calcul.tauxCapiRationale) || '';
          return '<div class="av-grid-2">' +
            fld('Taux de capitalisation (%)', 'calcul.tauxCapi', { type: 'number', step: '0.1', tip: rat || 'Proposé selon la région et le secteur du bien' }) +
            '<div class="av-field"><label>Secteur (pour proposer un taux)</label><select data-action="pick-capi-tier">' + sTiers + '</select>' +
              '<button class="btn btn-sm btn-outline-primary mt-1" type="button" data-action="recalc-capi"><i class="bi bi-magic me-1"></i>Reprendre le taux proposé</button></div></div>';
        })(),
        cout: '<div class="av-grid-3">' +
          fld('Valeur du terrain (€)', 'methodes.cout.valeurTerrain', { type: 'number' }) +
          fld('Coût de construction (€/m²)', 'methodes.cout.coutConstructionM2', { type: 'number' }) +
          fld('Vétusté (%)', 'methodes.cout.vetustePct', { type: 'number', ph: String(vetusteGlobale(d)), tip: 'Vide = grille d\'état (' + vetusteGlobale(d) + ' %)' }) + '</div>'
      };
      var AIDE = {
        comparaison: 'Le prix au m² des biens comparables, appliqué à la surface du bien.',
        surfacePonderee: 'Comme la comparaison, en comptant aussi terrasse, balcon, parking et jardin pour une part de leur surface.',
        capitalisation: 'Ce que vaut le bien d\'après le loyer qu\'il rapporte.',
        cout: 'Le prix du terrain, plus ce que coûterait la construction, diminué de son usure.'
      };
      function methodRow(key, label) {
        var mm = M[key] || {};
        return '<div class="av-meth' + (mm.on ? ' av-meth-on' : '') + '" data-meth="' + key + '">' +
          '<div class="av-meth-tete">' +
            '<label class="av-method-on"><input type="checkbox"' + (mm.on ? ' checked' : '') + ' data-p="methodes.' + key + '.on"/> ' + esc(label) + '</label>' +
            (mm.on ? '<span class="av-method-poids">Poids <input type="number" min="0" max="100" value="' + esc(mm.poids) + '" data-p="methodes.' + key + '.poids" aria-label="Poids de la méthode ' + esc(label) + ' en pour cent"/> %</span>' +
              '<span class="av-method-val" data-method-val="' + key + '">—</span>' : '<span class="av-meth-off">non utilisée</span>') +
          '</div>' +
          '<div class="av-meth-aide">' + esc(AIDE[key]) + '</div>' +
          (mm.on ? '<div class="av-meth-formule" data-method-formule="' + key + '"></div><div class="av-meth-regl">' + REGL[key] + '</div>' : '') +
        '</div>';
      }
      return head('Détermination de la valeur vénale', 'Trois étapes : les méthodes, les décotes, la valeur retenue') +
        '<div class="av-tip av-intro">La valeur retenue est la <b>moyenne des méthodes cochées</b>, chacune comptant selon son poids, <b>diminuée des décotes</b> (état du bien, contraintes du terrain, occupation). Tout se recalcule à mesure que vous saisissez.</div>' +
        '<div class="av-etape"><div class="av-etape-titre"><span class="av-etape-num">1</span>Les méthodes de calcul</div>' +
          '<div class="av-tip">Cochez les méthodes à utiliser. Le poids dit combien chacune compte : seul le rapport entre les poids importe (50 et 50 donnent le même résultat que 1 et 1).</div>' +
          methodRow('comparaison', 'Comparaison avec les ventes et annonces') +
          (isTerrain(b.type) && !((M.surfacePonderee || {}).on && num(b.terrasse) > 0) ? '' : methodRow('surfacePonderee', 'Surface pondérée (avec les annexes)')) +
          (isTerrain(b.type) && !((M.capitalisation || {}).on && num(b.loyer) > 0) ? '' : methodRow('capitalisation', 'Capitalisation du loyer')) +
          methodRow('cout', 'Coût : terrain + construction') +
          '<div class="av-etape-total" data-calc-pondere></div>' +
        '</div>' +
        '<div class="av-etape"><div class="av-etape-titre"><span class="av-etape-num">2</span>Les décotes</div>' +
          '<div class="av-grid-3">' +
            '<div class="av-field"><label>État / vétusté</label><div class="av-cmp-calc" data-calc-etat></div><button type="button" class="av-lien" data-action="aller" data-sec="etat">Modifier dans « État &amp; vétusté »</button></div>' +
            '<div class="av-field"><label>Contraintes du terrain</label><div class="av-cmp-calc" data-calc-contr></div><button type="button" class="av-lien" data-action="aller" data-sec="etat">Modifier dans « État &amp; vétusté »</button></div>' +
            fld("Occupation (%)", 'calcul.decoteOccupation', { type: 'number', step: '1', tip: b.statut === 'occupe' ? 'Bien occupé : 5 à 15 % en général' : 'Sans effet : le bien est déclaré libre (rubrique « Le bien »)' }) +
          '</div>' +
          '<div id="avResultBlock">' + renderResultBlock() + '</div>' +
        '</div>' +
        '<div class="av-etape"><div class="av-etape-titre"><span class="av-etape-num">3</span>La valeur retenue</div>' +
          '<div class="av-retained"><div class="av-r-label">Valeur retenue ' + (b.statut === 'occupe' ? "en l'état occupé" : 'bien libre') + '</div>' +
          '<div class="av-retenue-chiffre" data-calc-retenue></div>' +
          '<div class="av-grid-2">' +
          '<div class="av-field"><label>Borne basse (€)</label><input type="number" value="' + esc(d.calcul.valeurOccupeeBasseManuel) + '" data-p="calcul.valeurOccupeeBasseManuel" placeholder="calculée"/></div>' +
          '<div class="av-field"><label>Borne haute (€)</label><input type="number" value="' + esc(d.calcul.valeurOccupeeHauteManuel) + '" data-p="calcul.valeurOccupeeHauteManuel" placeholder="calculée"/></div>' +
          '</div><div class="av-retenue-note">Les deux bornes sont calculées d\'office : valeur après décotes, moins 5 % et plus 5 %. Saisissez un montant pour l\'imposer, effacez-le pour revenir au calcul.</div></div>' +
          '<div data-calc-controle></div>' +
        '</div>';
    }
    if (id === 'swot') {
      var aRows = d.atouts.map(function (a, i) {
        return '<div class="av-row" style="grid-template-columns:1fr 28px;"><input type="text" placeholder="Atout…" value="' + esc(a) + '" data-simplelist="atouts" data-idx="' + i + '"/><button class="av-del" data-simpledel="atouts" data-idx="' + i + '">✕</button></div>';
      }).join('');
      var vRows = d.vigilances.map(function (v, i) {
        return '<div class="av-row" style="grid-template-columns:1fr 28px;"><input type="text" placeholder="Point de vigilance…" value="' + esc(v) + '" data-simplelist="vigilances" data-idx="' + i + '"/><button class="av-del" data-simpledel="vigilances" data-idx="' + i + '">✕</button></div>';
      }).join('');
      return head('Atouts & points de vigilance', 'Synthèse qualitative') +
        '<div class="av-grid-2"><div><div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:.5rem;"><strong style="color:var(--av-green);font-size:.8rem;">✓ ATOUTS <span class="av-prefill-flag">étude</span></strong><button class="av-add" data-simpleadd="atouts" style="color:var(--av-green);">+ Ajouter</button></div>' + aRows + '</div>' +
        '<div><div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:.5rem;"><strong style="color:var(--av-red);font-size:.8rem;">⚠ VIGILANCE <span class="av-prefill-flag">étude</span></strong><button class="av-add" data-simpleadd="vigilances" style="color:var(--av-red);">+ Ajouter</button></div>' + vRows + '</div></div>';
    }
    if (id === 'conclusion') {
      return head('Conclusion et avis final', 'Texte de synthèse et potentiel de revalorisation') +
        fld('Texte de conclusion', 'conclusion.texte', { type: 'textarea', rows: 6, tip: 'Laisser vide pour génération automatique', ph: 'Le prix de cession de X € constitue une transaction cohérente avec la valeur de marché…' }) +
        '<div class="av-grid-2">' + fld('Potentiel revalorisation – bas (€)', 'conclusion.potentielBas', { type: 'number' }) + fld('Potentiel revalorisation – haut (€)', 'conclusion.potentielHaut', { type: 'number' }) + '</div>';
    }
    if (id === 'reserves') {
      return head("Réserves et limites de l'avis", 'Texte standard éditable') + fld('Texte des réserves', 'reserves', { type: 'textarea', rows: 14 });
    }
    if (id === 'signature') {
      var _profs = listSignatures();
      var _cur = currentSignatureId();
      var _opts = '<option value="">— Choisir un profil enregistré —</option>' +
        _profs.map(function (p) {
          var sel = p.id === _cur ? ' selected' : '';
          return '<option value="' + p.id + '"' + sel + '>' + (p.label || '(sans nom)').replace(/"/g, '&quot;') + '</option>';
        }).join('');
      return head('Signataire — en-tête & bas de page', "Identité de l'agent : ces champs apparaissent en en-tête et bas du PDF. Plusieurs sociétés/profils peuvent être mémorisés puis choisis dans la liste.") +
        '<div class="av-sec-head" style="margin-top:.25rem;"><h5 style="font-size:.95rem;">Profils enregistrés (sociétés)</h5></div>' +
        '<div class="d-flex flex-wrap gap-2 align-items-end mb-3">' +
          '<div style="flex:1; min-width:240px;">' +
            '<label class="form-label small mb-1">Profil signataire</label>' +
            '<select class="form-select form-select-sm" data-action="pick-sign">' + _opts + '</select>' +
          '</div>' +
          '<button class="btn btn-sm btn-outline-primary" data-action="save-sign-as"><i class="bi bi-plus-circle me-1"></i>Enregistrer comme nouveau profil</button>' +
          '<button class="btn btn-sm btn-outline-secondary" data-action="update-sign"' + (_cur ? '' : ' disabled') + '><i class="bi bi-save me-1"></i>Mettre à jour le profil courant</button>' +
          '<button class="btn btn-sm btn-outline-danger" data-action="del-sign"' + (_cur ? '' : ' disabled') + '><i class="bi bi-trash me-1"></i>Supprimer le profil</button>' +
        '</div>' +
        '<div class="av-sec-head" style="margin-top:.5rem;"><h5 style="font-size:.95rem;">Identité personnelle</h5></div>' +
        '<div class="av-grid-2">' +
          fld('Nom', 'signataire.nom', { ph: 'Nom de famille' }) +
          fld('Prénom', 'signataire.prenom', { ph: 'Prénom' }) +
        '</div>' +
        '<div class="av-grid-2">' +
          fld('Fonction', 'signataire.fonction', { ph: 'Ex : Mandataire en immobilier / Agent commercial' }) +
          fld('Téléphone', 'signataire.telephone', { type: 'tel', ph: '+596 6 96 12 34 56' }) +
        '</div>' +
        fld('Email professionnel', 'signataire.email', { type: 'email' }) +

        '<div class="av-sec-head" style="margin-top:1rem;"><h5 style="font-size:.95rem;">Société / réseau</h5></div>' +
        '<div class="d-flex flex-wrap gap-2 align-items-end mb-2">' +
          '<div style="flex:1;min-width:200px;">' + fld('SIRET (9 ou 14 chiffres)', 'signataire.siret', { ph: '123 456 789 00012' }) + '</div>' +
          '<button class="btn btn-sm btn-outline-primary" type="button" onclick="avisSyncSociete()" title="Récupérer automatiquement les infos de la société depuis le registre national des entreprises (INSEE/Sirene)"><i class="bi bi-building-check me-1"></i>Synchroniser registre</button>' +
        '</div>' +
        fld('Nom société', 'signataire.societe') +
        fld('Adresse de la société', 'signataire.adresseSociete') +
        '<div class="av-grid-3">' +
          fld('Code postal', 'signataire.codePostal') +
          fld('Ville', 'signataire.ville') +
          fld('Île / région / département', 'signataire.region', { ph: 'Ex : Martinique · Guadeloupe · Guyane · Métropole' }) +
        '</div>' +
        '<div class="av-grid-2">' +
          fld('N° carte pro (loi Hoguet)', 'signataire.carteProHoguet', { ph: 'Ex : CPI 9721 2020 000 000 000 — CCI Martinique' }) +
          fld('RCS (ville immatriculation)', 'signataire.rcs', { ph: 'Ex : RCS Fort-de-France' }) +
        '</div>' +

        '<div class="av-sec-head" style="margin-top:1rem;"><h5 style="font-size:.95rem;">Personnalisation en-tête / bas de page</h5></div>' +
        fld('URL du logo (image en en-tête)', 'signataire.logoUrl', { type: 'url', ph: 'https://exemple.com/logo.png (recommandé : 200×80 px)' }) +
        fld('Texte libre en-tête (slogan, agence…)', 'signataire.headerLibre', { ta: true, rows: 2, ph: 'Ex : Votre partenaire immobilier en Martinique depuis 2015' }) +
        fld('Texte libre bas de page (mentions additionnelles)', 'signataire.footerLibre', { ta: true, rows: 2, ph: 'Ex : Assuré RC pro Allianz n° 123456 · Membre FNAIM' }) +

        '<div class="d-flex gap-2 mt-3">' +
          '<button class="btn btn-sm btn-outline-primary" data-action="save-sign"><i class="bi bi-save me-1"></i>Mémoriser ce signataire par défaut</button>' +
          '<button class="btn btn-sm btn-outline-secondary" data-action="load-sign"><i class="bi bi-arrow-clockwise me-1"></i>Recharger le signataire mémorisé</button>' +
        '</div>' +
        '<div class="av-tip mt-2 small">Les infos mémorisées sont réutilisées automatiquement pour tous vos futurs avis. Chaque agent qui utilise l\'app peut personnaliser les siennes sur son navigateur.</div>';
    }
    if (id === 'methodes') {
      return renderMethodesSection();
    }
    if (id === 'locatif') {
      return renderLocatifSection();
    }
    return '';
  }

  // ── Section Avis LOCATIF (option A dédiée, modèle CEE + loi 1989) ────────
  function renderLocatifSection() {
    var L = state.data.locatif;
    if (!L) { state.data = ensureExpertBlock(state.data); L = state.data.locatif; }
    var b = state.data.bien;
    var surf = num(b.surfaceCarrez);
    var m = state.data.marche || {};

    // ── AUTOMATISATION (pt 4 directive) — remplir les champs vides depuis
    // les données déjà connues (étude, marché saisi, DPE, zone tendue).
    // Ne remplace jamais un champ déjà saisi.
    // GARDE-FOU CRITIQUE : marche.moyenneMoyen contient un PRIX DE VENTE €/m²
    // (issu de l'étude). Ne jamais le recopier comme loyer €/m²/mois — sinon on
    // affiche des loyers 100 000× trop élevés (ex 2431 €/m² au lieu de 15 €/m²/mois).
    // Un loyer plausible < 200 €/m²/mois (Paris centre = ~35, DOM = 8-20).
    if (!L.loyerM2Marche && m.moyenneMoyen && num(m.moyenneMoyen) < 200) {
      L.loyerM2Marche = m.moyenneMoyen;
    }
    if (!L.dpe && window.__fidiData && window.__fidiData.dpe) {
      // Si étude fournit un DPE dominant, on le prend comme suggestion neutre
      var dpeStats = window.__fidiData.dpe;
      var topDpe = Object.keys(dpeStats).sort(function (a, b) { return (dpeStats[b] || 0) - (dpeStats[a] || 0); })[0];
      if (topDpe && ['A','B','C','D','E','F','G'].indexOf(topDpe) >= 0) L.dpe = topDpe;
    }
    // Zone tendue : par défaut FALSE en Martinique/DOM (jamais de zone tendue)
    var cp = String(b.cp || '');
    if (cp && /^97[12345]/.test(cp)) L.zoneTendue = false;
    // Dépôt garantie : 1 mois HC (bail vide) ou 2 mois (meublé) — auto
    if (!L.depotGarantie && L.loyerHC) {
      var mult = (L.typeBail === 'meuble') ? 2 : 1;
      L.depotGarantie = String(num(L.loyerHC) * mult);
    }
    // Alertes calculées
    var year = new Date().getFullYear();
    var dpeUpper = String(L.dpe || '').toUpperCase();
    var dpeInterdit = (dpeUpper === 'G' && year >= 2025) || (dpeUpper === 'F' && year >= 2028) || (dpeUpper === 'E' && year >= 2034);
    var loyerHC = num(L.loyerHC);
    var loyerM2 = num(L.loyerM2Marche);
    var loyerMoisSuggere = (loyerM2 && surf) ? Math.round(loyerM2 * surf) : null;
    var loyerAnnuel = loyerHC * 12;
    var tauxCap = num(L.tauxCapitalisation) || 6.5;
    // Capitalisation inverse : valeur cible = loyer annuel / rendement (%)
    var valeurCapi = (loyerAnnuel && tauxCap > 0) ? Math.round(loyerAnnuel * 100 / tauxCap) : null;
    var rendementBrut = (loyerHC && num(b.prixVente)) ? (loyerAnnuel * 100 / num(b.prixVente)) : null;
    var loyerRefMaj = num(L.loyerRefMajore);
    var conforme = (!L.zoneTendue || !loyerRefMaj) ? null : (loyerHC <= loyerRefMaj * surf);

    return head("Cadre locatif (avis de valeur locative)", "Bail, IRL, DPE, décence, encadrement des loyers (loi 1989/ALUR) — Charte CEE") +

      // ── Type de bail ──
      '<div class="av-grid-4">' +
        fld('Type de bail', 'locatif.typeBail', { type: 'select', options: [
          'vide', 'meuble', 'mobilite', 'commercial', 'professionnel'
        ], tip: 'vide = loi 1989 (3 ans) · meublé = 1 an · mobilité 1-10 mois · commercial 3-6-9 · professionnel 6 ans' }) +
        fld('Durée (mois)', 'locatif.dureeBail', { type: 'number' }) +
        fld('DPE', 'locatif.dpe', { type: 'select', options: ['', 'A', 'B', 'C', 'D', 'E', 'F', 'G'], tip: 'G interdit à la loc. depuis 2025 · F 2028 · E 2034' }) +
        fld('Zone tendue', 'locatif.zoneTendue', { type: 'checkbox', tip: '28 agglomérations métro. — pas de zone tendue en Martinique' }) +
      '</div>' +

      // Alertes
      (dpeInterdit ? '<div class="alert alert-danger small py-2 mb-2"><i class="bi bi-exclamation-triangle-fill me-1"></i><strong>DPE ' + dpeUpper + ' : location interdite</strong> selon calendrier loi Climat 2021 (G dès 2025, F 2028, E 2034).</div>' : '') +
      (surf > 0 && surf < 9 ? '<div class="alert alert-warning small py-2 mb-2"><i class="bi bi-exclamation-triangle me-1"></i>Surface < 9 m² — <strong>logement non décent</strong> (décret 2002-120).</div>' : '') +

      // ── Loyer & charges ──
      '<h6 class="mt-3">Loyer et charges</h6>' +
      '<div class="av-grid-4">' +
        fld('Loyer HC €/mois', 'locatif.loyerHC', { type: 'number', tip: 'Hors charges — retenu comme VLM. NE PAS saisir la valeur vénale ici !' }) +
        fld('Charges récup. €/mois', 'locatif.chargesRecup', { type: 'number', tip: 'Provisions selon décret 87-713' }) +
        fld('Dépôt garantie €', 'locatif.depotGarantie', { type: 'number', tip: '1 mois HC (vide) · 2 mois HC (meublé)' }) +
        fld('Honoraires location €', 'locatif.honoraires', { type: 'number', tip: 'Plafonné loi ALUR selon zone : 8 à 12 €/m² à l\'entrée' }) +
      '</div>' +
      (loyerHC && surf ? '<div class="av-tip small mb-2">Loyer pratiqué : <strong>' + (loyerHC / surf).toFixed(2) + ' €/m²/mois</strong> · loyer annuel : <strong>' + fmt(loyerAnnuel) + ' €</strong></div>' : '') +

      // ── Marché locatif ──
      '<h6 class="mt-3">Marché locatif local</h6>' +
      '<div class="av-grid-4">' +
        fld('Loyer marché €/m²/mois', 'locatif.loyerM2Marche', { type: 'number', tip: 'Médiane des comparables · Carte des loyers DHUP en Martinique' }) +
        fld('Loyer réf. €/m²/mois (zone tendue)', 'locatif.loyerRef', { type: 'number', tip: 'Loyer de référence publié par arrêté préfectoral' }) +
        fld('Loyer réf. majoré €/m²/mois', 'locatif.loyerRefMajore', { type: 'number', tip: 'Réf +20 % — plafond légal en zone tendue' }) +
        fld('Taux capi. cible %', 'locatif.tauxCapitalisation', { type: 'number', tip: 'Pour capitalisation inverse (VV cible = loyer annuel / taux). Auto-suggéré selon région + secteur.' }) +
      '</div>' +
      // Sélecteur secteur + rationale auto
      (function () {
        var sTiers = Object.keys(CAPI_TIER_LABEL).map(function (k) {
          var cur = (state.data.locatif && state.data.locatif.tauxCapiTier === CAPI_TIER_LABEL[k]) ? ' selected' : '';
          return '<option value="' + k + '"' + cur + '>' + CAPI_TIER_LABEL[k] + '</option>';
        }).join('');
        var rat = (state.data.locatif && state.data.locatif.tauxCapiRationale) || '';
        return '<div class="alert alert-light border small py-2 mb-2" style="border-left:3px solid #b87333 !important;">' +
          '<div class="d-flex flex-wrap gap-2 align-items-center">' +
            '<i class="bi bi-percent"></i>' +
            '<label class="mb-0"><b>Secteur (auto détecté depuis CP) :</b></label>' +
            '<select class="form-select form-select-sm" style="max-width:280px;" data-action="pick-capi-tier">' + sTiers + '</select>' +
            '<button class="btn btn-sm btn-outline-primary" type="button" data-action="recalc-capi"><i class="bi bi-magic me-1"></i>Recalculer auto</button>' +
          '</div>' +
          (rat ? '<div class="mt-1 text-muted"><i class="bi bi-info-circle me-1"></i>' + esc(rat) + '</div>' : '') +
        '</div>';
      })() +
      (loyerMoisSuggere ? '<div class="av-tip small mb-2">Loyer marché estimé : <strong>' + fmt(loyerMoisSuggere) + ' €/mois</strong> (' + surf + ' m² × ' + loyerM2.toFixed(2) + ' €/m²)</div>' : '') +
      (conforme != null ? '<div class="alert ' + (conforme ? 'alert-success' : 'alert-warning') + ' small py-2 mb-2"><i class="bi bi-' + (conforme ? 'check' : 'x') + '-circle me-1"></i>' + (conforme ? 'Loyer conforme au plafond (zone tendue)' : 'Loyer <strong>dépasse</strong> le loyer de référence majoré — encadrement loyers non respecté') + '</div>' : '') +

      // ── Rendement ──
      '<h6 class="mt-3">Rendement locatif</h6>' +
      '<div class="av-grid-4">' +
        '<div class="av-field"><label>Rendement brut calculé</label><div class="av-cmp-calc hl">' + (rendementBrut ? rendementBrut.toFixed(2) + ' %' : '—') + '</div><small class="text-muted">= loyer annuel / prix vente</small></div>' +
        '<div class="av-field"><label>Valeur capi. (rendement inverse)</label><div class="av-cmp-calc hl">' + (valeurCapi ? fmtE(valeurCapi) : '—') + '</div><small class="text-muted">= loyer annuel × 100 / ' + tauxCap + ' %</small></div>' +
        fld('Rendement brut cible %', 'locatif.rendementBrutCible', { type: 'number' }) +
        fld('Rendement net cible %', 'locatif.rendementNetCible', { type: 'number' }) +
      '</div>' +

      fld('Commentaire libre', 'locatif.commentaire', { ta: true, ph: 'Observations spécifiques à la location…' }) +

      // Rappel juridique
      '<div class="alert alert-info small mt-3 mb-0">' +
        '<strong>Cadre légal rappel</strong><br>' +
        '• <strong>Bail vide</strong> loi 89-462 · <strong>meublé</strong> loi ALUR · <strong>mobilité</strong> loi ELAN<br>' +
        '• <strong>IRL</strong> (Indice de Référence des Loyers, INSEE trimestriel) plafonne la révision annuelle<br>' +
        '• <strong>Décence</strong> décret 2002-120 : surface ≥ 9 m² ou volume ≥ 20 m³, équipement min., sécurité<br>' +
        '• <strong>Charges récupérables</strong> décret 87-713 (liste limitative)<br>' +
        '• <strong>Zones tendues</strong> métropole uniquement — <strong>pas applicable en Martinique (972)</strong><br>' +
        '• <strong>DPE</strong> loi Climat 2021 : G interdit 2025, F 2028, E 2034<br>' +
        '• <strong>PNO</strong> (Propriétaire Non-Occupant) obligation d\'assurance article 9-1 loi 89-462' +
      '</div>';
  }
  function head(t, s) { return '<div class="av-sec-head"><h5>' + esc(t) + '</h5><div class="av-sub">' + esc(s) + '</div></div>'; }

  // ── Section Mode Expert : Méthodes CEE (Saint Joseph) ────────────────────
  // Affiche les 3 méthodes (Sol+Construction / DCF / Comparative) avec calcul
  // en direct via FidiAvisMethodes, et la pondération finale.
  function renderMethodesSection() {
    var M = window.FidiAvisMethodes;
    if (!M) {
      return head('Méthodes CEE', 'Chargement du moteur…') +
        '<div class="alert alert-warning small">Le module de calcul n\'est pas encore chargé. Rechargez la page.</div>';
    }
    var d = ensureExpertBlock(state.data), e = d.expert, b = d.bien;
    // Auto-remplissage des surfaces si l'utilisateur ne les a pas encore saisies
    if (!e.surfaces || !e.surfaces.length) e.surfaces = M.defaults.surfacesLignes(num(b.surfaceCarrez));
    // Auto-remplissage de la vétusté si vide
    if (!e.vetusteDetail || !Object.keys(e.vetusteDetail).length) e.vetusteDetail = M.defaults.vetuste();
    // Calculs en direct
    var sppRes = M.spp(e.surfaces);
    var vetRes = M.vetuste(e.vetusteDetail);
    var scInput = {
      terrain: {
        surfTotale:   num(e.sc.terrain.surfTotale),
        surfAgrement: num(e.sc.terrain.surfAgrement),
        prixAgrementM2: num(e.sc.terrain.prixAgrementM2),
        prixResteM2:  num(e.sc.terrain.prixResteM2),
        decotePct:    num(e.sc.terrain.decotePct),
      },
      construction: {
        spp: sppRes.total,
        prixNeufM2: num(e.sc.construction.prixNeufM2) || 850,
        anneeEval: num(e.sc.construction.anneeEval) || new Date().getFullYear(),
        vetustePct: vetRes.total,
      },
      amenagements: num(e.sc.amenagements),
    };
    var ceRes = M.coeffEnv({
      chargeFoncierePct: num(e.coeffEnv.chargeFoncierePct),
      axes: e.coeffEnv.axes,
      mode: e.coeffEnv.mode || 'moyenne',
      coefManuel: num(e.coeffEnv.coefManuel),
    });
    scInput.coeffEnvPct = ceRes.coefFinal;
    var scRes = M.sc(scInput);

    var loyerM = num(b.loyer);
    var dcfCharges = e.dcf.charges || {};
    var chgAuto = M.defaults.dcfCharges(num(b.surfaceCarrez), loyerM * 12);
    var dcfRes = null;
    if (loyerM > 0) {
      dcfRes = M.dcf({
        loyerMensuel: loyerM,
        tauxRevalLoyer: num(e.dcf.tauxRevalLoyer),
        horizonAn: num(e.dcf.horizonAn) || 10,
        charges: {
          taxeFonc: num(dcfCharges.taxeFonc) || chgAuto.taxeFonc,
          pno: num(dcfCharges.pno) || chgAuto.pno,
          gestionPct: num(dcfCharges.gestionPct),
          impayesPct: num(dcfCharges.impayesPct),
          vacancePct: num(dcfCharges.vacancePct),
          maintenanceParM2: num(dcfCharges.maintenanceParM2),
        },
        surface: num(b.surfaceCarrez),
        travauxImmediat: num(e.dcf.travauxImmediat),
        depotGarantie: loyerM,
        tauxRemDG: num(e.dcf.tauxRemDG),
        tauxActualisation: num(e.dcf.tauxActualisation),
        tauxCapitalisationFin: num(e.dcf.tauxCapitalisationFin),
        tauxRevalCharges: num(e.dcf.tauxRevalCharges),
      });
    }
    // Comparative : reprend ACM existant (compute retourne valeur médiane)
    var comp = compute(state.data);
    var valComp = comp && comp.vlMoy ? comp.vlMoy : 0;
    var pondRes = M.ponderation({
      sc: scRes.valeurVenale, dcf: dcfRes ? dcfRes.valeurVenale : 0, comp: valComp,
      poids: e.pond,
    });

    // Helpers UI
    function row(k, v, cls) { return '<tr' + (cls ? ' class="'+cls+'"' : '') + '><th style="text-align:left;font-weight:600;color:#555;">' + esc(k) + '</th><td style="text-align:right;">' + v + '</td></tr>'; }
    function eur(n) { return n > 0 ? fmt(Math.round(n)) + ' €' : '—'; }

    var htmlSurfaces = e.surfaces.map(function (l, i) {
      return '<tr>'
        + '<td><input class="form-control form-control-sm" data-list="expert.surfaces" data-idx="'+i+'" data-key="label" value="'+esc(l.label)+'"></td>'
        + '<td><input type="number" step="0.01" class="form-control form-control-sm" data-list="expert.surfaces" data-idx="'+i+'" data-key="surface" value="'+esc(l.surface)+'"></td>'
        + '<td><input type="number" step="0.05" class="form-control form-control-sm" data-list="expert.surfaces" data-idx="'+i+'" data-key="coef" value="'+esc(l.coef)+'"></td>'
        + '<td style="text-align:right;">' + (l.surface * l.coef).toFixed(2) + ' m²</td>'
        + '<td><button class="btn btn-sm btn-outline-danger" data-listdel="expert.surfaces" data-idx="'+i+'" title="Supprimer">×</button></td>'
        + '</tr>';
    }).join('');

    var htmlVetuste = M.POSTES_VETUSTE.map(function (p) {
      var pct = num(e.vetusteDetail[p.key]);
      return '<tr>'
        + '<td>' + esc(p.label) + ' <span class="text-muted small">(poids ' + p.poids + ' %)</span></td>'
        + '<td style="width:110px;"><input type="number" min="0" max="100" step="1" class="form-control form-control-sm" data-p="expert.vetusteDetail.' + p.key + '" value="' + esc(pct) + '"> %</td>'
        + '<td style="text-align:right;">contrib. ' + (p.poids * pct / 100).toFixed(2) + ' %</td>'
        + '</tr>';
    }).join('');

    var htmlAxes = Object.keys(M.COEFF_ENV_AXES).map(function (k) {
      var ax = M.COEFF_ENV_AXES[k];
      var curVal = num(e.coeffEnv.axes[k]);
      var opts = ax.options.map(function (o) {
        return '<option value="' + o.v + '"' + (o.v === curVal ? ' selected' : '') + '>' + o.v + ' % — ' + esc(o.l) + '</option>';
      }).join('');
      return '<tr><td>' + esc(ax.label) + '</td>'
        + '<td><select class="form-select form-select-sm" data-p="expert.coeffEnv.axes.' + k + '">' + opts + '</select></td></tr>';
    }).join('');

    var dcfRows = '';
    if (dcfRes) {
      dcfRows = dcfRes.lignes.map(function (l) {
        return '<tr><td>Année ' + l.annee + '</td><td class="text-end">' + fmt(l.revenus) + ' €</td><td class="text-end">' + fmt(l.charges) + ' €</td><td class="text-end">' + fmt(l.revenuNet) + ' €</td><td class="text-end">' + fmt(l.netActualise) + ' €</td></tr>';
      }).join('');
    }

    // Rétrocompat contexte
    if (!e.contexte) {
      e.contexte = { requerant: {}, environnement: {}, urbanisme: {}, composition: [], amenagementsExt: '', horsMission: '' };
    }
    var ctx = e.contexte;
    var htmlCompo = (ctx.composition || []).map(function (c, i) {
      return '<tr>'
        + '<td><input class="form-control form-control-sm" data-list="expert.contexte.composition" data-idx="'+i+'" data-key="niveau" value="'+esc(c.niveau)+'"></td>'
        + '<td><input class="form-control form-control-sm" data-list="expert.contexte.composition" data-idx="'+i+'" data-key="pieces" value="'+esc(c.pieces)+'"></td>'
        + '<td><button class="btn btn-sm btn-outline-danger" data-listdel="expert.contexte.composition" data-idx="'+i+'" title="Supprimer">×</button></td>'
        + '</tr>';
    }).join('');

    return head('Méthodes d\'évaluation (modèle CEE Saint Joseph)', 'Sol+Construction + DCF + Comparative + Pondération finale') +

      // — Contexte documentaire —
      '<div class="card mb-3"><div class="card-body"><h6 class="mb-2"><i class="bi bi-file-earmark-text me-1 text-secondary"></i>Contexte documentaire (rubriques narratives)</h6>' +
      '<div class="row g-2 mb-2">' +
        '<div class="col-md-4">' + fld('Requérant (nom)', 'expert.contexte.requerant.nom') + '</div>' +
        '<div class="col-md-5">' + fld('Adresse requérant', 'expert.contexte.requerant.adresse') + '</div>' +
        '<div class="col-md-3">' + fld('Date de visite', 'expert.contexte.requerant.dateVisite', { type: 'date' }) + '</div>' +
      '</div>' +
      '<div class="row g-2 mb-2">' +
        '<div class="col-md-6">' + fld('Commerces', 'expert.contexte.environnement.commerces', { ph: 'ex : nombreux commerces, marché hebdomadaire' }) + '</div>' +
        '<div class="col-md-6">' + fld('Scolarité', 'expert.contexte.environnement.ecoles', { ph: 'ex : maternelles, primaires, collège à 2 km' }) + '</div>' +
        '<div class="col-md-6">' + fld('Santé', 'expert.contexte.environnement.sante', { ph: 'ex : cabinets médicaux, pharmacie' }) + '</div>' +
        '<div class="col-md-6">' + fld('Sport / vie locale', 'expert.contexte.environnement.sport', { ph: 'ex : stade, clubs, sentiers de randonnée' }) + '</div>' +
      '</div>' +
      '<div class="row g-2 mb-2">' +
        '<div class="col-md-4">' + fld('Zone PLU', 'expert.contexte.urbanisme.pluZone', { ph: 'ex : N2, UB, UC' }) + '</div>' +
        '<div class="col-md-4">' + fld('Date approbation PLU', 'expert.contexte.urbanisme.pluDate', { type: 'date' }) + '</div>' +
      '</div>' +
      fld('Extrait règlement PLU (article ou synthèse)', 'expert.contexte.urbanisme.reglementExtrait', { ta: true, ph: 'Copier-coller de l\'article de la zone concernée…' }) +
      fld('Aménagements extérieurs (description)', 'expert.contexte.amenagementsExt', { ta: true, ph: 'ex : aire d\'accès et de manœuvre, clôture, portail…' }) +
      '<h6 class="mt-3">Composition du bien (pièce par pièce)</h6>' +
      '<table class="table table-sm"><thead><tr><th style="width:130px;">Niveau</th><th>Pièces</th><th></th></tr></thead><tbody>' + htmlCompo + '</tbody></table>' +
      '<button class="btn btn-sm btn-outline-primary" data-listadd="expert.contexte.composition">+ Ajouter un niveau</button>' +
      '<div class="mt-3">' + fld('Éléments hors mission (défaut CEE)', 'expert.contexte.horsMission', { ta: true }) + '</div>' +
      '</div></div>' +

      // — Surfaces pondérées —
      '<div class="card mb-3"><div class="card-body"><h6 class="mb-2"><i class="bi bi-rulers me-1 text-primary"></i>Surfaces pondérées (SPP)</h6>' +
      '<table class="table table-sm"><thead><tr><th>Libellé</th><th style="width:110px;">Surface m²</th><th style="width:90px;">Coef.</th><th class="text-end">SPP</th><th></th></tr></thead><tbody>' +
      htmlSurfaces +
      '</tbody><tfoot><tr class="table-primary"><th colspan="3">Total SPP</th><th class="text-end">' + sppRes.total.toFixed(2) + ' m²</th><th></th></tr></tfoot></table>' +
      '<button class="btn btn-sm btn-outline-primary" data-listadd="expert.surfaces">+ Ajouter une ligne</button>' +
      '<div class="text-muted small mt-1">Coefficients CEE standards : plancher 1.0 · terrasse 0.5 · débarras 0.8 · stationnement 0.4 · abri 0.5</div>' +
      '</div></div>' +

      // — Vétusté 16 postes —
      '<div class="card mb-3"><div class="card-body"><h6 class="mb-2"><i class="bi bi-tools me-1 text-warning"></i>Vétusté par corps d\'état</h6>' +
      '<table class="table table-sm"><tbody>' + htmlVetuste + '</tbody>' +
      '<tfoot><tr class="table-warning"><th>Vétusté globale pondérée</th><th style="text-align:center;">' + vetRes.total.toFixed(2) + ' %</th><th></th></tr></tfoot></table>' +
      '</div></div>' +

      // — Sol + Construction —
      '<div class="card mb-3"><div class="card-body"><h6 class="mb-2"><i class="bi bi-house me-1 text-success"></i>Méthode Sol + Construction</h6>' +
      '<div class="row g-2 mb-2">' +
        '<div class="col-md-3">' + fld('Surface totale terrain m²', 'expert.sc.terrain.surfTotale', { type: 'number' }) + '</div>' +
        '<div class="col-md-3">' + fld("Surface d'agrément m²", 'expert.sc.terrain.surfAgrement', { type: 'number', tip: '≈ emprise construite + accès (245 m² dans le modèle Saint Joseph)' }) + '</div>' +
        '<div class="col-md-3">' + fld('Prix agrément €/m²', 'expert.sc.terrain.prixAgrementM2', { type: 'number' }) + '</div>' +
        '<div class="col-md-3">' + fld('Prix zone restante €/m²', 'expert.sc.terrain.prixResteM2', { type: 'number' }) + '</div>' +
      '</div>' +
      '<div class="row g-2 mb-2">' +
        '<div class="col-md-3">' + fld('Décote encombrement %', 'expert.sc.terrain.decotePct', { type: 'number' }) + '</div>' +
        '<div class="col-md-3">' + fld('Prix construction neuf €/m² (janv. 2001)', 'expert.sc.construction.prixNeufM2', { type: 'number', tip: '850 = maison ordinaire, 1100 = standing, 1500 = luxe' }) + '</div>' +
        '<div class="col-md-3">' + fld("Année d'évaluation", 'expert.sc.construction.anneeEval', { type: 'number' }) + '</div>' +
        '<div class="col-md-3">' + fld('Aménagements ext. €', 'expert.sc.amenagements', { type: 'number', tip: 'Portail, clôture, accès (forfait)' }) + '</div>' +
      '</div>' +
      '<table class="table table-sm mb-0">' +
        row('Valeur terrain', eur(scRes.terrain.valeur)) +
        row('Valeur construction (BT01 ×' + scRes.construction.coefBT01.toFixed(2) + ' × (1 − vétusté ' + vetRes.total.toFixed(1) + ' %))', eur(scRes.construction.valeur)) +
        row('Aménagements ext.', eur(scRes.amenagements)) +
        row('Coefficient environnemental appliqué', ceRes.coefFinal + ' %') +
        row('<strong>Valeur vénale méthode SC</strong>', '<strong>' + eur(scRes.valeurVenale) + '</strong>', 'table-success') +
      '</table>' +
      '</div></div>' +

      // — Coefficient environnemental —
      '<div class="card mb-3"><div class="card-body"><h6 class="mb-2"><i class="bi bi-diagram-3 me-1 text-info"></i>Coefficient environnemental</h6>' +
      '<div class="row g-2 mb-2">' +
        '<div class="col-md-4">' + fld('Charge foncière %', 'expert.coeffEnv.chargeFoncierePct', { type: 'number', tip: 'Parcelle base / (parcelle + construction) — 17 % dans le modèle SJ' }) + '</div>' +
        '<div class="col-md-4">' + fld('Mode de calcul', 'expert.coeffEnv.mode', { type: 'select', options: ['moyenne', 'critères', 'charge', 'manuel'], tip: 'moyenne = (charge + critères)/2 ; manuel = saisie directe' }) + '</div>' +
        '<div class="col-md-4">' + fld('Coefficient manuel % (si mode=manuel)', 'expert.coeffEnv.coefManuel', { type: 'number' }) + '</div>' +
      '</div>' +
      '<table class="table table-sm">' + htmlAxes + '</table>' +
      '<table class="table table-sm mb-0">' +
        row('Coefficient charge foncière (courbe)', ceRes.coefBase + ' %') +
        row('Somme des critères socio-économiques', ceRes.sommeAxes + ' %') +
        row('<strong>Coefficient environnemental final</strong>', '<strong>' + ceRes.coefFinal + ' %</strong>', 'table-info') +
      '</table>' +
      '</div></div>' +

      // — DCF —
      '<div class="card mb-3"><div class="card-body"><h6 class="mb-2"><i class="bi bi-cash-coin me-1 text-danger"></i>Méthode DCF (Discounted Cash Flow)</h6>' +
      (loyerM > 0 ? '' : '<div class="alert alert-warning small">Renseignez un loyer mensuel dans la section « Le bien » pour activer le DCF.</div>') +
      '<div class="row g-2 mb-2">' +
        '<div class="col-md-2">' + fld("Horizon (ans)", 'expert.dcf.horizonAn', { type: 'number' }) + '</div>' +
        '<div class="col-md-2">' + fld("Réval. loyer %/an", 'expert.dcf.tauxRevalLoyer', { type: 'number' }) + '</div>' +
        '<div class="col-md-2">' + fld("Réval. charges %/an", 'expert.dcf.tauxRevalCharges', { type: 'number' }) + '</div>' +
        '<div class="col-md-2">' + fld("Rém. DG %", 'expert.dcf.tauxRemDG', { type: 'number' }) + '</div>' +
        '<div class="col-md-2">' + fld("Taux actualisation %", 'expert.dcf.tauxActualisation', { type: 'number', tip: '5,90 % dans le modèle SJ' }) + '</div>' +
        '<div class="col-md-2">' + fld("Cap. fin horizon %", 'expert.dcf.tauxCapitalisationFin', { type: 'number', tip: '5,50 % dans le modèle SJ' }) + '</div>' +
      '</div>' +
      '<div class="row g-2 mb-2">' +
        '<div class="col-md-2">' + fld("Taxe foncière €/an", 'expert.dcf.charges.taxeFonc', { type: 'number' }) + '</div>' +
        '<div class="col-md-2">' + fld("PNO €/an", 'expert.dcf.charges.pno', { type: 'number' }) + '</div>' +
        '<div class="col-md-2">' + fld("Gestion %", 'expert.dcf.charges.gestionPct', { type: 'number' }) + '</div>' +
        '<div class="col-md-2">' + fld("Impayés %", 'expert.dcf.charges.impayesPct', { type: 'number' }) + '</div>' +
        '<div class="col-md-2">' + fld("Vacance %", 'expert.dcf.charges.vacancePct', { type: 'number' }) + '</div>' +
        '<div class="col-md-2">' + fld("Maintenance €/m²/an", 'expert.dcf.charges.maintenanceParM2', { type: 'number' }) + '</div>' +
      '</div>' +
      fld("Travaux à prévoir (year 1) €", 'expert.dcf.travauxImmediat', { type: 'number' }) +
      (dcfRes ?
        '<div class="table-responsive mt-2"><table class="table table-sm table-striped">' +
        '<thead><tr><th>Année</th><th class="text-end">Revenus</th><th class="text-end">Charges</th><th class="text-end">Net</th><th class="text-end">Net actualisé</th></tr></thead>' +
        '<tbody>' + dcfRows + '</tbody></table></div>' +
        '<table class="table table-sm mb-0">' +
        row('Σ revenus nets actualisés', eur(dcfRes.sommeActualisee)) +
        row('Valeur résiduelle actualisée', eur(dcfRes.valeurResiduelleActu)) +
        row('<strong>Valeur vénale méthode DCF</strong>', '<strong>' + eur(dcfRes.valeurVenale) + '</strong>', 'table-danger') +
        '</table>' : '') +
      '</div></div>' +

      // — Pondération —
      '<div class="card mb-3"><div class="card-body"><h6 class="mb-2"><i class="bi bi-calculator me-1 text-primary"></i>Pondération des méthodes</h6>' +
      '<div class="row g-2 mb-2">' +
        '<div class="col-md-4">' + fld('Poids Sol+Construction', 'expert.pond.sc', { type: 'number' }) + '</div>' +
        '<div class="col-md-4">' + fld('Poids DCF', 'expert.pond.dcf', { type: 'number' }) + '</div>' +
        '<div class="col-md-4">' + fld('Poids Comparative', 'expert.pond.comp', { type: 'number' }) + '</div>' +
      '</div>' +
      '<div class="text-muted small mb-2">0 = méthode ignorée. Poids = pondération relative (ex : 1/1/1 = simple moyenne).</div>' +
      '<table class="table table-sm mb-0">' +
        row('Méthode Sol + Construction', eur(scRes.valeurVenale) + ' × ' + num(e.pond.sc)) +
        row('Méthode DCF', (dcfRes ? eur(dcfRes.valeurVenale) : '—') + ' × ' + num(e.pond.dcf)) +
        row('Méthode Comparative (ACM)', eur(valComp) + ' × ' + num(e.pond.comp)) +
        row('<strong>VALEUR VÉNALE RETENUE (arrondie centaine)</strong>', '<strong style="font-size:1.2rem;color:#1a3a6e;">' + eur(pondRes.valeur) + '</strong>', 'table-primary') +
      '</table>' +
      '</div></div>';
  }

  function renderAcmSynth() {
    var d = state.data, st = acmStats(d), retenu = acmRetenuM2(d);
    return '<div class="av-box-title">€/m² issu des comparables</div>' +
      '<div class="av-live" style="gap:1.2rem;">' +
      liveItem('Comparables inclus', st.count) +
      liveItem('Médiane €/m² ajusté', st.median ? fmt(st.median) + ' €' : '—') +
      liveItem('Moyenne €/m² ajusté', st.mean ? fmt(st.mean) + ' €' : '—') +
      liveItem('€/m² ACM retenu', retenu ? fmt(retenu) + ' €' : '—') +
      '</div>' +
      (function () {
        var L = lectureComparables(d), rem = remarquesComparables(d, L);
        return rem.length ? '<ul class="small" style="margin:.4rem 0 0;padding-left:1.1rem;">' + rem.map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('') + '</ul>' : '';
      })();
  }
  function renderResultBlock() {
    var d = state.data, c = compute(d), occ = d.bien.statut === 'occupe';
    function rr(l, v, hl) { return '<div class="av-r-row' + (hl ? ' hl' : '') + '"><span>' + l + '</span><span>' + v + '</span></div>'; }
    var pc = function (x) { return String(x).replace('.', ','); };
    var dOcc = num(d.calcul.decoteOccupation), apresOcc = Math.round(c.centralContr * (1 - dOcc / 100));
    return '<div class="av-result"><div class="av-box-title">Le calcul, ligne par ligne</div>' +
      (c.repliMarche
        ? rr('Aucune méthode calculable : prix moyen du marché (étude) × surface', fmtE(c.central), true)
        : rr('Moyenne pondérée des méthodes', c.valPonderee ? fmtE(c.valPonderee) : '—', true)) +
      rr('− État / vétusté' + (c.decoteEtat > 0 ? ' (' + pc(c.decoteEtat) + ' %)' : ''), c.decoteEtat > 0 ? '−' + fmtE(c.central - c.centralEtat) + ' → ' + fmtE(c.centralEtat) : 'aucune') +
      rr('− Contraintes du terrain' + (c.decoteContr > 0 ? ' (' + pc(c.decoteContr) + ' %)' : ''), c.decoteContr > 0 ? '−' + fmtE(c.centralEtat - c.centralContr) + ' → ' + fmtE(c.centralContr) : 'aucune') +
      rr('− Occupation' + (occ && dOcc > 0 ? ' (' + pc(dOcc) + ' %)' : ''), occ && dOcc > 0 ? '−' + fmtE(c.centralContr - apresOcc) + ' → ' + fmtE(apresOcc) : (occ ? 'aucune' : 'bien libre')) +
      rr('Valeur après décotes', c.centralFinal ? fmtE(c.centralFinal) : '—', true) +
      '</div>';
  }

  // ── Refresh des sorties (sans toucher aux inputs en cours) ──
  function refreshOutputs() {
    var c = compute(state.data);
    var live = document.getElementById('avLive');
    if (live) {
      live.innerHTML =
        liveItem('Prix au m²', c.prixM2 ? fmt(c.prixM2) + ' €' : '—') +
        liveItem('Rendement brut', c.rendementBrut ? c.rendementBrut.toFixed(2) + ' %' : '—') +
        liveItem('Capitalisation', fmtE(c.valeurCapi)) +
        liveItem('Valeur retenue', (c.voccBas && c.voccHaut) ? fmt(c.voccBas) + ' – ' + fmt(c.voccHaut) + ' €' : '—');
    }
    var rb = document.getElementById('avResultBlock');
    if (rb) rb.innerHTML = renderResultBlock();
    // €/m² par comparable (cellules de sortie de la grille ACM)
    (state.data.comparables || []).forEach(function (cp, i) {
      var su = num(cp.surface), pr = num(cp.prix);
      var m2 = su > 0 && pr > 0 ? pr / su : 0;
      var adj = m2 * (1 + num(cp.ajustementPct) / 100);
      var e1 = document.querySelector('[data-acm-m2="' + i + '"]'); if (e1) e1.textContent = m2 ? fmt(Math.round(m2)) + ' €' : '—';
      var e2 = document.querySelector('[data-acm-adj="' + i + '"]'); if (e2) e2.textContent = adj ? fmt(Math.round(adj)) + ' €' : '—';
    });
    var synth = document.getElementById('avAcmSynth');
    if (synth) synth.innerHTML = renderAcmSynth();
    var vg = document.querySelector('[data-vet-global]');
    if (vg) vg.textContent = c.vetuste + ' %  ·  décote d\'état appliquée : ' + c.decoteEtat + ' %';
    // valeurs par méthode (section Valeur)
    c.methodes.forEach(function (e) {
      var sp = document.querySelector('[data-method-val="' + e.key + '"]');
      if (sp) { sp.textContent = e.val ? fmtE(e.val) : '—'; sp.style.opacity = e.actif ? '1' : '.5'; }
      var fo = document.querySelector('[data-method-formule="' + e.key + '"]');
      if (fo) {
        fo.className = 'av-meth-formule' + (e.val ? '' : ' av-meth-manque');
        fo.textContent = e.val
          ? e.formule + ' = ' + fmtE(e.val) + (e.actif ? ' — compte pour ' + e.part + ' % du résultat' : (e.poids > 0 ? '' : ' — poids à 0 : non comptée'))
          : 'Non calculable : ' + e.manque + '.';
      }
    });
    var q = function (sel) { return document.querySelector('#avFormContent ' + sel); };
    var pc = function (x) { return String(x).replace('.', ','); };
    var eP = q('[data-calc-pondere]');
    if (eP) eP.innerHTML = c.repliMarche
      ? '<span>Aucune méthode calculable — repli sur le prix moyen du marché × surface</span><b>' + fmtE(c.central) + '</b>'
      : '<span>Moyenne pondérée des méthodes</span><b>' + (c.valPonderee ? fmtE(c.valPonderee) : '—') + '</b>';
    var eE = q('[data-calc-etat]'); if (eE) eE.textContent = c.decoteEtat > 0 ? '−' + pc(c.decoteEtat) + ' %' : 'aucune';
    var eC = q('[data-calc-contr]'); if (eC) eC.textContent = c.decoteContr > 0 ? '−' + pc(c.decoteContr) + ' %' + (contraintesAvis(state.data).saisie ? '' : ' (étude de marché)') : 'aucune';
    var eR = q('[data-calc-retenue]'); if (eR) eR.textContent = (c.voccBas && c.voccHaut) ? fmtE(c.voccBas) + ' – ' + fmtE(c.voccHaut) : '—';
    var eK = q('[data-calc-controle]');
    if (eK) {
      var Fk = null; try { Fk = natureCourante() === 'vente' ? syntheseFinale(state.data) : null; } catch (e) {}
      eK.innerHTML = !Fk || !(Fk.net.synthese.central > 0) ? ''
        : (Fk.coherent
          ? '<div class="av-controle av-controle-ok"><i class="bi bi-check-circle me-1"></i>Contrôle : la rubrique « Fourchette multi-méthodes » donne ' + fmtE(Fk.net.synthese.central) + ' après décotes — les deux lectures concordent.</div>'
          : '<div class="av-controle av-controle-ecart"><i class="bi bi-exclamation-triangle me-1"></i>Contrôle : la rubrique « Fourchette multi-méthodes » donne ' + fmtE(Fk.net.synthese.central) + ' après décotes, soit ' + fmt(Math.abs(Math.round(Fk.ecartPct))) + ' % d\'écart avec la valeur retenue ici. Le document le signalerait : rapprochez les deux (méthodes, poids ou bornes). <button type="button" class="av-lien" data-action="aller" data-sec="methodesv2">Voir la fourchette</button></div>');
    }
    // placeholders auto des bornes retenues
    var pb = document.querySelector('[data-p="calcul.valeurOccupeeBasseManuel"]');
    var ph = document.querySelector('[data-p="calcul.valeurOccupeeHauteManuel"]');
    if (pb) pb.placeholder = c.autoBas ? fmt(c.autoBas) + ' (calculée)' : 'calculée';
    if (ph) ph.placeholder = c.autoHaut ? fmt(c.autoHaut) + ' (calculée)' : 'calculée';
    if (state.preview) {
      var pv = document.getElementById('avPreview');
      if (pv) pv.innerHTML = '<div class="av-preview-page"><div class="avis-doc">' + buildAvisDocHTML(state.data, c) + '</div></div>';
    }
  }
  function liveItem(k, v) { return '<div class="av-live-item"><span class="av-live-k">' + k + '</span><span class="av-live-v">' + v + '</span></div>'; }

  // ── Navigation sections ─────────────────────────────────────
  // Champ de texte dont la hauteur suit le contenu (classe « av-ajuste ») : tout le texte se lit sans défiler, jusqu'à HAUTEUR_AJUSTE_MAX.
  var HAUTEUR_AJUSTE_MAX = 320;
  function ajusterHauteurs(racine) {
    var liste = racine && racine.classList && racine.classList.contains('av-ajuste') ? [racine] : (racine || document).querySelectorAll('#avFormContent textarea.av-ajuste');
    Array.prototype.forEach.call(liste, function (t) {
      t.style.height = 'auto';
      var h = t.scrollHeight + (t.offsetHeight - t.clientHeight);
      if (h > 0) t.style.height = Math.min(h, HAUTEUR_AJUSTE_MAX) + 'px';
    });
  }

  function showSection(id) {
    // Si la section demandée n'est plus visible (ex bascule vente→location cache
    // 'loyers'), on retombe sur la 1re section visible.
    var visible = visibleSections().map(function (s) { return s.id; });
    if (visible.indexOf(id) < 0) id = visible[0] || 'metadata';
    state.section = id;
    var c = document.getElementById('avFormContent');
    if (c) c.innerHTML = renderSection(id);
    ajusterHauteurs();
    document.querySelectorAll('.av-tab').forEach(function (t) { t.classList.toggle('active', t.dataset.sec === id); });
    var selSec = document.getElementById('avSecSelect');
    if (selSec) {
      if (selSec.value !== id) selSec.value = id;
      if (selSec.value !== id) majNavMobile();   // la liste des rubriques a changé (vente / location, expert)
    }
    // Téléphone : la rubrique choisie s'affiche depuis son début.
    if (estMobile()) { var corps = document.querySelector('#avisModal .modal-body'); if (corps) corps.scrollTop = 0; }
    refreshOutputs();
    try { majAvancement(); } catch (e) {}
    // Section Référence + CRM activé : rafraîchit le cache CRM en arrière-plan (une fois
    // par ouverture de modale) pour éviter d'afficher un cache obsolète (nom seul).
    if (id === 'metadata' && crmEnabled() && !state._crmRefreshed) {
      state._crmRefreshed = true;
      fetchCrmClients(function (res) {
        if (res && res.ok && res.items && res.items.length && state.section === 'metadata') {
          showSection('metadata'); // re-render avec le cache frais
        }
      });
    }
  }

  // ── Construction de la modale ───────────────────────────────
  function buildModal() {
    var root = document.getElementById('avisModalRoot');
    if (!root) { root = document.createElement('div'); root.id = 'avisModalRoot'; document.body.appendChild(root); }
    var tabs = visibleSections().map(function (s) { return '<button class="av-tab" data-sec="' + s.id + '">' + esc(s.label) + '</button>'; }).join('');
    // Téléphone : l'aperçu remplace la saisie, il est donc fermé à l'ouverture.
    if (estMobile()) state.preview = false;
    root.innerHTML =
      '<div class="modal fade" id="avisModal" tabindex="-1" aria-hidden="true">' +
      '<div class="modal-dialog modal-fullscreen modal-dialog-scrollable">' +
      '<div class="modal-content">' +
      '<div class="modal-header"><div><h5 class="modal-title">Avis de valeur<small>' + esc(charte().enseigne || 'Document professionnel') + '</small></h5>' +
        '<span id="avisVersionBadge" class="small" style="color:#9fb4d6;font-size:.7rem;"></span></div>' +
      // Toggle Vente / Location
      '<div class="btn-group btn-group-sm ms-auto me-2" role="group" aria-label="Nature">' +
        '<button type="button" class="btn ' + (natureCourante()==='vente'?'btn-warning':'btn-outline-warning') + '" data-avnature="vente" title="Avis vente (valeur vénale)"><i class="bi bi-house-check me-1"></i>Vente</button>' +
        '<button type="button" class="btn ' + (natureCourante()==='location'?'btn-warning':'btn-outline-warning') + '" data-avnature="location" title="Avis locatif (valeur locative de marché)"><i class="bi bi-key me-1"></i>Location</button>' +
      '</div>' +
      // Toggle Mode Simple/Expert
      '<div class="btn-group btn-group-sm me-2" role="group" aria-label="Mode">' +
        '<button type="button" class="btn ' + (state.mode==='simple'?'btn-primary':'btn-outline-primary') + '" data-avmode="simple" title="Formulaire allégé, valeurs auto"><i class="bi bi-lightning me-1"></i>Simple</button>' +
        '<button type="button" class="btn ' + (state.mode==='expert'?'btn-primary':'btn-outline-primary') + '" data-avmode="expert" title="Toutes les saisies méthodes CEE"><i class="bi bi-sliders me-1"></i>Expert</button>' +
      '</div>' +
      '<button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Fermer"></button></div>' +
      '<div class="av-tabs">' + tabs + '</div>' +
      '<div class="av-nav-mobile">' + navMobileHTML() + '</div>' +
      '<div class="av-avancement" id="avAvancement" role="status" data-ouvert="0"></div>' +
      '<div class="modal-body"><div class="av-layout' + (state.preview ? ' av-with-preview' : '') + '" id="avLayout">' +
      '<div class="av-form"><div id="avFormContent"></div>' +
      '<div style="display:flex;justify-content:space-between;margin-top:1rem;padding-top:1rem;border-top:1px solid var(--av-grey-light);">' +
      '<button class="btn btn-sm btn-light" data-action="prev">← Précédent</button>' +
      '<button class="btn btn-sm btn-primary" data-action="next">Suivant →</button></div></div>' +
      '<div class="av-preview" id="avPreviewWrap"' + (state.preview ? '' : ' style="display:none;"') + '><div id="avPreview"></div></div>' +
      '</div></div>' +
      '<div class="modal-footer" style="justify-content:space-between;flex-wrap:wrap;gap:.5rem;">' +
      '<div class="av-live" id="avLive"></div>' +
      // Boutons regroupés par usage : dossier · enregistrement · document.
      '<div class="av-pied-groupes">' +
      '<div class="av-pied-groupe">' +
        '<button class="btn btn-sm btn-primary" data-action="dossiers" title="Tous vos avis, leurs versions et l\'aperçu de chaque document"><i class="bi bi-folder2-open me-1"></i>Mes avis<span class="av-m-masque"> &amp; versions</span></button>' +
        '<button class="btn btn-sm btn-outline-secondary av-m-masque" data-action="new" title="Commencer un nouvel avis"><i class="bi bi-plus-lg me-1"></i>Nouveau</button>' +
        '<button class="btn btn-sm btn-outline-primary av-m-masque" data-action="prefill" title="Reprendre les données de l\'étude de marché en cours, sans effacer vos saisies"><i class="bi bi-magic me-1"></i>Pré-remplir</button>' +
      '</div>' +
      '<div class="av-pied-groupe">' +
        '<button class="btn btn-sm btn-success" data-action="save" title="Enregistrer et créer une version que vous pourrez retrouver"><i class="bi bi-save me-1"></i>Enregistrer</button>' +
        '<span id="avAutoSaveTag" class="av-etat-enreg" title="L\'avis est enregistré automatiquement, sur ce poste puis en ligne"></span>' +
        '<div class="dropup av-m-masque">' +
          '<button class="btn btn-sm btn-outline-secondary dropdown-toggle" type="button" data-bs-toggle="dropdown" aria-expanded="false" title="Copie de sauvegarde dans un fichier">Fichier</button>' +
          '<ul class="dropdown-menu">' +
            '<li><button class="dropdown-item" type="button" data-action="export-json"><i class="bi bi-download me-2"></i>Exporter un fichier de sauvegarde (.json)</button></li>' +
            '<li><label class="dropdown-item mb-0" style="cursor:pointer;"><i class="bi bi-upload me-2"></i>Importer un fichier de sauvegarde<input type="file" accept="application/json,.json" data-action="import-json" class="d-none"/></label></li>' +
          '</ul>' +
        '</div>' +
      '</div>' +
      '<div class="av-pied-groupe">' +
        '<button class="btn btn-sm btn-outline-dark" data-action="toggle-preview"><i class="bi bi-eye me-1"></i>Aperçu</button>' +
        '<button class="btn btn-sm btn-outline-secondary av-m-masque" data-action="partager" title="Partager cet avis"><i class="bi bi-share me-1"></i>Partager</button>' +
        '<button class="btn btn-sm btn-outline-warning av-m-masque" data-action="facturer" title="Facturer & envoyer cet avis"><i class="bi bi-receipt me-1"></i>Facturer</button>' +
        '<div class="btn-group btn-group-sm">' +
        '<button class="btn btn-success" data-action="pdf-server" title="PDF de haute qualité (texte copiable)"><i class="bi bi-file-earmark-pdf-fill me-1"></i>PDF</button>' +
        '<button class="btn btn-danger av-m-masque" data-action="pdf" title="Imprimer depuis le navigateur"><i class="bi bi-printer"></i></button>' +
        '</div>' +
        // Téléphone : les actions secondaires sont rangées dans un menu.
        '<div class="dropup av-m-seul">' +
          '<button class="btn btn-sm btn-outline-secondary dropdown-toggle" type="button" data-bs-toggle="dropdown" aria-expanded="false" aria-label="Autres actions"><i class="bi bi-three-dots"></i><span class="av-m-plus"> Plus</span></button>' +
          '<ul class="dropdown-menu dropdown-menu-end">' +
            '<li><button class="dropdown-item" type="button" data-action="prefill"><i class="bi bi-magic me-2"></i>Pré-remplir depuis l\'étude</button></li>' +
            '<li><button class="dropdown-item" type="button" data-action="new"><i class="bi bi-plus-lg me-2"></i>Nouvel avis</button></li>' +
            '<li><hr class="dropdown-divider"></li>' +
            '<li><button class="dropdown-item" type="button" data-action="partager"><i class="bi bi-share me-2"></i>Partager</button></li>' +
            '<li><button class="dropdown-item" type="button" data-action="facturer"><i class="bi bi-receipt me-2"></i>Facturer</button></li>' +
            '<li><button class="dropdown-item" type="button" data-action="pdf"><i class="bi bi-printer me-2"></i>Imprimer</button></li>' +
            '<li><hr class="dropdown-divider"></li>' +
            '<li><button class="dropdown-item" type="button" data-action="export-json"><i class="bi bi-download me-2"></i>Exporter une sauvegarde (.json)</button></li>' +
            '<li><label class="dropdown-item mb-0"><i class="bi bi-upload me-2"></i>Importer une sauvegarde<input type="file" accept="application/json,.json" data-action="import-json" class="d-none"/></label></li>' +
          '</ul>' +
        '</div>' +
      '</div>' +
      '</div></div>' +
      '</div></div></div>';

    if (!document.getElementById('avisPrintRoot')) {
      var pr = document.createElement('div'); pr.id = 'avisPrintRoot'; document.body.appendChild(pr);
    }
    // Styles d'impression pour l'avis : gabarit A4 documentaire, insécable.
    // Injecté une seule fois par ouverture du module.
    // Réécrit à chaque ouverture : les teintes suivent la charte de marque active.
    if (true) {
      var st = document.getElementById('avisPrintStyles') || document.createElement('style'); st.id = 'avisPrintStyles';
      st.textContent =
        '#avisPrintRoot{display:none;}' +
        '@media print{' +
          '@page{size:A4;margin:16mm 14mm;}' +
          'body.avis-print{background:#fff!important;-webkit-print-color-adjust:exact;print-color-adjust:exact;}' +
          'body.avis-print > *:not(#avisPrintRoot){display:none!important;}' +
          'body.avis-print #avisPrintRoot{display:block!important;}' +
          '#avisPrintRoot .avis-doc{font-family:Calibri,Arial,sans-serif;font-size:10.5pt;color:#000;line-height:1.42;}' +
          '#avisPrintRoot .avis-doc *{box-sizing:border-box;}' +
          '#avisPrintRoot .avis-doc h1{color:#1a3a6e;font-size:13.5pt;border-bottom:2pt solid #b8860b;padding-bottom:4pt;margin:14pt 0 8pt;font-weight:700;break-after:avoid;page-break-after:avoid;}' +
          '#avisPrintRoot .avis-doc h1:first-of-type{margin-top:4pt;}' +
          '#avisPrintRoot .avis-doc h2{color:#1a3a6e;font-size:11.5pt;margin:10pt 0 4pt;font-weight:600;break-after:avoid;page-break-after:avoid;}' +
          '#avisPrintRoot .avis-doc p{margin:0 0 6pt;}' +
          '#avisPrintRoot .avis-doc table{border-collapse:collapse;width:100%;margin:6pt 0;}' +
          '#avisPrintRoot .avis-doc thead{display:table-header-group;}' +
          '#avisPrintRoot .avis-doc tr{break-inside:avoid;page-break-inside:avoid;}' +
          '#avisPrintRoot .avis-doc th{background:#1a3a6e;color:#fff;padding:5pt 6pt;text-align:left;font-size:9.5pt;}' +
          '#avisPrintRoot .avis-doc td{padding:4.5pt 6pt;border:.4pt solid #bfbfbf;font-size:9.5pt;vertical-align:top;}' +
          '#avisPrintRoot .avis-doc .lbl{background:#eaf0f8;font-weight:bold;width:38%;}' +
          '#avisPrintRoot .avis-doc .center{text-align:center;}#avisPrintRoot .avis-doc .bold{font-weight:bold;}' +
          '#avisPrintRoot .avis-doc .title-block{background:#eaf0f8;border-top:3pt solid #1a3a6e;border-bottom:3pt solid #1a3a6e;padding:14pt;text-align:center;margin:10pt 0 14pt;break-inside:avoid;page-break-inside:avoid;}' +
          '#avisPrintRoot .avis-doc .title-block .t1{color:#1a3a6e;font-size:22pt;font-weight:800;letter-spacing:1pt;}' +
          '#avisPrintRoot .avis-doc .title-block .t2{color:#1a3a6e;font-size:13pt;margin-top:6pt;}' +
          '#avisPrintRoot .avis-doc .title-block .t3{color:#5c6470;font-style:italic;font-size:9.5pt;margin-top:4pt;}' +
          '#avisPrintRoot .avis-doc .header-bar{border-bottom:2pt solid #b8860b;padding-bottom:8pt;margin-bottom:12pt;}' +
          '#avisPrintRoot .avis-doc .header-bar .left{color:#1a3a6e;font-weight:bold;font-size:13pt;}' +
          '#avisPrintRoot .avis-doc .synth-occ{background:#1a3a6e;color:#fff;padding:12pt;break-inside:avoid;page-break-inside:avoid;}' +
          '#avisPrintRoot .avis-doc .synth-occ .v{font-size:20pt;font-weight:bold;text-align:center;}' +
          '#avisPrintRoot .avis-doc .synth-libre{background:#eaf0f8;padding:12pt;break-inside:avoid;page-break-inside:avoid;}' +
          '#avisPrintRoot .avis-doc .synth-libre .v{font-size:17pt;font-weight:bold;color:#1a3a6e;text-align:center;}' +
          '#avisPrintRoot .avis-doc .atouts{background:#e8f5e9;padding:10pt;break-inside:avoid;page-break-inside:avoid;}' +
          '#avisPrintRoot .avis-doc .vigilance{background:#ffebee;padding:10pt;break-inside:avoid;page-break-inside:avoid;}' +
          '#avisPrintRoot .avis-doc .atouts .h{color:#198754;font-weight:bold;font-size:9.5pt;margin-bottom:6pt;}' +
          '#avisPrintRoot .avis-doc .vigilance .h{color:#b71c1c;font-weight:bold;font-size:9.5pt;margin-bottom:6pt;}' +
          '#avisPrintRoot .avis-doc .signature{text-align:right;margin-top:20pt;break-inside:avoid;page-break-inside:avoid;}' +
          '#avisPrintRoot .avis-doc .signature .name{color:#1a3a6e;font-weight:bold;font-size:11.5pt;}' +
          '#avisPrintRoot .avis-doc .reserves p{font-size:8.5pt;color:#5c6470;}' +
          '#avisPrintRoot .avis-doc .gold-row{background:#b8860b;color:#fff;font-weight:bold;}' +
        '}';
      st.textContent = recolor(st.textContent);
      if (!st.parentNode) document.head.appendChild(st);
    }

    var modalEl = document.getElementById('avisModal');
    state.modal = new bootstrap.Modal(modalEl);

    // Délégation d'évènements
    modalEl.addEventListener('input', onInput);
    modalEl.addEventListener('change', onInput);
    modalEl.addEventListener('click', onClick);
    // Fermeture de la modale avis → flush autosave + le garde-fou repasse au contexte étude.
    modalEl.addEventListener('hidden.bs.modal', function () {
      try { avisAutoSaveNow(); } catch (e) {}
      try { envoyerEnLigneMaintenant(); } catch (e) {}
      if (window.FidiGuard && window.FidiGuard.saveHandler === fidiAvisGuardSave) window.FidiGuard.saveHandler = null;
    });
    // Flush synchrone avant fermeture d'onglet / mise en arrière-plan (anti-perte des 600ms).
    window.addEventListener('pagehide', function () { try { avisAutoSaveNow(); } catch (e) {} });
    window.addEventListener('beforeunload', function () { try { avisAutoSaveNow(); } catch (e) {} });
    state.built = true;
  }

  function onInput(e) {
    var el = e.target;
    if (el.classList && el.classList.contains('av-ajuste')) ajusterHauteurs(el);
    // Réglages de la recherche d'annonces (portails, périmètre) : préférences du poste, pas une saisie de l'avis.
    if (el.dataset && (el.dataset.veillePortail || el.dataset.veilleRayon)) {
      if (e.type !== 'change') return;
      var vo = veilleOpts();
      if (el.dataset.veillePortail) {
        vo.portails = vo.portails.filter(function (x) { return x !== el.dataset.veillePortail; });
        if (el.checked) vo.portails.push(el.dataset.veillePortail);
      } else vo.rayon = num(el.value) || 1000;
      veilleOptsSave(vo); refreshVeilleBox();
      return;
    }
    // Liste des rubriques (téléphone) : navigation, pas une saisie.
    if (el.id === 'avSecSelect') { if (e.type === 'change') showSection(el.value); return; }
    // Upload photo (input file avec data-action="photo-add")
    // NB : la délégation écoute 'input' ET 'change' ; un input file déclenche les
    // deux → on ne traite que 'change' pour éviter d'ajouter 2 fois la même photo.
    if (el.type === 'file' && el.dataset.action === 'photo-add') {
      if (e.type === 'change') handlePhotoAdd(el.files && el.files[0]);
      return;
    }
    if (el.type === 'file' && el.dataset.action === 'cadastre-pdf') {
      if (e.type === 'change') importCadastrePdf(el.files && el.files[0]);
      return;
    }
    if (el.type === 'file' && el.dataset.action === 'import-json') {
      if (e.type === 'change') { avisImportJson(el.files && el.files[0]); el.value = ''; }
      return;
    }
    // Sélecteur client (destinataire)
    if (el.tagName === 'SELECT' && el.dataset.action === 'pick-client') {
      var cid2 = el.value;
      if (!cid2) {
        setCurrentClientId('');
        state.data.metadata.client = '';
        state.data.metadata.adresseClient = '';
        state.data.metadata.emailClient = '';
        state.data.metadata.telephoneClient = '';
        showSection('metadata');
        return;
      }
      var cp = findClient(cid2);
      if (!cp) { toast('Client introuvable', true); return; }
      state.data.metadata.client = cp.nom || cp.label || '';
      state.data.metadata.adresseClient = cp.adresse || '';
      state.data.metadata.emailClient = cp.email || '';
      state.data.metadata.telephoneClient = cp.telephone || '';
      setCurrentClientId(cid2);
      showSection('metadata');
      toast('Client chargé : ' + (cp.label || cp.nom));
      return;
    }
    // Sélecteur secteur taux capi (force override)
    if (el.tagName === 'SELECT' && el.dataset.action === 'pick-capi-tier') {
      var tier = el.value;
      var sugg = suggestTauxCapi(state.data.bien || {}, tier);
      state.data.locatif = state.data.locatif || {};
      state.data.locatif.tauxCapitalisation = sugg.taux;
      state.data.locatif.tauxCapiRationale = sugg.rationale + ' [secteur forcé]';
      state.data.locatif.tauxCapiTier = sugg.tierLabel;
      state.data.locatif.tauxCapiRegion = sugg.regionLabel;
      state.data.calcul = state.data.calcul || {};
      state.data.calcul.tauxCapi = sugg.taux;
      state.data.calcul.tauxCapiRationale = sugg.rationale + ' [secteur forcé]';
      showSection(state.section);
      toast('Taux mis à jour : ' + sugg.taux.toFixed(2) + ' %');
      return;
    }
    // Toggle CRM
    if (el.type === 'checkbox' && el.dataset.action === 'toggle-crm') {
      setCrmEnabled(el.checked);
      if (el.checked) {
        toast('CRM activé — synchronisation en cours…');
        fetchCrmClients(function (res) {
          showSection('metadata');
          if (!res.ok) { toast('CRM injoignable : ' + (res.error || 'erreur inconnue'), true); return; }
          if (!res.configured) {
            alert("CRM Notion NON CONFIGURÉ côté serveur.\n\n" + (res.hint || 'Définir NOTION_TOKEN + NOTION_DB_CRM_CLIENTS dans Netlify.') + "\n\nEn attendant, tu peux utiliser la base clients locale (sans CRM).");
            return;
          }
          toast(res.items.length + ' client(s) importés du CRM');
        });
      } else {
        showSection('metadata');
        toast('CRM désactivé — mode local uniquement');
      }
      return;
    }
    // Sélecteur profil signataire (multi-sociétés)
    if (el.tagName === 'SELECT' && el.dataset.action === 'pick-sign') {
      var pid = el.value;
      if (!pid) { setCurrentSignatureId(''); showSection('signature'); return; }
      var prof = findSignature(pid);
      if (!prof) { toast('Profil introuvable', true); return; }
      state.data.signataire = Object.assign({}, defaultData().signataire, prof.data || {});
      setCurrentSignatureId(pid);
      saveSignataire(state.data.signataire); // maj legacy
      showSection('signature');
      toast('Profil chargé : ' + prof.label);
      return;
    }
    var isCb = el.type === 'checkbox';
    var val = isCb ? el.checked : el.value;
    // Toute édition de l'avis marque des données non sauvegardées (garde-fou sortie)
    // ET déclenche l'autosave local temps réel (anti-perte).
    if (window.FidiGuard) { window.FidiGuard.setDirty(); window.FidiGuard.saveHandler = fidiAvisGuardSave; }
    scheduleAvisAutoSave();
    planifierAvancement();
    if (el.dataset.p) setPath(state.data, el.dataset.p, val);
    else if (el.dataset.list) { var arr = getPath(state.data, el.dataset.list); arr[+el.dataset.idx][el.dataset.key] = val; }
    else if (el.dataset.simplelist) { getPath(state.data, el.dataset.simplelist)[+el.dataset.idx] = val; }
    else if (el.dataset.radio) {
      setPath(state.data, el.dataset.radio, val);
      // Passage cadastre simple → multiple : amorce la liste avec la parcelle unique saisie.
      if (el.dataset.radio === 'cadastre.mode' && val === 'multiple') {
        var _c = state.data.cadastre;
        if ((!_c.parcelles || !_c.parcelles.length) && (_c.section || _c.numero || num(_c.contenance))) {
          _c.parcelles = [{ section: _c.section || '', numero: _c.numero || '', feuille: _c.feuille || '', contenance: _c.contenance || '', origine: '', nue: !!(state.data.bien && isTerrain(state.data.bien.type)), zonage: _c.zonage || '', note: '' }];
        }
      }
      showSection(state.section); return;
    }
    else return;
    // Une case à cocher peut modifier la structure affichée (méthodes, inclus…) → re-render
    if (isCb) { showSection(state.section); return; }
    // Fourchette multi-méthodes : recalcul complet au blur / changement de select (pas à chaque frappe).
    if ((state.section === 'methodesv2' || state.section === 'strategie') && e.type === 'change') { showSection(state.section); return; }
    // Comparables : un choix dans une liste (neuf / ancien, état, source) peut faire entrer ou sortir le comparable du calcul.
    if (state.section === 'comparables' && el.tagName === 'SELECT' && e.type === 'change') { showSection(state.section); return; }
    refreshOutputs();
  }

  function onClick(e) {
    // Bascule Vente / Location : change metadata.nature + re-render tabs+section
    var natBtn = e.target.closest('[data-avnature]');
    if (natBtn) {
      var nat = natBtn.dataset.avnature;
      if (nat !== natureCourante()) {
        state.data.metadata.nature = nat;
        // Refresh boutons Vente/Location (toggle actif)
        var grpN = natBtn.parentNode;
        Array.prototype.forEach.call(grpN.querySelectorAll('[data-avnature]'), function (b) {
          var on = b.dataset.avnature === nat;
          b.classList.toggle('btn-warning', on);
          b.classList.toggle('btn-outline-warning', !on);
        });
        renderTabs();
        showSection(state.section);
      }
      return;
    }
    // Bascule Mode Simple / Expert : re-render de la barre d'onglets + section active
    var modeBtn = e.target.closest('[data-avmode]');
    if (modeBtn) {
      var m = modeBtn.dataset.avmode;
      if (m !== state.mode) {
        state.mode = m;
        try { localStorage.setItem('fidi:avis:mode', m); } catch (_) {}
        // Refresh les boutons Simple/Expert (toggle actif)
        var grp = modeBtn.parentNode;
        Array.prototype.forEach.call(grp.querySelectorAll('[data-avmode]'), function (b) {
          var on = b.dataset.avmode === m;
          b.classList.toggle('btn-primary', on);
          b.classList.toggle('btn-outline-primary', !on);
        });
        // Re-render tabs + section courante (les sections Expert apparaissent/disparaissent)
        renderTabs();
        showSection(state.section);
      }
      return;
    }
    var t = e.target.closest('[data-sec],[data-action],[data-listadd],[data-listdel],[data-simpleadd],[data-simpledel]');
    if (!t) return;
    if (t.dataset.sec) { showSection(t.dataset.sec); return; }
    if (t.dataset.listadd) {
      var key = t.dataset.listadd, tpl;
      if (key === 'loyers') tpl = { type: '', surface: '', loyer: '', secteur: '' };
      else if (key === 'methodesV2.lots') tpl = { libelle: '', nombre: 1, mode: 'annuel', loyerMensuel: '', semaines: '', prixSemaine: '' };
      else if (key === 'cadastre.parcelles') tpl = { section: '', numero: '', feuille: '', contenance: '', origine: '', nue: true, zonage: '', note: '' };
      else if (key === 'comparables') tpl = comparableTemplate();
      else if (key === 'expert.surfaces') tpl = { label: 'Nouvelle ligne', surface: 0, coef: 1 };
      else if (key === 'expert.contexte.composition') tpl = { niveau: 'RDC', pieces: '' };
      else tpl = { nom: '', bas: '', moyen: '', haut: '' };
      getPath(state.data, key).push(tpl); showSection(state.section); return;
    }
    if (t.dataset.listdel) { getPath(state.data, t.dataset.listdel).splice(+t.dataset.idx, 1); showSection(state.section); return; }
    if (t.dataset.simpleadd) { getPath(state.data, t.dataset.simpleadd).push(''); showSection(state.section); return; }
    if (t.dataset.simpledel) { getPath(state.data, t.dataset.simpledel).splice(+t.dataset.idx, 1); showSection(state.section); return; }
    var a = t.dataset.action;
    if (a === 'prev') navSection(-1);
    else if (a === 'next') navSection(1);
    else if (a === 'toggle-preview') togglePreview();
    else if (a === 'new') doNew();
    else if (a === 'prefill') doPrefill();
    else if (a === 'save') doSave();
    else if (a === 'dossiers') { if (window.AvisDossiers) { avisAutoSaveNow(); window.AvisDossiers.ouvrir(); } else doCloud(); }
    else if (a === 'cloud') doCloud();
    else if (a === 'history') doHistory();
    else if (a === 'export-json') avisExportJson();
    else if (a === 'partager') doPartager();
    else if (a === 'facturer') doFacturer();
    else if (a === 'load') doLoad();
    else if (a === 'delete') doDelete();
    else if (a === 'save-sign') { if (saveSignataire(state.data.signataire)) toast('Signataire mémorisé'); }
    else if (a === 'load-sign') {
      var mem = loadSignataire();
      if (!mem) { toast('Aucun signataire mémorisé', true); return; }
      state.data.signataire = Object.assign({}, defaultData().signataire, mem);
      showSection('signature');
      toast('Signataire rechargé');
    }
    else if (a === 'save-sign-as') {
      var lbl = prompt('Nom du profil (ex : « OPTIMMO DOM — Fort-de-France ») :',
        (state.data.signataire && (state.data.signataire.societe || state.data.signataire.nom)) || 'Nouveau profil');
      if (!lbl) return;
      var nid = saveSignatureAs(lbl, state.data.signataire);
      setCurrentSignatureId(nid);
      saveSignataire(state.data.signataire); // maj legacy pour rétrocompat
      showSection('signature');
      toast('Profil enregistré : ' + lbl);
    }
    else if (a === 'update-sign') {
      var cid = currentSignatureId();
      if (!cid) { toast('Aucun profil courant', true); return; }
      var prof = findSignature(cid);
      var nlbl = prompt('Renommer le profil (laisser tel quel pour ne pas changer) :', prof ? prof.label : '');
      if (nlbl === null) return;
      if (updateSignature(cid, state.data.signataire, nlbl || undefined)) {
        saveSignataire(state.data.signataire);
        showSection('signature');
        toast('Profil mis à jour');
      } else toast('Profil introuvable', true);
    }
    else if (a === 'save-client-as') {
      var cliData = {
        nom: (state.data.metadata && state.data.metadata.client) || '',
        adresse: (state.data.metadata && state.data.metadata.adresseClient) || '',
        email: (state.data.metadata && state.data.metadata.emailClient) || '',
        telephone: (state.data.metadata && state.data.metadata.telephoneClient) || '',
      };
      var cLbl = prompt('Nom du profil client (ex : « M. Dupont — Fort-de-France »):',
        cliData.nom || 'Nouveau client');
      if (!cLbl) return;
      var cid = saveClientAs(Object.assign({ label: cLbl }, cliData));
      setCurrentClientId(cid);
      showSection('metadata');
      toast('Client enregistré : ' + cLbl);
    }
    else if (a === 'update-client') {
      var uid = currentClientId();
      if (!uid) { toast('Aucun client courant', true); return; }
      if (isCrmClient(uid)) { alert('Ce client vient du CRM Notion. Modifiez-le directement dans Notion, puis « Synchroniser CRM ».'); return; }
      var uprof = findClient(uid);
      var uLbl = prompt('Renommer le client (laisser tel quel pour ne pas changer) :', uprof ? uprof.label : '');
      if (uLbl === null) return;
      var upatch = {
        nom: (state.data.metadata && state.data.metadata.client) || '',
        adresse: (state.data.metadata && state.data.metadata.adresseClient) || '',
        email: (state.data.metadata && state.data.metadata.emailClient) || '',
        telephone: (state.data.metadata && state.data.metadata.telephoneClient) || '',
      };
      if (updateClient(uid, upatch, uLbl || undefined)) {
        showSection('metadata');
        toast('Client mis à jour');
      } else toast('Client introuvable', true);
    }
    else if (a === 'del-client') {
      var did2 = currentClientId();
      if (!did2) { toast('Aucun client courant', true); return; }
      if (isCrmClient(did2)) { alert('Ce client vient du CRM Notion — suppression seulement possible dans Notion.'); return; }
      var dp2 = findClient(did2);
      if (!confirm('Supprimer le client « ' + (dp2 ? dp2.label : did2) + ' » ?')) return;
      deleteClient(did2);
      setCurrentClientId('');
      showSection('metadata');
      toast('Client supprimé');
    }
    else if (a === 'recalc-capi') {
      var sugg2 = suggestTauxCapi(state.data.bien || {});
      state.data.locatif = state.data.locatif || {};
      state.data.locatif.tauxCapitalisation = sugg2.taux;
      state.data.locatif.tauxCapiRationale = sugg2.rationale;
      state.data.locatif.tauxCapiTier = sugg2.tierLabel;
      state.data.locatif.tauxCapiRegion = sugg2.regionLabel;
      state.data.calcul = state.data.calcul || {};
      state.data.calcul.tauxCapi = sugg2.taux;
      state.data.calcul.tauxCapiRationale = sugg2.rationale;
      showSection(state.section);
      toast('Taux auto : ' + sugg2.taux.toFixed(2) + ' % (' + sugg2.tierLabel + ')');
    }
    else if (a === 'crm-sync') {
      toast('Synchronisation CRM…');
      fetchCrmClients(function (res) {
        if (!res.ok) { toast('CRM injoignable : ' + (res.error || 'erreur inconnue'), true); return; }
        if (!res.configured) {
          alert("CRM Notion NON CONFIGURÉ côté serveur.\n\n" + (res.hint || 'Définir NOTION_TOKEN + NOTION_DB_CRM_CLIENTS dans Netlify.'));
          return;
        }
        showSection('metadata');
        toast(res.items.length + ' client(s) importés du CRM');
      });
    }
    else if (a === 'crm-create') {
      var cliCreate = {
        nom: (state.data.metadata && state.data.metadata.client) || '',
        adresse: (state.data.metadata && state.data.metadata.adresseClient) || '',
        email: (state.data.metadata && state.data.metadata.emailClient) || '',
        telephone: (state.data.metadata && state.data.metadata.telephoneClient) || '',
      };
      if (!cliCreate.nom && !cliCreate.email) { toast('Renseigner au moins Nom ou Email', true); return; }
      toast('Création dans le CRM Notion…');
      fetch('/api/crm-clients', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(cliCreate),
      })
        .then(function (r) { return r.json().then(function (j) { return { j: j, ok: r.ok, http: r.status }; }); })
        .then(function (res) {
          if (!res.ok) {
            alert('Échec création CRM : ' + (res.j && res.j.error || 'HTTP ' + res.http) + (res.j && res.j.hint ? '\n\n' + res.j.hint : ''));
            return;
          }
          toast('Client créé dans le CRM Notion');
          fetchCrmClients(function () { showSection('metadata'); });
        })
        .catch(function (e) { toast('Erreur réseau : ' + e.message, true); });
    }
    else if (a === 'del-sign') {
      var did = currentSignatureId();
      if (!did) { toast('Aucun profil courant', true); return; }
      var dprof = findSignature(did);
      if (!confirm('Supprimer le profil « ' + (dprof ? dprof.label : did) + ' » ? (les infos actuellement affichées restent modifiables)')) return;
      deleteSignature(did);
      setCurrentSignatureId('');
      showSection('signature');
      toast('Profil supprimé');
    }
    else if (a === 'etat-preset') {
      var pv = num(t.dataset.preset);
      VET_COMPOSANTS.forEach(function (cmp) { state.data.etat.composants[cmp.key] = pv; });
      state.data.etat.vetusteManuel = '';
      showSection('etat');
    }
    else if (a === 'unlock-loyers') { state.data.__loyersUnlocked = true; showSection('loyers'); return; }
    else if (a === 'import-dvf') importDvf();
    else if (a === 'toggle-paste') { var w = document.getElementById('avPasteWrap'); if (w) w.style.display = w.style.display === 'none' ? 'block' : 'none'; }
    else if (a === 'parse-paste') parsePaste();
    else if (a === 'photo-del') { handlePhotoDelete(+t.dataset.idx); return; }
    else if (a === 'cadastre-ign') prefillCadastreIgn();
    else if (a === 'veille-annonces') launchVeille();
    else if (a === 'veille-add') addVeilleItem(+t.dataset.veilleIdx);
    else if (a === 'aller') showSection(t.dataset.sec);
    else if (a === 'veille-add-all') addVeilleAll();
    else if (a === 'veille-clear') { veilleMem = null; stopVeillePoll(); refreshVeilleBox(); }
    else if (a === 'import-extension') openExtensionImport();
    else if (a === 'ext-refresh') loadExtensionInbox();
    else if (a === 'ext-set-token') setExtensionToken();
    else if (a === 'ext-import-selected') importSelectedFromExt();
    else if (a === 'ext-clear-inbox') clearExtensionInbox();
    else if (a === 'import-extension-loyers') openExtensionImportLoyers();
    else if (a === 'ext-refresh-loyers') loadExtensionInboxLoyers();
    else if (a === 'ext-set-token-loyers') setExtensionTokenLoyers();
    else if (a === 'ext-import-selected-loyers') importSelectedLoyersFromExt();
    else if (a === 'pdf') exportPdf();
    else if (a === 'pdf-server') doExportPdfServer();
  }

  // ── Veille annonces (LOT B/C) ───────────────────────────────────────────────
  // État transitoire (non persisté dans l'avis sauvegardé) : dernier résultat + timer polling.
  var veilleMem = null;      // { statut, job_id, resultats } | { statut:'indisponible', ... }
  var veillePoll = null;     // id setTimeout
  var veillePollN = 0;

  function stopVeillePoll() { if (veillePoll) { clearTimeout(veillePoll); veillePoll = null; } veillePollN = 0; }

  function refreshVeilleBox() {
    var box = document.getElementById('avVeilleBox');
    if (box) box.innerHTML = renderVeilleBox();
  }

  // Construit les critères depuis le bien courant.
  function veilleCriteres() {
    var b = state.data.bien || {};
    var lieuDit = (state.data.metadata && state.data.metadata.lieuDit) || '';
    var terrainSurf = num(getPath(state.data, 'expert.sc.terrain.surfTotale'));
    var estTerrain = (typeof isTerrain === 'function' && isTerrain(b.type)) || (!num(b.surfaceCarrez) && !!terrainSurf);
    var pt = veillePoint(), o = veilleOpts();
    return {
      commune: b.commune || '',
      quartier: lieuDit || '',
      code_postal: b.cp || '',
      type_bien: b.type || (estTerrain ? 'terrain' : 'maison'),
      surface_hab: (typeof isTerrain === 'function' && isTerrain(b.type)) ? null : (num(b.surfaceCarrez) || null),
      surface_terrain: terrainSurf || ((typeof isTerrain === 'function' && isTerrain(b.type)) ? (contenanceTotale(state.data.cadastre) || num(b.surfaceCarrez) || null) : null),
      budget_indicatif: num(b.prixVente) || null,
      inclure_terrains: !!estTerrain || !!terrainSurf,
      lat: pt.lat, lon: pt.lon, rayon_m: o.rayon, portails: o.portails,
    };
  }

  // ── Recherche d'annonces : réglages (portails, rayon) et liens directs ─────────
  var VEILLE_PORTAILS = [
    { id: 'leboncoin', nom: 'Leboncoin', domaine: 'leboncoin.fr' },
    { id: 'seloger', nom: 'SeLoger', domaine: 'seloger.com' },
    { id: 'bienici', nom: 'Bien\'ici', domaine: 'bienici.com' },
    { id: 'logicimmo', nom: 'Logic-Immo', domaine: 'logic-immo.com' },
    { id: 'pap', nom: 'PAP', domaine: 'pap.fr' },
    { id: 'figaro', nom: 'Figaro Immo', domaine: 'immobilier.lefigaro.fr' },
    { id: 'domimmo', nom: 'DomImmo', domaine: 'domimmo.com' }
  ];
  var VEILLE_RAYONS = [[500, '500 m'], [1000, '1 km'], [2000, '2 km'], [5000, '5 km']];
  function veilleOpts() {
    var o = null;
    try { o = JSON.parse(localStorage.getItem('fidi:veille:opts') || 'null'); } catch (e) {}
    var ids = VEILLE_PORTAILS.map(function (p) { return p.id; });
    var portails = (o && Array.isArray(o.portails) ? o.portails : ['leboncoin', 'seloger', 'bienici', 'logicimmo', 'domimmo']).filter(function (x) { return ids.indexOf(x) >= 0; });
    var rayon = o && num(o.rayon) ? num(o.rayon) : 1000;
    return { portails: portails, rayon: rayon };
  }
  function veilleOptsSave(o) { try { localStorage.setItem('fidi:veille:opts', JSON.stringify(o)); } catch (e) {} }
  // Position du bien : celle de l'avis (rubrique Localisation), sinon celle de l'étude en cours.
  function veillePoint() {
    var l = (state.data && state.data.loc) || {}, e = (window.__fidiData && window.__fidiData.localisation) || {};
    var lat = num(l.lat) || num(e.lat), lon = num(l.lon) || num(e.lon);
    return (lat || lon) ? { lat: lat, lon: lon } : { lat: null, lon: null };
  }
  function veilleFamille(type) {
    var t = String(type || '').toLowerCase();
    if (t.indexOf('terrain') >= 0) return 'terrain';
    if (/appart|studio|duplex/.test(t)) return 'appartement';
    if (/maison|villa/.test(t)) return 'maison';
    return '';
  }
  // Liens qui ouvrent la recherche sur chaque portail choisi. Seuls Leboncoin (rayon autour du bien)
  // et Bien'ici (commune) acceptent une adresse construite ; les autres passent par une recherche web.
  function veilleLiens(c) {
    var o = veilleOpts(), fam = veilleFamille(c.type_bien);
    var slug = String(c.commune || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    var mot = fam || 'immobilier';
    var out = [];
    o.portails.forEach(function (id) {
      var p = VEILLE_PORTAILS.filter(function (x) { return x.id === id; })[0]; if (!p) return;
      var url = '', precision = '';
      if (id === 'leboncoin') {
        var n = fam === 'maison' ? 1 : fam === 'appartement' ? 2 : fam === 'terrain' ? 3 : 0;
        if (c.lat && c.lon && c.commune) {
          url = 'https://www.leboncoin.fr/recherche?category=9&locations=' + encodeURIComponent(c.commune + (c.code_postal ? '_' + c.code_postal : '')) +
            '__' + Number(c.lat).toFixed(5) + '_' + Number(c.lon).toFixed(5) + '_' + o.rayon + (n ? '&real_estate_type=' + n : '');
          precision = 'rayon ' + (o.rayon >= 1000 ? (o.rayon / 1000) + ' km' : o.rayon + ' m');
        } else if (slug && c.code_postal) {
          url = 'https://www.leboncoin.fr/cl/ventes_immobilieres/cp_' + slug + '_' + c.code_postal + (n ? '/real_estate_type:' + n : '');
          precision = 'commune';
        }
      } else if (id === 'bienici' && slug && c.code_postal) {
        url = 'https://www.bienici.com/recherche/achat/' + slug + '-' + c.code_postal + (fam ? '/' + fam : '');
        precision = 'commune';
      }
      if (!url) {
        url = 'https://www.google.com/search?q=' + encodeURIComponent('site:' + p.domaine + ' ' + mot + ' vente ' + [c.commune, c.code_postal].filter(Boolean).join(' '));
        precision = 'recherche web';
      }
      out.push({ id: id, nom: p.nom, url: url, precision: precision });
    });
    return out;
  }
  function renderVeilleOptions() {
    var o = veilleOpts(), c = veilleCriteres(), liens = c.commune ? veilleLiens(c) : [];
    return '<div class="av-box av-veille-opts" style="background:#f6f9ff;border:1px solid #c9d9f5;margin-bottom:.5rem;">' +
      '<div class="av-box-title">Recherche d\'annonces — portails et périmètre</div>' +
      '<div style="display:flex;flex-wrap:wrap;gap:.35rem .9rem;align-items:center;">' +
        VEILLE_PORTAILS.map(function (p) {
          return '<label style="display:inline-flex;align-items:center;gap:.3rem;font-size:.82rem;cursor:pointer;min-height:32px;"><input type="checkbox" data-veille-portail="' + p.id + '"' + (o.portails.indexOf(p.id) >= 0 ? ' checked' : '') + '/> ' + esc(p.nom) + '</label>';
        }).join('') +
      '</div>' +
      '<div style="display:flex;flex-wrap:wrap;gap:.5rem;align-items:center;margin-top:.4rem;font-size:.82rem;">' +
        '<label for="avVeilleRayon" style="font-weight:600;">Périmètre autour du bien</label>' +
        '<select id="avVeilleRayon" data-veille-rayon="1" style="width:auto;padding:.3rem .5rem;border:1px solid #ced4da;border-radius:6px;">' +
          VEILLE_RAYONS.map(function (r) { return '<option value="' + r[0] + '"' + (r[0] === o.rayon ? ' selected' : '') + '>' + r[1] + '</option>'; }).join('') +
        '</select>' +
        '<span class="text-muted">' + (c.lat && c.lon ? 'position du bien connue' : 'position du bien inconnue : recherche sur la commune (renseignez « Localisation & risques »)') + '</span>' +
      '</div>' +
      (liens.length ? '<div style="margin-top:.5rem;font-size:.82rem;"><b>Ouvrir la recherche sur le portail :</b> ' +
        liens.map(function (l) { return '<a href="' + esc(l.url) + '" target="_blank" rel="noopener" class="btn btn-sm btn-outline-primary" style="margin:.15rem .15rem 0 0;">' + esc(l.nom) + ' <span style="font-weight:400;opacity:.8;">· ' + esc(l.precision) + '</span> ↗</a>'; }).join('') +
        '<div class="av-tip" style="margin-top:.3rem;">Le portail affiche toutes ses annonces. Reportez celles qui vous intéressent avec « Coller une annonce » ou l\'extension.</div></div>' : '') +
      '</div>';
  }

  function launchVeille() {
    var c = veilleCriteres();
    if (!c.commune) { toast('Renseignez au moins la commune du bien', true); return; }
    if (!c.portails.length) { toast('Cochez au moins un portail', true); return; }
    stopVeillePoll();
    veilleMem = { statut: 'en_cours', job_id: null };
    refreshVeilleBox();
    toast('Recherche des annonces similaires…');
    fetch('/api/annonces', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify(c),
    })
      .then(function (r) {
        if (r.status === 401) return { statut: 'erreur', raison: 'connexion requise : ouvrez votre compte puis relancez' };
        return r.json();
      })
      .then(function (j) {
        if (j.statut === 'indisponible') { veilleMem = j; refreshVeilleBox(); return; }
        if (j.statut === 'erreur' && j.raison && !j.resultats) { veilleMem = j; refreshVeilleBox(); if (window.Compte && /connexion/.test(j.raison)) window.Compte.open(); return; }
        // Mode synchrone : le POST renvoie directement les résultats (statut termine/erreur + resultats).
        if (j.resultats || j.statut === 'termine' || j.statut === 'erreur') {
          veilleMem = j; refreshVeilleBox();
          var res = j.resultats || {};
          var n = (res.comparables || []).length + (res.terrains || []).length + (res.bien_sujet_expose || []).length;
          if (j.statut === 'erreur') toast('Erreur veille : ' + (j.erreur || ''), true);
          else toast(n + ' annonce(s) trouvée(s)');
          return;
        }
        // Compat ancien mode asynchrone (job + polling) si jamais réactivé côté serveur.
        if (!j.job_id) { veilleMem = { statut: 'erreur', raison: j.error || 'Réponse inattendue' }; refreshVeilleBox(); return; }
        veilleMem = { statut: 'en_cours', job_id: j.job_id };
        veillePoll = setTimeout(function () { pollVeille(j.job_id); }, 4000);
        refreshVeilleBox();
      })
      .catch(function (e) { veilleMem = { statut: 'erreur', raison: e.message }; refreshVeilleBox(); });
  }

  function pollVeille(jobId) {
    veillePollN++;
    fetch('/api/annonces?job_id=' + encodeURIComponent(jobId), { credentials: 'same-origin', headers: { 'Accept': 'application/json' } })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        var st = j.statut || 'inconnu';
        if (st === 'en_cours' && veillePollN < 60) {   // ~4 min max (60 × 4 s)
          veillePoll = setTimeout(function () { pollVeille(jobId); }, 4000);
          return;
        }
        stopVeillePoll();
        veilleMem = j;                                  // { statut, job_id, resultats, ... }
        refreshVeilleBox();
        var res = j.resultats || {};
        var n = (res.comparables || []).length + (res.terrains || []).length + (res.bien_sujet_expose || []).length;
        if (st === 'termine') toast(n + ' annonce(s) trouvée(s)');
        else if (st === 'inconnu') toast('Job expiré, relancez la recherche', true);
        else if (st === 'erreur') toast('Erreur veille : ' + (j.erreur || ''), true);
      })
      .catch(function () {
        if (veillePollN < 60) { veillePoll = setTimeout(function () { pollVeille(jobId); }, 4000); }
        else { stopVeillePoll(); veilleMem = { statut: 'erreur', raison: 'réseau' }; refreshVeilleBox(); }
      });
  }

  // Toutes les annonces trouvées, à plat, pour l'affichage + import.
  function veilleItems() {
    var res = (veilleMem && veilleMem.resultats) || {};
    return []
      .concat((res.bien_sujet_expose || []).map(function (x) { return Object.assign({ __grp: 'sujet' }, x); }))
      .concat((res.comparables || []).map(function (x) { return Object.assign({ __grp: 'comparable' }, x); }))
      .concat((res.terrains || []).map(function (x) { return Object.assign({ __grp: 'terrain' }, x); }));
  }

  function renderVeilleBox() { return renderVeilleOptions() + renderVeilleEtat(); }
  function renderVeilleEtat() {
    if (!veilleMem) return '';
    var s = veilleMem.statut;
    if (s === 'en_cours') {
      return '<div class="av-box" style="background:#eef4ff;border:1px solid #b6d0ff;">' +
        '<span class="spinner-border spinner-border-sm me-2" role="status"></span>' +
        'Recherche des annonces en cours sur les portails choisis… (10 à 20 secondes)' +
        '</div>';
    }
    if (s === 'indisponible') {
      return '<div class="av-box" style="background:#fff8e6;border:1px solid #ffe08a;">' +
        '<b>Recherche automatique non activée.</b> La clé de recherche (SEARCH_API_KEY) n\'est pas encore configurée côté serveur. ' +
        'En attendant, utilisez l\'<b>extension FIDI ACM</b> (gratuite) via « Importer depuis l\'extension », ou « Coller une annonce ».' +
        '<div class="small text-muted mt-1">Pour activer la recherche automatique : ajouter la variable SEARCH_API_KEY (Brave Search, palier gratuit) dans Netlify.</div>' +
        '</div>';
    }
    if (s === 'erreur' || s === 'inconnu') {
      return '<div class="av-box" style="background:#fdecec;border:1px solid #f5b5b5;">' +
        'Recherche interrompue' + (veilleMem.raison ? ' (' + esc(veilleMem.raison) + ')' : (veilleMem.erreur ? ' (' + esc(veilleMem.erreur) + ')' : '')) + '. ' +
        '<button class="btn btn-sm btn-outline-primary ms-2" data-action="veille-annonces">Relancer</button></div>';
    }
    // terminé
    var items = veilleItems();
    var res = veilleMem.resultats || {};
    var st = res.stats || {};
    var constat = renderConstatMarche(st, items);
    if (!items.length) {
      return constat + '<div class="av-box" style="background:#f4f6fa;"><b>Aucune annonce trouvée automatiquement.</b> ' + esc(res.motif || '') + ' ' +
        'Ouvrez la recherche sur un portail avec les boutons ci-dessus, puis utilisez « Coller une annonce ». ' +
        '<button class="btn btn-sm btn-outline-primary ms-2" data-action="veille-annonces">Relancer</button></div>';
    }
    var rows = items.map(function (a, i) {
      var grpBadge = a.__grp === 'sujet'
        ? '<span style="background:#dc3545;color:#fff;font-size:.55rem;font-weight:700;border-radius:3px;padding:1px 5px;">BIEN SUJET ?</span>'
        : a.__grp === 'terrain'
          ? '<span style="background:#6c757d;color:#fff;font-size:.55rem;font-weight:700;border-radius:3px;padding:1px 5px;">TERRAIN</span>'
          : '<span style="background:#0d6efd;color:#fff;font-size:.55rem;font-weight:700;border-radius:3px;padding:1px 5px;">ANNONCE</span>';
      // Proximité : un quartier situé dans le périmètre est cité dans l'annonce, sinon seule la commune est sûre.
      grpBadge += a.proche
        ? ' <span style="background:#198754;color:#fff;font-size:.55rem;font-weight:700;border-radius:3px;padding:1px 5px;" title="Quartier situé dans le périmètre choisi">DANS LE PÉRIMÈTRE · ' + esc(String(a.quartier || '').toUpperCase()) + '</span>'
        : ' <span style="background:#eceff4;color:#525c6d;font-size:.55rem;font-weight:700;border-radius:3px;padding:1px 5px;" title="Le portail ne publie pas l\'adresse : seule la commune est certaine">COMMUNE</span>';
      if (a.neuf) grpBadge += ' <span style="background:#b8860b;color:#fff;font-size:.55rem;font-weight:700;border-radius:3px;padding:1px 5px;">NEUF ?</span>';
      var sim = (a.similarite != null) ? '<span title="Similarité estimée" style="font-weight:700;color:' + (a.similarite >= 60 ? '#198754' : a.similarite >= 40 ? '#b8860b' : '#999') + ';">' + a.similarite + '/100</span>' : '';
      var pM2 = a.prix_m2 ? fmt(a.prix_m2) + ' €/m²' : (a.prix_m2_terrain ? fmt(a.prix_m2_terrain) + ' €/m² terrain' : '—');
      var meta = [];
      if (a.surface_hab) meta.push(fmt(a.surface_hab) + ' m²');
      if (a.surface_terrain) meta.push('terrain ' + fmt(a.surface_terrain) + ' m²');
      if (a.chambres) meta.push(a.chambres + ' ch.');
      if (a.piscine) meta.push('piscine');
      if (a.vue_mer) meta.push('vue mer');
      var horsCible = a.hors_cible ? ' <span style="color:#dc3545;font-size:.7rem;" title="Hors cible (pieds dans l\'eau ou prix aberrant)">⚠ hors cible</span>' : '';
      var deja = veilleDejaLa(a);
      return '<div class="av-veille-ligne' + (deja ? ' av-veille-ajoutee' : '') + '">' +
        (deja
          ? '<button class="btn btn-sm btn-success av-veille-btn" data-action="veille-add" data-veille-idx="' + i + '" aria-pressed="true" title="Ajoutée aux comparables — cliquer pour la retirer"><i class="bi bi-check-lg"></i><span class="visually-hidden">Ajoutée aux comparables</span></button>'
          : '<button class="btn btn-sm btn-outline-success av-veille-btn" data-action="veille-add" data-veille-idx="' + i + '" aria-pressed="false" title="Ajouter aux comparables"><i class="bi bi-plus-lg"></i><span class="visually-hidden">Ajouter aux comparables</span></button>') +
        '<div style="flex:1;min-width:0;">' +
          '<div style="display:flex;gap:.4rem;align-items:center;flex-wrap:wrap;">' + grpBadge + sim +
            '<span style="font-size:.7rem;color:#666;">' + esc(a.source || '') + '</span>' + horsCible + '</div>' +
          '<div style="font-size:.85rem;">' + (a.prix ? '<b>' + fmt(a.prix) + ' €</b>' : 'prix ?') + ' · ' + pM2 +
            (meta.length ? ' · ' + esc(meta.join(' · ')) : '') + '</div>' +
          (a.description_courte ? '<div style="font-size:.72rem;color:#888;">' + esc(a.description_courte) + '</div>' : '') +
          '<a href="' + esc(a.url) + '" target="_blank" rel="noopener" style="font-size:.7rem;">' + (a.page_resultats ? 'Voir la page du portail où elle figure ↗' : 'Voir l\'annonce ↗') + '</a>' +
        '</div></div>';
    }).join('');
    return constat +
      '<div class="av-box">' +
      '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:.3rem;">' +
        '<b>' + items.length + ' annonce(s) trouvée(s)' + (function () { var n = items.filter(veilleDejaLa).length; return n ? ' · <span class="av-veille-compte"><i class="bi bi-check-lg"></i> ' + n + ' ajoutée' + (n > 1 ? 's' : '') + ' aux comparables</span>' : ''; })() + '</b>' +
        '<span>' +
          '<button class="btn btn-sm btn-outline-success" data-action="veille-add-all"><i class="bi bi-plus-lg"></i> Tout ajouter</button> ' +
          '<button class="btn btn-sm btn-outline-secondary" data-action="veille-clear">Effacer</button> ' +
          '<button class="btn btn-sm btn-outline-primary" data-action="veille-annonces">Relancer</button>' +
        '</span>' +
      '</div>' +
      '<div class="av-tip" style="margin-bottom:.3rem;">Annonces lues dans les résultats de recherche des portails choisis (type, surface, prix affiché). ' +
        (res.quartiers && res.quartiers.length ? 'Quartiers dans le périmètre : ' + esc(res.quartiers.slice(0, 8).map(function (q) { return q.nom; }).join(', ')) + '. ' : '') +
        'La liste n\'est pas complète et le lien mène à la page du portail : vérifiez chaque annonce avant de l\'inclure.</div>' +
      rows +
      '</div>';
  }

  function renderConstatMarche(st, items) {
    var pm = st.prix_m2, pt = st.prix_m2_terrain;
    if (!pm && !pt) return '';
    function line(lbl, s, unit) {
      if (!s) return '';
      return '<div style="font-size:.82rem;">' + lbl + ' : <b>' + fmt(s.mediane) + ' ' + unit + '</b> médian ' +
        '<span style="color:#888;">(' + fmt(s.min) + '–' + fmt(s.max) + ', n=' + s.n + ')</span></div>';
    }
    return '<div class="av-box" style="background:#eaf7ee;border:1px solid #b6e0c2;margin-bottom:.5rem;">' +
      '<div class="av-box-title">Constat marché (annonces en ligne)</div>' +
      line('Bâti', pm, '€/m²') + line('Terrain', pt, '€/m²') +
      '<div class="av-tip" style="margin-top:.3rem;">Prix <b>affichés</b> (annonces), non des prix de vente réalisés (≠ DVF). Ordre de grandeur pour situer le marché, à confronter aux ventes DVF.</div>' +
      '</div>';
  }

  // Une annonce trouvée devient un comparable. Plusieurs annonces peuvent venir de la même page
  // de portail : elles se distinguent par leur prix et leur surface, pas par leur lien.
  function veilleCle(lien, prix, surface) { return String(lien || '') + '|' + (num(prix) || '') + '|' + (num(surface) || ''); }
  function veilleSurface(a) { return a.surface_hab || (a.nature === 'terrain' ? a.surface_terrain : '') || ''; }
  function veilleDejaLa(a) {
    var k = veilleCle(a.url, a.prix, veilleSurface(a));
    return (state.data.comparables || []).some(function (c) { return veilleCle(c.lien, c.prix, c.surface) === k; });
  }
  function veilleVersComparable(a) {
    var portail = VEILLE_PORTAILS.filter(function (p) { return String(a.source || '').indexOf(p.domaine) >= 0; })[0];
    var source = portail ? portail.nom.replace('\'', '’') : 'Autre';
    if (PORTAILS.indexOf(source) < 0) source = 'Autre';
    return comparableTemplate({
      nature: 'annonce',
      source: source,
      type: [a.type && a.type !== 'bien' && a.type !== 'Bien' ? String(a.type) : '', a.pieces ? a.pieces + ' p.' : ''].filter(Boolean).join(' '),
      secteur: a.quartier || a.commune || '',
      surface: veilleSurface(a),
      prix: a.prix || '',
      lien: a.url || '',
      // « Neuf ? » repéré dans l'annonce : proposé comme neuf, à confirmer (un comparable neuf sort du calcul d'un bien ancien).
      segment: a.neuf ? 'neuf' : '',
      note: 'Veille auto ' + (a.date_releve || '') + (portail && !PORTAILS.some(function (x) { return x === source; }) ? ' · ' + portail.nom : '') +
        (a.proche ? ' · dans le périmètre' : ' · commune'),
      // Hors cible : jamais inclus d'office. Un terrain trouvé n'entre dans le calcul que si le bien évalué est lui-même un terrain.
      inclus: !a.hors_cible && (a.__grp !== 'terrain' || isTerrain((state.data.bien || {}).type))
    });
  }

  function addVeilleItem(idx) {
    var a = veilleItems()[idx];
    if (!a) return;
    // Second clic sur une annonce déjà cochée : elle est retirée des comparables.
    if (veilleDejaLa(a)) {
      var k = veilleCle(a.url, a.prix, veilleSurface(a));
      state.data.comparables = (state.data.comparables || []).filter(function (c) { return veilleCle(c.lien, c.prix, c.surface) !== k; });
      toast('Annonce retirée des comparables');
    } else {
      state.data.comparables.push(veilleVersComparable(a));
      toast('Annonce ajoutée aux comparables');
    }
    if (window.FidiGuard) window.FidiGuard.setDirty();
    scheduleAvisAutoSave();
    redessinerSurPlace();
  }
  // Redessine la rubrique affichée sans déplacer la page (la liste des annonces est longue : on y garde sa place).
  function redessinerSurPlace() {
    var c = document.getElementById('avFormContent');
    if (!c) { showSection(state.section); return; }
    var pos = [];
    for (var n = c; n && n !== document.body; n = n.parentElement) pos.push([n, n.scrollTop]);
    c.innerHTML = renderSection(state.section);
    refreshOutputs();
    try { majAvancement(); } catch (e) {}
    pos.forEach(function (x) { x[0].scrollTop = x[1]; });
  }

  function addVeilleAll() {
    var avant = (state.data.comparables || []).length;
    veilleItems().forEach(function (a) { if (!veilleDejaLa(a)) state.data.comparables.push(veilleVersComparable(a)); });
    toast(((state.data.comparables || []).length - avant) + ' annonce(s) ajoutée(s)');
    if (window.FidiGuard) window.FidiGuard.setDirty();
    scheduleAvisAutoSave();
    redessinerSurPlace();
  }

  // ── Profils territoriaux (miroir compact de _territoires.mjs, LOT F) ────────────
  // Miroir de _territoires.mjs (droits/fiscalité + coûts construction + prime rareté + taux capi).
  var TERR = {
    "972": { libelle: 'Martinique', droits: 5.80, notaire: 1.0, tva: 8.5, hono: 5, cout: { shon: 2200, annexes: 600 }, prime: { bas: 0, central: 3, haut: 5 }, taux: { bas: 6.0, central: 6.5, haut: 7.0 }, fisc: 'TVA 8,5 % (DOM) ; régime de droit commun. À confirmer.' },
    "971": { libelle: 'Guadeloupe', droits: 5.80, notaire: 1.0, tva: 8.5, hono: 5, cout: { shon: 2200, annexes: 600 }, prime: { bas: 0, central: 3, haut: 5 }, taux: { bas: 6.0, central: 6.5, haut: 7.0 }, fisc: 'TVA 8,5 % (DOM) ; régime de droit commun. À confirmer.' },
    "973": { libelle: 'Guyane', droits: 5.80, notaire: 1.0, tva: 8.5, hono: 5, cout: { shon: 2300, annexes: 650 }, prime: { bas: 0, central: 2, haut: 5 }, taux: { bas: 6.5, central: 7.0, haut: 7.5 }, fisc: 'TVA 8,5 % (DOM) ; régime de droit commun. À confirmer.' },
    "974": { libelle: 'La Réunion', droits: 5.80, notaire: 1.0, tva: 8.5, hono: 5, cout: { shon: 2200, annexes: 600 }, prime: { bas: 0, central: 3, haut: 6 }, taux: { bas: 5.5, central: 6.0, haut: 6.5 }, fisc: 'TVA 8,5 % (DOM) ; régime de droit commun. À confirmer.' },
    "976": { libelle: 'Mayotte', droits: 5.80, notaire: 1.0, tva: 0, hono: 5, cout: { shon: 2400, annexes: 700 }, prime: { bas: 0, central: 3, haut: 6 }, taux: { bas: 6.5, central: 7.0, haut: 7.5 }, fisc: 'Régime fiscal spécifique. À confirmer.' },
    "977": { libelle: 'Saint-Barthélemy', droits: 5.0, notaire: 1.5, tva: 0, hono: 5, cout: { shon: 7000, annexes: 1500 }, prime: { bas: 10, central: 15, haut: 20 }, taux: { bas: 3.5, central: 4.0, haut: 4.5 }, fisc: "Pas de TVA ni de taxe foncière pour les résidents fiscaux de la Collectivité ; plus-value selon le régime local. À confirmer." },
    "978": { libelle: 'Saint-Martin', droits: 5.0, notaire: 1.5, tva: 0, hono: 5, cout: { shon: 4500, annexes: 1200 }, prime: { bas: 5, central: 10, haut: 15 }, taux: { bas: 4.0, central: 4.5, haut: 5.0 }, fisc: 'Collectivité : régime fiscal spécifique. À confirmer.' },
    "metropole": { libelle: 'Métropole', droits: 5.80, notaire: 1.0, tva: 20, hono: 5, cout: { shon: 2000, annexes: 550 }, prime: { bas: 0, central: 0, haut: 5 }, taux: { bas: 4.0, central: 5.0, haut: 6.0 }, fisc: 'TVA 20 % ; régime de droit commun. À confirmer.' },
  };
  function terrPourCp(cp) {
    cp = String(cp || '').trim();
    if (cp === '97133') return TERR['977'];
    if (cp === '97150') return TERR['978'];
    var pre = ['971', '972', '973', '974', '976'];
    for (var i = 0; i < pre.length; i++) if (cp.indexOf(pre[i]) === 0) return TERR[pre[i]];
    return TERR['metropole'];
  }

  // Coût global acquéreur pour un prix net vendeur donné.
  function coutAcquereur(netVendeur, terr, honoPct, honoCharge) {
    netVendeur = num(netVendeur);
    var hono = netVendeur * honoPct / 100;
    var tvaHono = hono * terr.tva / 100;
    var honoTTC = hono + tvaHono;
    var acq = honoCharge === 'acquéreur';
    var prixFAI = acq ? netVendeur + honoTTC : netVendeur;   // vendeur : honoraires déduits de sa part
    var baseDroits = acq ? netVendeur : prixFAI;
    var droits = baseDroits * terr.droits / 100;
    var notaire = baseDroits * terr.notaire / 100;
    var total = prixFAI + droits + notaire;
    return { netVendeur: netVendeur, hono: hono, tvaHono: tvaHono, honoTTC: honoTTC, prixFAI: prixFAI, droits: droits, notaire: notaire, total: total };
  }

  // Positionnement de prix : part de la valeur APRÈS décotes (état, occupation), celle de l'avis.
  function strategieCalc(data) {
    var st = data.strategie || {}, b = data.bien || {};
    var F = syntheseFinale(data), syn = F.net.synthese;
    var terr = terrPourCp(b.cp);
    var honoPct = (st.honorairesPct !== '' && st.honorairesPct != null) ? num(st.honorairesPct) : terr.hono;
    var marge = num(st.margeNegoPct);
    var objectif = syn.central;
    var auto = CALC.arrondi(objectif * (1 + marge / 100));
    var prixPres = num(st.prixPresentationManuel) || auto;
    // Plancher : le bas de la fourchette de l'avis quand les deux lectures concordent (jamais au-dessus).
    var plancher = (F.coherent && F.retenue.bas > 0) ? Math.min(syn.bas, F.retenue.bas) : syn.bas;
    return { F: F, syn: syn, terr: terr, honoPct: honoPct, marge: marge, objectif: objectif, plancher: plancher,
      prixPresAuto: auto, prixPres: prixPres, prixPresManuel: !!num(st.prixPresentationManuel),
      cPres: coutAcquereur(prixPres, terr, honoPct, st.honorairesCharge),
      cObj: coutAcquereur(objectif, terr, honoPct, st.honorairesCharge) };
  }

  // Frais d'acquisition d'un logement neuf (% du prix). Droits réduits : 2 à 3 % en général.
  // Saint-Barthélemy et Saint-Martin ont leur propre fiscalité : même taux que l'ancien, à valider.
  function fraisNeufDefaut(cp, terr) {
    cp = String(cp || '').trim();
    return (cp === '97133' || cp === '97150') ? (terr.droits + terr.notaire) : 2.5;
  }

  // Comparatif « acheter dans l'ancien / acheter dans le neuf », à surface égale.
  // Le bien évalué occupe la colonne de sa catégorie ; l'autre colonne est un bien équivalent du marché.
  // Retourne null si sans objet (terrain, location, surface ou valeur absente),
  // { manque:'neuf'|'ancien' } si le prix au m² de l'autre catégorie est inconnu.
  function comparatifAncienNeuf(data, S) {
    if (!segmentApplicable(data)) return null;
    var b = data.bien || {}, st = data.strategie || {}, cf = st.comparatif || {};
    var surf = num(b.surfaceCarrez);
    S = S || strategieCalc(data);
    if (!(surf > 0) || !(S.objectif > 0)) return null;
    var seg = segmentBien(data), L = lectureComparables(data), terr = S.terr;
    var acq = st.honorairesCharge !== 'vendeur';
    var neufM2 = num(cf.neufPrixM2) || L.m2NeufMed;
    var neufSrc = num(cf.neufPrixM2) ? 'prix au m² saisi' : (L.m2NeufMed ? 'médiane des comparables neufs' : '');
    var ancM2 = num(cf.ancienPrixM2) || L.m2AncienMed || L.m2Etude;
    var ancSrc = num(cf.ancienPrixM2) ? 'prix au m² saisi' : (L.m2AncienMed ? 'médiane des comparables anciens' : (L.m2Etude ? 'étude de marché (ventes enregistrées)' : ''));
    if (seg === 'ancien' && !(neufM2 > 0)) return { manque: 'neuf', surf: surf, seg: seg };
    if (seg === 'neuf' && !(ancM2 > 0)) return { manque: 'ancien', surf: surf, seg: seg };
    // Colonne ANCIEN
    var pA = seg === 'ancien' ? S.objectif : CALC.arrondi(surf * ancM2);
    var cA = coutAcquereur(pA, terr, S.honoPct, st.honorairesCharge);
    // Travaux : saisie, sinon (bien ancien évalué) le montant de la décote d'état.
    var travEst = seg === 'ancien' ? Math.round(S.F.brut.comparaison.central * S.F.dEtat / 100 / 1000) * 1000 : 0;
    var travSaisi = cf.travaux !== '' && cf.travaux != null;
    var trav = travSaisi ? num(cf.travaux) : travEst;
    var ancien = { estLeBien: seg === 'ancien', prix: pA, m2: pA / surf, hono: acq ? cA.honoTTC : 0, honoInclus: !acq,
      frais: cA.droits + cA.notaire, fraisPct: terr.droits + terr.notaire, travaux: trav, travauxEstime: !travSaisi && seg === 'ancien',
      source: seg === 'ancien' ? 'valeur de l\'avis' : ancSrc };
    ancien.total = ancien.prix + ancien.hono + ancien.frais + ancien.travaux;
    // Colonne NEUF
    var pN = seg === 'neuf' ? S.objectif : CALC.arrondi(surf * neufM2);
    var fPct = (cf.fraisNeufPct !== '' && cf.fraisNeufPct != null) ? num(cf.fraisNeufPct) : fraisNeufDefaut(b.cp, terr);
    var honoN = (seg === 'neuf' && acq) ? coutAcquereur(pN, terr, S.honoPct, st.honorairesCharge).honoTTC : 0;
    var neuf = { estLeBien: seg === 'neuf', prix: pN, m2: pN / surf, hono: honoN, honoInclus: !honoN,
      frais: pN * fPct / 100, fraisPct: fPct, travaux: 0, source: seg === 'neuf' ? 'valeur de l\'avis' : neufSrc };
    neuf.total = neuf.prix + neuf.hono + neuf.frais + neuf.travaux;
    ancien.totalM2 = ancien.total / surf; neuf.totalM2 = neuf.total / surf;
    return { surf: surf, seg: seg, ancien: ancien, neuf: neuf,
      ecart: neuf.total - ancien.total, ecartPct: ancien.total > 0 ? (neuf.total - ancien.total) / ancien.total * 100 : 0 };
  }
  // Phrase de conclusion du comparatif.
  function phraseComparatif(K) {
    var e = Math.abs(K.ecart), p = fmt(Math.abs(Math.round(K.ecartPct)));
    if (e < 1000) return 'À surface égale, l\'ancien, travaux compris, et le neuf reviennent au même coût.';
    return K.ecart > 0
      ? 'À surface égale, acheter dans l\'ancien, travaux compris, revient ' + fmtE(Math.round(e / 1000) * 1000) + ' de moins qu\'acheter dans le neuf (le neuf coûte ' + p + ' % de plus).'
      : 'À surface égale, acheter dans le neuf revient ' + fmtE(Math.round(e / 1000) * 1000) + ' de moins qu\'acheter dans l\'ancien, travaux compris (l\'ancien coûte ' + p + ' % de plus).';
  }
  // Lignes du comparatif : [libellé, valeur ancien, valeur neuf, total?]
  function lignesComparatif(K) {
    var A = K.ancien, N = K.neuf;
    return [
      ['Prix d\'achat', fmtE(A.prix), fmtE(N.prix)],
      ['soit au m² (' + fmt(K.surf) + ' m²)', fmt(Math.round(A.m2)) + ' €/m²', fmt(Math.round(N.m2)) + ' €/m²'],
      ['Honoraires d\'agence (TTC)', A.honoInclus ? 'inclus dans le prix' : fmtE(Math.round(A.hono)), N.honoInclus ? 'inclus dans le prix' : fmtE(Math.round(N.hono))],
      ['Frais d\'acquisition (droits et notaire)', fmtE(Math.round(A.frais)) + ' (' + fmt(A.fraisPct, 1) + ' %)', fmtE(Math.round(N.frais)) + ' (' + fmt(N.fraisPct, 1) + ' %)'],
      ['Travaux de remise en état', fmtE(A.travaux) + (A.travauxEstime ? ' (estimation)' : ''), fmtE(0)],
      ['COÛT TOTAL', fmtE(Math.round(A.total)), fmtE(Math.round(N.total)), true],
      ['Coût total au m²', fmt(Math.round(A.totalM2)) + ' €/m²', fmt(Math.round(N.totalM2)) + ' €/m²'],
    ];
  }
  var COMPARATIF_A_SAVOIR = [
    ['Garanties', 'Vendu en l\'état, avec les diagnostics obligatoires', 'Parfait achèvement (1 an), bon fonctionnement (2 ans), décennale (10 ans)'],
    ['Disponibilité', 'Dès la signature de l\'acte', 'À la livraison du programme si vente sur plan'],
    ['Taxe foncière', 'Due dès la première année', 'Exonération de 2 ans, sauf décision contraire de la commune'],
    ['Charges et énergie', 'Selon le diagnostic de performance énergétique', 'Normes de construction récentes'],
  ];

  // Vigilances automatiques (LOT F). Retourne [{ niveau:'rouge'|'orange'|'info', txt }].
  function vigilancesAuto(data, r) {
    var out = [], cad = data.cadastre || {}, b = data.bien || {};
    var shon = num(cad.shonAutorisee);
    var hab = num(b.surfaceCarrez);
    // Conformité des surfaces
    if (shon && hab && hab > shon) {
      var ecart = hab - shon;
      var impact = Math.round(ecart * (r ? r.comparaison.central / Math.max(1, r.comparaison.base) : 0));
      out.push({ niveau: 'rouge', txt: 'Surface habitable (' + fmt(hab) + ' m²) supérieure à la SHON autorisée (' + fmt(shon) + ' m²) : écart ' + fmt(ecart) + ' m², impact jusqu\'à ≈ ' + fmtE(ecart * (r ? r.comparaison.central / Math.max(1, r.comparaison.base) : 0)) + '. Vérifier la régularité (permis, conformité).' });
    }
    // Bien sujet exposé à des annonces (double exposition)
    var annoncesSujet = (data.comparables || []).filter(function (c) { return c.nature === 'annonce' && /veille auto|bien sujet/i.test(c.note || ''); });
    if (annoncesSujet.length >= 2) out.push({ niveau: 'orange', txt: 'Double exposition : le bien apparaît sur au moins 2 annonces à des prix potentiellement différents. Recommander un mandat exclusif unique.' });
    // Voie / servitudes
    if (cad.voieTraversante) out.push({ niveau: 'orange', txt: 'Voie traversante / accès partagé : vérifier les servitudes de passage et leur impact sur la constructibilité.' });
    if (cad.servitudes) out.push({ niveau: 'info', txt: 'Servitudes déclarées : ' + esc(cad.servitudes) });
    // Statut locatif
    if ((data.methodesV2 && data.methodesV2.lots || []).length) out.push({ niveau: 'info', txt: 'Bien loué / multi-lots : la vente peut être soumise aux baux en cours (congé, préavis, droit de préemption du locataire).' });
    // Droits résiduels
    if (cad.zonage) out.push({ niveau: 'info', txt: 'Zonage ' + esc(cad.zonage) + ' : vérifier les droits à bâtir résiduels et le règlement de la zone.' });
    // Note fiscale territoire
    var terr = terrPourCp(b.cp);
    out.push({ niveau: 'info', txt: 'Fiscalité (' + terr.libelle + ') : ' + terr.fisc });
    return out;
  }

  function renderStrategie() {
    var d = state.data, st = d.strategie, b = d.bien;
    var SC = strategieCalc(d), FS = SC.F;
    var r = FS.brut;                      // méthodes avant décote (vigilances, rendement)
    var central = SC.objectif, bas = SC.plancher;   // valeur APRÈS décotes : celle de l'avis
    var terr = SC.terr, honoPct = SC.honoPct, marge = SC.marge;
    var prixPresentation = SC.prixPres;
    var objectif = central;   // objectif de signature
    var cPres = SC.cPres, cObj = SC.cObj;
    var decotesTxt = [FS.dEtat > 0 ? 'état −' + FS.dEtat + ' %' : '', FS.dContr > 0 ? 'contraintes du terrain −' + String(FS.dContr).replace('.', ',') + ' %' : '', FS.dOcc > 0 ? 'occupation −' + FS.dOcc + ' %' : ''].filter(Boolean).join(', ');
    var KC = comparatifAncienNeuf(d, SC);
    function row(lbl, a, c, strong) {
      return '<tr' + (strong ? ' style="font-weight:800;border-top:2px solid #ccc;"' : '') + '><td>' + esc(lbl) + '</td>' +
        '<td style="text-align:right;">' + fmtE(a) + '</td><td style="text-align:right;">' + fmtE(c) + '</td></tr>';
    }
    var vig = vigilancesAuto(d, r);
    var vigHtml = vig.map(function (v) {
      var col = v.niveau === 'rouge' ? '#dc3545' : v.niveau === 'orange' ? '#b8860b' : '#5c6470';
      var ic = v.niveau === 'rouge' ? '⛔' : v.niveau === 'orange' ? '⚠️' : 'ℹ️';
      return '<div style="display:flex;gap:.4rem;padding:.25rem 0;border-top:1px solid #eee;"><span>' + ic + '</span>' +
        '<span style="font-size:.82rem;color:' + col + ';">' + v.txt + '</span></div>';
    }).join('');

    // Recommandations
    var rendementBrut = r.capitalisation.revenuBrut && central ? (r.capitalisation.revenuBrut / central * 100) : 0;
    var cible = rendementBrut > 4.5 ? 'investisseur (rendement brut ' + fmt(rendementBrut, 1) + ' % au central)' : 'résidentiel / résidence secondaire';

    var estTerStrat = isTerrain(b.type);
    var estPro = (st.destinataireType === 'professionnel');
    return head('Stratégie de prix & coût acquéreur', 'Prix de présentation, objectif de signature, coût global acquéreur et vigilances') +
      '<div class="av-tip" style="margin-bottom:.6rem;">Territoire détecté : <b>' + esc(terr.libelle) + '</b> — droits ' + terr.droits + ' %, émoluments notaire ' + terr.notaire + ' %, TVA honoraires ' + terr.tva + ' %. Hypothèses « à valider ».</div>' +

      '<div class="av-box"><div class="av-box-title">Destinataire de l\'avis — décote terrain selon les 2 cas</div>' +
        '<div class="av-grid-3">' +
          fld('Type de destinataire', 'strategie.destinataireType', { type: 'select', options: ['particulier', 'professionnel'], tip: 'particulier = grille de marché (abattement de contenance) · professionnel = promoteur / aménageur → décote opérateur en plus' }) +
          (estTerStrat ? fld('Facteur opérateur K', 'strategie.promoteurK', { type: 'number', step: '0.01', ph: '0.62', tip: 'CAS 2 — prix opérateur = prix particulier × K (terrain, destinataire professionnel)' }) : '<div class="av-field"></div>') +
          '<div class="av-field"><label>Décote terrain appliquée</label><div class="av-cmp-calc">' + (estTerStrat ? ((String(st.abattementContenanceOn) !== 'false' ? 'contenance (α ' + fmt(num(st.abattementAlpha) || 0.20, 2) + ')' : '—') + (estPro ? ' × K ' + fmt(num(st.promoteurK) || 0.62, 2) : '')) : '—') + '</div></div>' +
        '</div>' +
        (estTerStrat ?
          '<div class="av-grid-3" style="margin-top:.4rem;">' +
            fld('Abattement de contenance', 'strategie.abattementContenanceOn', { type: 'select', options: ['true', 'false'], tip: 'applique la grille surfacique : plus le terrain est grand, plus le €/m² baisse' }) +
            fld('Exposant α (grille surfacique)', 'strategie.abattementAlpha', { type: 'number', step: '0.01', ph: '0.20', tip: '€/m² décoté = €/m² × (1000/S)^α · plancher 2 €/m². 0.15 faible · 0.20 moyen · 0.30 forte décote' }) +
            '<div class="av-field"></div>' +
          '</div>' : '') +
        (estTerStrat ? '<div class="av-tip">α et K <b>alignés sur les tableaux de l\'étude de marché</b>' + (st._zoneDecote ? ' — ' + esc(st._zoneDecote) : '') + ' (resynchronisés à chaque ouverture). <b>CAS 1 — particulier</b> : abattement de contenance sur le €/m² (grille surfacique α, fonction de la surface globale ' + fmt(contenanceTotale(d.cadastre) || 0) + ' m²). <b>CAS 2 — professionnel (promoteur)</b> : abattement de contenance <b>puis</b> facteur opérateur K ' + fmt(num(st.promoteurK) || 0.62, 2) + ' (portage, viabilisation, aléas, marge à sa charge). Détail du €/m² décoté dans « Fourchette multi-méthodes » → charge foncière.</div>' : '') +
      '</div>' +

      '<div class="av-box"><div class="av-box-title">Positionnement (valeur de l\'avis : bas ' + fmtE(bas) + ' / central ' + fmtE(central) + ')</div>' +
        '<div class="av-tip">Le positionnement part de la valeur <b>après décotes</b>' + (decotesTxt ? ' (' + decotesTxt + ')' : '') + (decotesTxt ? ' : méthodes avant décote ' + fmtE(FS.brut.synthese.central) + ' → ' + fmtE(central) + '.' : ' : aucune décote appliquée.') + '</div>' +
        (FS.coherent ? '' : '<div class="av-tip" style="border-left:3px solid #dc3545;color:#dc3545;">⛔ La synthèse des méthodes après décotes (' + fmtE(central) + ') sort de la fourchette de la rubrique « Valeur vénale retenue » (' + fmtE(FS.retenue.bas) + ' – ' + fmtE(FS.retenue.haut) + '). Le document afficherait deux valeurs : ajustez les bornes de la valeur retenue ou la pondération des méthodes.</div>') +
        (SC.prixPresManuel && prixPresentation < bas ? '<div class="av-tip" style="border-left:3px solid #b8860b;color:#8a6508;">⚠️ Le prix de présentation saisi est inférieur au plancher.</div>' : '') +
        '<div class="av-grid-3">' +
          fld('Marge de négociation (%)', 'strategie.margeNegoPct', { type: 'number', tip: 'présentation = central × (1 + marge), arrondi 1 000 € (50 000 € au-dessus de 1 M€)' }) +
          fld('Prix de présentation (€)', 'strategie.prixPresentationManuel', { type: 'number', ph: String(SC.prixPresAuto), tip: 'vide = auto' }) +
          '<div class="av-field"><label>Plancher (bas)</label><div class="av-cmp-calc">' + fmtE(bas) + '</div></div>' +
        '</div>' +
        '<div class="small text-muted">Prix de présentation retenu : <b>' + fmtE(prixPresentation) + '</b> · Objectif de signature (central) : <b>' + fmtE(objectif) + '</b>.</div>' +
      '</div>' +

      '<div class="av-box"><div class="av-box-title">Honoraires</div>' +
        '<div class="av-grid-3">' +
          fld('Honoraires (%)', 'strategie.honorairesPct', { type: 'number', ph: String(terr.hono), tip: 'vide = défaut territoire' }) +
          fld('À la charge de', 'strategie.honorairesCharge', { type: 'select', options: ['acquéreur', 'vendeur'] }) +
          '<div class="av-field"><label>TVA honoraires</label><div class="av-cmp-calc">' + terr.tva + ' %</div></div>' +
        '</div>' +
      '</div>' +

      '<div class="av-box"><div class="av-box-title">Coût global acquéreur</div>' +
        '<table style="width:100%;font-size:.85rem;border-collapse:collapse;">' +
          '<thead><tr><th style="text-align:left;">Poste</th><th style="text-align:right;">Présentation</th><th style="text-align:right;">Objectif signature</th></tr></thead>' +
          '<tbody>' +
            row('Net vendeur', cPres.netVendeur, cObj.netVendeur) +
            row('Honoraires (' + honoPct + ' %)', cPres.hono, cObj.hono) +
            row('TVA honoraires', cPres.tvaHono, cObj.tvaHono) +
            row('Prix FAI', cPres.prixFAI, cObj.prixFAI) +
            row('Droits de mutation (' + terr.droits + ' %)', cPres.droits, cObj.droits) +
            row('Émoluments notaire (' + terr.notaire + ' %)', cPres.notaire, cObj.notaire) +
            row('COÛT TOTAL ACQUÉREUR', cPres.total, cObj.total, true) +
          '</tbody>' +
        '</table>' +
        '<div class="small text-muted mt-1">Base des droits/notaire = net vendeur si honoraires à charge acquéreur. Indicatif, hors débours et cas particuliers.</div>' +
      '</div>' +

      // Comparatif ancien / neuf (vente d'un bien bâti)
      (KC === null ? '' :
        '<div class="av-box"><div class="av-box-title">Acheter dans l\'ancien ou dans le neuf — à surface égale (' + fmt(KC.surf) + ' m²)</div>' +
          '<div class="av-tip">Le bien évalué est <b>' + KC.seg + '</b> (réglage dans « Le bien »). L\'autre colonne est un bien équivalent du marché. Champs vides = valeur calculée.</div>' +
          '<div class="av-grid-4">' +
            (KC.seg === 'ancien'
              ? fld('Prix du neuf (€/m²)', 'strategie.comparatif.neufPrixM2', { type: 'number', ph: KC.manque ? 'à renseigner' : String(Math.round(KC.neuf.m2)), tip: 'vide = médiane des comparables marqués « Neuf »' })
              : fld('Prix de l\'ancien (€/m²)', 'strategie.comparatif.ancienPrixM2', { type: 'number', ph: KC.manque ? 'à renseigner' : String(Math.round(KC.ancien.m2)), tip: 'vide = médiane des comparables anciens, sinon €/m² de l\'étude' })) +
            fld('Travaux dans l\'ancien (€)', 'strategie.comparatif.travaux', { type: 'number', ph: KC.manque ? '' : String(KC.ancien.travaux), tip: KC.seg === 'ancien' ? 'vide = montant de la décote d\'état' : 'travaux de remise en état du bien ancien équivalent' }) +
            fld('Frais d\'acquisition du neuf (%)', 'strategie.comparatif.fraisNeufPct', { type: 'number', step: '0.1', ph: String(fraisNeufDefaut(b.cp, terr)), tip: 'frais réduits du neuf : 2 à 3 % en général' }) +
            '<div class="av-field"></div>' +
          '</div>' +
          (KC.manque
            ? '<div class="av-tip" style="border-left:3px solid #b8860b;">Pour afficher le comparatif, indiquez le prix au m² ' + (KC.manque === 'neuf' ? 'du neuf dans le secteur, ou marquez au moins un comparable « Neuf »' : 'de l\'ancien dans le secteur') + '. Sans ce prix, le comparatif n\'apparaît pas dans le document.</div>'
            : '<table style="width:100%;font-size:.85rem;border-collapse:collapse;">' +
                '<thead><tr><th style="text-align:left;">Poste</th><th style="text-align:right;">Ancien' + (KC.ancien.estLeBien ? ' — ce bien' : '') + '</th><th style="text-align:right;">Neuf' + (KC.neuf.estLeBien ? ' — ce bien' : '') + '</th></tr></thead><tbody>' +
                lignesComparatif(KC).map(function (l) {
                  return '<tr' + (l[3] ? ' style="font-weight:800;border-top:2px solid #ccc;"' : '') + '><td>' + esc(l[0]) + '</td><td style="text-align:right;">' + esc(l[1]) + '</td><td style="text-align:right;">' + esc(l[2]) + '</td></tr>';
                }).join('') +
                '</tbody></table>' +
              '<div class="small mt-1"><b>' + esc(phraseComparatif(KC)) + '</b></div>' +
              '<div class="small text-muted">Prix ' + (KC.seg === 'ancien' ? 'du neuf' : 'de l\'ancien') + ' : ' + esc(KC.seg === 'ancien' ? KC.neuf.source : KC.ancien.source) + '. Hypothèses à valider.</div>') +
        '</div>') +

      '<div class="av-box"><div class="av-box-title">Vigilances automatiques</div>' + (vigHtml || '<div class="av-tip">Aucune vigilance détectée.</div>') + '</div>' +

      '<div class="av-box"><div class="av-box-title">Recommandations</div>' +
        '<ul style="margin:0;padding-left:1.1rem;font-size:.85rem;">' +
          '<li>Cible acquéreur probable : <b>' + cible + '</b>.</li>' +
          (vig.some(function (v) { return /double exposition/i.test(v.txt); }) ? '<li>Privilégier un <b>mandat exclusif unique</b> pour éviter la double exposition à des prix différents.</li>' : '') +
          '<li>Dossier technique à constituer : titre de propriété, DPE, diagnostics, plan cadastral, règlement de zone, éventuels baux et permis.</li>' +
          '<li>' + (st.exclureNonRegularise ? 'Surfaces non régularisées <b>exclues</b> de la valeur.' : 'Option : exclure les surfaces non régularisées de la valeur (case ci-dessous).') + '</li>' +
        '</ul>' +
        '<label class="d-inline-flex align-items-center gap-1 mt-2"><input type="checkbox"' + (st.exclureNonRegularise ? ' checked' : '') + ' data-p="strategie.exclureNonRegularise"/> <span class="small">Exclure les surfaces non régularisées de la valeur</span></label>' +
      '</div>';
  }

  // ── Fourchette multi-méthodes (LOT E) ──────────────────────────────────────────
  function quantile(sorted, q) {
    if (!sorted.length) return 0;
    var pos = (sorted.length - 1) * q, base = Math.floor(pos), rest = pos - base;
    return sorted[base + 1] !== undefined ? sorted[base] + rest * (sorted[base + 1] - sorted[base]) : sorted[base];
  }
  // €/m² ajustés des comparables « inclus » de nature vendu/annonce (pas terrain).
  function comparablesM2(data) {
    var vals = [];
    (data.comparables || []).forEach(function (c) {
      if (c.inclus === false || comparableEcarte(data, c)) return;
      var s = num(c.surface), p = num(c.prix);
      if (!s || !p) return;
      var m2 = (p / s) * (1 + num(c.ajustementPct) / 100);
      if (m2 > 0) vals.push(m2);
    });
    return vals.sort(function (a, b) { return a - b; });
  }

  // ── Des méthodes à la valeur retenue ───────────────────────────────────────────
  // Les méthodes donnent une valeur pour un bien en état courant et libre. La valeur de l'avis
  // tient compte de l'état du bien et de son occupation : les mêmes décotes que la rubrique
  // « Valeur vénale retenue » sont appliquées ici, pour que la synthèse, la stratégie de prix
  // et la conclusion de l'avis donnent le même montant.
  //   - décote d'état : sur la comparaison (les comparables sont en état courant) et, pour un
  //     terrain, sur la charge foncière. « Sol + construction » porte déjà sa vétusté.
  //   - décote d'occupation : sur la comparaison (la capitalisation part déjà du loyer perçu).
  function syntheseFinale(data) {
    var inp = buildV2Input(data), brut = CALC.calculerMethodes(inp), c = compute(data);
    var occ = (data.bien || {}).statut === 'occupe';
    var dEtat = Math.max(0, Math.min(100, num(c.decoteEtat)));
    var dOcc = occ ? Math.max(0, Math.min(100, num((data.calcul || {}).decoteOccupation))) : 0;
    var dContr = Math.max(0, Math.min(100, num(c.decoteContr)));
    var fEtat = (1 - dEtat / 100) * (1 - dContr / 100), f = fEtat * (1 - dOcc / 100); // état et contraintes pèsent sur le bien lui-même, l'occupation sur sa vente
    var net = brut;
    if (f !== 1) {
      var inp2 = Object.assign({}, inp, { comparaison: { bas: inp.comparaison.bas * f, central: inp.comparaison.central * f, haut: inp.comparaison.haut * f } });
      if (inp._estTerrain) inp2.chargeFonciere = { bas: inp.chargeFonciere.bas * fEtat, central: inp.chargeFonciere.central * fEtat, haut: inp.chargeFonciere.haut * fEtat };
      net = CALC.calculerMethodes(inp2);
    }
    var rb = num(c.voccBas), rh = num(c.voccHaut);
    var retenue = { bas: rb, haut: rh, central: (rb > 0 && rh > 0) ? Math.round((rb + rh) / 2000) * 1000 : 0 };
    var cen = net.synthese.central;
    return { inp: inp, brut: brut, net: net, calc: c, occ: occ, dEtat: dEtat, dContr: dContr, dOcc: dOcc, retenue: retenue,
      // La synthèse après décotes tombe-t-elle dans la fourchette retenue par l'avis ?
      coherent: !(retenue.central > 0 && cen > 0) || (cen >= rb * 0.98 && cen <= rh * 1.02),
      ecartPct: (retenue.central > 0 && cen > 0) ? (cen - retenue.central) / retenue.central * 100 : 0 };
  }

  // Lecture des comparables retenus : combien, de quelle nature, de quelles surfaces, neufs ou anciens.
  function lectureComparables(data) {
    var tous = comparablesDetail(data), ret = tous.filter(function (x) { return !x.ecarte; }), ec = tous.filter(function (x) { return x.ecarte; });
    var surf = ret.map(function (x) { return x.surface; }).sort(function (a, b) { return a - b; });
    var m2 = ret.map(function (x) { return x.m2Adj; }).sort(function (a, b) { return a - b; });
    function nb(l, f) { return l.filter(f).length; }
    var m2Etude = num((data.marche || {}).moyenneMoyen);
    var med = m2.length ? Math.round(quantile(m2, 0.5)) : 0;
    return { retenus: ret, ecartes: ec, n: ret.length,
      ventes: nb(ret, function (x) { return x.vendu; }), annonces: nb(ret, function (x) { return !x.vendu; }),
      neufs: nb(ret, function (x) { return x.segment === 'neuf'; }), anciens: nb(ret, function (x) { return x.segment === 'ancien'; }),
      nonPrecises: nb(ret, function (x) { return !x.segment; }),
      surfMin: surf.length ? surf[0] : 0, surfMax: surf.length ? surf[surf.length - 1] : 0, surfMed: surf.length ? quantile(surf, 0.5) : 0,
      m2Med: med, m2Etude: m2Etude, ecartEtudePct: (m2Etude > 0 && med > 0) ? (med - m2Etude) / m2Etude * 100 : 0,
      m2NeufMed: (function () { var v = tous.filter(function (x) { return x.segment === 'neuf'; }).map(function (x) { return x.m2Adj; }).sort(function (a, b) { return a - b; }); return v.length ? Math.round(quantile(v, 0.5)) : 0; })(),
      m2AncienMed: (function () { var v = tous.filter(function (x) { return x.segment === 'ancien'; }).map(function (x) { return x.m2Adj; }).sort(function (a, b) { return a - b; }); return v.length ? Math.round(quantile(v, 0.5)) : 0; })() };
  }
  // Remarques de lecture, en clair, communes à l'écran et au document.
  function remarquesComparables(data, L) {
    var out = [], S = num((data.bien || {}).surfaceCarrez), seg = segmentBien(data), app = segmentApplicable(data);
    if (!L.n) return out;
    if (L.annonces && !L.ventes) out.push('Les comparables retenus sont tous des annonces : ce sont des prix demandés, pas des prix de vente. Le prix signé est en général inférieur au prix affiché.');
    else if (L.annonces) out.push(L.annonces + ' comparable' + (L.annonces > 1 ? 's sont des annonces' : ' est une annonce') + ' (prix demandé, avant négociation) ; ' + L.ventes + ' ' + (L.ventes > 1 ? 'sont des ventes enregistrées' : 'est une vente enregistrée') + '.');
    if (L.n < 3) out.push('Base étroite : ' + L.n + ' comparable' + (L.n > 1 ? 's' : '') + '. Avec moins de 3 références, le €/m² retenu reste fragile.');
    if (S > 0 && L.surfMed > 0 && !isTerrain((data.bien || {}).type) && L.surfMed < S * 0.7) out.push('Les comparables sont plus petits que le bien (surface médiane ' + fmt(Math.round(L.surfMed)) + ' m² pour un bien de ' + fmt(S) + ' m²) : le €/m² d\'un petit logement est plus élevé que celui d\'un grand.');
    if (S > 0 && L.surfMed > S * 1.4 && !isTerrain((data.bien || {}).type)) out.push('Les comparables sont plus grands que le bien (surface médiane ' + fmt(Math.round(L.surfMed)) + ' m² pour un bien de ' + fmt(S) + ' m²) : le €/m² d\'un grand logement est plus faible que celui d\'un petit.');
    if (app && L.ecartes.length) out.push(L.ecartes.length + ' comparable' + (L.ecartes.length > 1 ? 's' : '') + ' ' + (seg === 'ancien' ? 'neuf' : 'ancien') + (L.ecartes.length > 1 ? 's écartés' : ' écarté') + ' du calcul : le bien évalué est ' + seg + '.');
    if (app && L.nonPrecises) out.push('Neuf ou ancien non précisé pour ' + L.nonPrecises + ' comparable' + (L.nonPrecises > 1 ? 's' : '') + ' : à vérifier sur l\'annonce, un programme neuf tire le €/m² vers le haut.');
    if (L.m2Etude > 0 && Math.abs(L.ecartEtudePct) >= 10) out.push('Le €/m² des comparables (' + fmt(L.m2Med) + ' €) est ' + (L.ecartEtudePct > 0 ? 'supérieur' : 'inférieur') + ' de ' + fmt(Math.abs(Math.round(L.ecartEtudePct))) + ' % au €/m² de l\'étude de marché (' + fmt(L.m2Etude) + ' €, ventes enregistrées).');
    return out;
  }

  // Assemble l'entrée du moteur v2 depuis le bien, le cadastre, les comparables et les overrides.
  function buildV2Input(data) {
    var mv = data.methodesV2 || {}, cad = data.cadastre || {}, b = data.bien || {};
    var terr = terrPourCp(b.cp);
    var contenance = contenanceTotale(cad);
    var estTer = isTerrain(b.type);
    var m2 = comparablesM2(data);
    var comp = mv.comparaison || {};
    var mq = data.marche || {}, mqCen = num(mq.moyenneMoyen);
    var compSaisie = !!(num(comp.prixM2Bas) || num(comp.prixM2Central) || num(comp.prixM2Haut));
    // Origine du prix au m² : saisie, comparables inclus, sinon prix du marché repris de l'étude (même repli que « Valeur vénale retenue »).
    // Prix au m² imposé dans « Valeur vénale retenue » : repris ici, pour que les deux rubriques partent du même prix (±5 %, comme la fourchette retenue).
    var retenuM2 = num((data.acm || {}).prixM2Manuel);
    var compOrigine = compSaisie ? 'saisie' : (retenuM2 > 0 ? 'retenu' : (m2.length ? 'comparables' : (mqCen > 0 ? 'marche' : 'aucune')));
    var autoBas = retenuM2 > 0 ? Math.round(retenuM2 * 0.95) : m2.length ? Math.round(quantile(m2, 0.25)) : (num(mq.moyenneBas) || Math.round(mqCen * 0.85));
    var autoCen = retenuM2 > 0 ? retenuM2 : m2.length ? Math.round(quantile(m2, 0.50)) : mqCen;
    var autoHau = retenuM2 > 0 ? Math.round(retenuM2 * 1.05) : m2.length ? Math.round(quantile(m2, 0.75)) : (num(mq.moyenneHaut) || Math.round(mqCen * 1.15));
    var compBas = num(comp.prixM2Bas) || autoBas;
    var compCen = num(comp.prixM2Central) || autoCen;
    var compHau = num(comp.prixM2Haut) || autoHau;
    var sc = mv.solConstruction || {};
    var cf = sc.chargeFonciere || {};
    var vet = (sc.vetustePct !== '' && sc.vetustePct != null) ? num(sc.vetustePct) : vetusteGlobale(data);
    // Coûts de construction : saisie sinon PROFIL TERRITOIRE (Martinique 2200/600, St-Barth 7000/1500…).
    var coutS = num(sc.coutShonM2) || (terr.cout ? terr.cout.shon : 2200);
    var coutA = num(sc.coutAnnexesM2) || (terr.cout ? terr.cout.annexes : 600);
    // Prime de rareté : saisie sinon profil territoire.
    var pr = sc.prime || {}, tp = terr.prime || { bas: 0, central: 0, haut: 0 };
    var prime = { bas: num(pr.bas) || tp.bas, central: num(pr.central) || tp.central, haut: num(pr.haut) || tp.haut };
    // Taux de capitalisation : saisie sinon profil territoire.
    var taux = mv.taux || {}, tt = terr.taux || { bas: 6.5, central: 6.5, haut: 6.5 };
    var tCen = num(taux.central) || tt.central;
    var tBas = num(taux.bas) || tt.bas;
    var tHau = num(taux.haut) || tt.haut;
    // Charge foncière : saisie sinon estimée = €/m² terrain (marché de l'étude) × contenance totale.
    var m2Ter = num((data.marche || {}).moyenneMoyen);
    var m2TerBas = num((data.marche || {}).moyenneBas) || (m2Ter ? Math.round(m2Ter * 0.85) : 0);
    var m2TerHau = num((data.marche || {}).moyenneHaut) || (m2Ter ? Math.round(m2Ter * 1.15) : 0);
    var strat0 = data.strategie || {};
    // ── CAS 1 — Abattement de contenance (grille surfacique, destinataire particulier) ──
    // Plus le terrain est grand, plus le €/m² baisse. prix décoté = max(2, €/m² × (1000/S)^α).
    // sRef = 1000 m² (taille de référence du marché des terrains à bâtir dont dérive le €/m²).
    var absOn = estTer && contenance > 0 && String(strat0.abattementContenanceOn) !== 'false';
    var alphaC = num(strat0.abattementAlpha) || 0.20;
    var FLOOR_M2 = 2;
    function _abat(p) { return (absOn && p > 0) ? Math.max(FLOOR_M2, p * Math.pow(1000 / contenance, alphaC)) : p; }
    var m2TerDec = _abat(m2Ter), m2TerBasDec = _abat(m2TerBas), m2TerHauDec = _abat(m2TerHau);
    var cfCen = num(cf.central) || (estTer && m2TerDec && contenance ? Math.round(m2TerDec * contenance) : 0);
    var cfBas = num(cf.bas) || (estTer && m2TerBasDec && contenance ? Math.round(m2TerBasDec * contenance) : 0);
    var cfHau = num(cf.haut) || (estTer && m2TerHauDec && contenance ? Math.round(m2TerHauDec * contenance) : 0);
    // ── CAS 2 — Destinataire PROFESSIONNEL (promoteur/aménageur) ──
    // Décote opérateur K EN PLUS de l'abattement de contenance : prix opérateur = prix particulier × K
    // (portage, viabilisation, aléas, marge à la charge du promoteur). Terrain uniquement ;
    // appliquée seulement si charge foncière non saisie manuellement.
    var K = (estTer && strat0.destinataireType === 'professionnel') ? (num(strat0.promoteurK) || 0.62) : 1;
    if (K !== 1) {
      if (!num(cf.central)) cfCen = Math.round(cfCen * K);
      if (!num(cf.bas)) cfBas = Math.round(cfBas * K);
      if (!num(cf.haut)) cfHau = Math.round(cfHau * K);
    }
    // ── TERRAIN : la COMPARAISON €/m² subit le MÊME abattement de contenance (+ K opérateur). ──
    // Sans cela, la méthode comparaison (= €/m² × contenance) resterait au prix d'une petite
    // parcelle de 1 000 m² et, comme elle pèse lourd dans la synthèse, l'avis surévaluerait un
    // grand terrain et ignorerait le choix particulier/professionnel. Décoté ici → la synthèse
    // s'aligne sur les tableaux de l'étude (particulier, puis promoteur via K).
    var compRefBas = compBas, compRefCen = compCen, compRefHau = compHau; // €/m² marché (petite parcelle), pour l'info
    if (estTer) {
      compBas = Math.round(_abat(compBas) * K);
      compCen = Math.round(_abat(compCen) * K);
      compHau = Math.round(_abat(compHau) * K);
    }
    // ── Base d'évaluation : BÂTI (lot) vs TERRAIN ──────────────────────────────
    // Un APPARTEMENT est un lot de copropriété : la SHON/SHOB et le terrain de l'IMMEUBLE
    // entier (injectés depuis l'étude) ne lui appartiennent pas. Travailler sur le terrain
    // n'a alors aucun sens et gonfle la synthèse (Sol+construction = SHOB immeuble × coût).
    // Choix utilisateur (methodesV2.baseEval) :
    //   'auto'    → appartement = bâti (lot) ; terrain à bâtir = terrain ; autres = défaut
    //   'bati'    → forcer bâti (lot) : terrain/SHOB d'immeuble ignorés
    //   'terrain' → forcer terrain
    //   'deux'    → bâti + terrain
    var estAppart = /appart/i.test(String(b.type || ''));
    var baseEval = String(mv.baseEval || 'auto');
    var forceBati = baseEval === 'bati' || (baseEval === 'auto' && estAppart);
    var lesDeux = baseEval === 'deux';
    var forceTerrain = baseEval === 'terrain';
    var terrainOff = forceBati && !lesDeux && !forceTerrain; // neutralise terrain/SHOB
    var shonIn = (estTer || terrainOff) ? 0 : num(cad.shonAutorisee);
    // Terrain nu : il n'y a pas de construction à valoriser — la surface constructible décrit un potentiel, pas un bâti existant.
    var shobForSC = (terrainOff || estTer) ? 0 : num(cad.shobAutorisee);
    var surfaceHabIn = estTer ? contenance : num(b.surfaceCarrez);
    var nbLots = (mv.lots || []).length;
    // Activation auto : une méthode sans donnée ne tire pas la synthèse vers 0.
    // Override manuel possible via methodesV2.methodes (case cochée dans la pondération).
    var actives = (mv.methodes && typeof mv.methodes === 'object') ? Object.assign({}, mv.methodes) : {
      comparaison: compCen > 0,
      // Sans valeur de terrain, le seul coût de construction n'est pas une valeur du bien : la méthode n'est pas utilisée.
      solConstruction: cfCen > 0,
      capitalisation: nbLots > 0,
    };
    // Base bâti (lot) : la méthode terrain (Sol+construction) est forcée inactive même si
    // une sélection manuelle antérieure l'avait cochée.
    if (terrainOff) actives.solConstruction = false;
    return {
      shon: shonIn, shob: shobForSC, surfaceHab: surfaceHabIn,
      _baseEval: baseEval, _terrainOff: terrainOff, _estAppart: estAppart,
      comparaison: { bas: compBas, central: compCen, haut: compHau },
      chargeFonciere: { bas: cfBas, central: cfCen, haut: cfHau },
      coutShonM2: coutS, coutAnnexesM2: coutA, forfait: num(sc.forfait), vetustePct: vet,
      prime: prime,
      lots: mv.lots || [],
      charges: mv.charges || {},
      taux: { bas: tBas, central: tCen, haut: tHau },
      poids: mv.poids || CALC.DEF.poids,
      methodes: actives,
      _autoComparaison: !compSaisie, _compOrigine: compOrigine, _nbComparables: m2.length,
      _compAuto: { bas: autoBas, central: autoCen, haut: autoHau },
      _cfSaisie: !!(num(cf.bas) || num(cf.central) || num(cf.haut)), _nbLots: nbLots,
      _terr: terr, _estTerrain: estTer, _contenance: contenance,
      _destinataire: strat0.destinataireType || 'particulier', _K: K,
      _abattement: { on: absOn, alpha: alphaC, m2Brut: Math.round(m2Ter), m2Dec: Math.round(m2TerDec) },
      _compRef: { bas: compRefBas, central: compRefCen, haut: compRefHau },
    };
  }

  function renderMethodesV2() {
    var d = state.data, mv = d.methodesV2, inp = buildV2Input(d), r = CALC.calculerMethodes(inp);
    // Trois cellules bas / central / haut : une cellule vide montre en gris la valeur calculée d'office.
    function tri3(base, auto, note) {
      function c(k, lbl) {
        var a = auto && auto[k] != null && auto[k] !== '' ? fmt(auto[k], (Math.abs(auto[k]) < 100 && auto[k] % 1) ? 1 : 0) : '';
        return '<div class="av-field"><label>' + lbl + '</label><input type="number" step="any" value="' + esc(getPath(d, base + '.' + k) == null ? '' : getPath(d, base + '.' + k)) + '" data-p="' + base + '.' + k + '" placeholder="' + esc(a ? a + ' (calculé)' : '') + '"/></div>';
      }
      return '<div class="av-grid-3">' + c('bas', 'Bas') + c('central', 'Central') + c('haut', 'Haut') + '</div>' + (note ? '<div class="av-tip">' + note + '</div>' : '');
    }
    var rev = r.capitalisation;
    var lots = mv.lots || [];
    var lotRows = lots.map(function (l, i) {
      var sais = l.mode === 'saisonnier';
      return '<div class="av-row" style="grid-template-columns:1.4fr .6fr .9fr 1fr 1fr 28px;align-items:end;gap:.4rem;">' +
        '<input type="text" placeholder="Libellé (T2, studio…)" value="' + esc(l.libelle) + '" data-list="methodesV2.lots" data-idx="' + i + '" data-key="libelle"/>' +
        '<input type="number" min="1" placeholder="nb" value="' + esc(l.nombre) + '" data-list="methodesV2.lots" data-idx="' + i + '" data-key="nombre"/>' +
        '<select data-list="methodesV2.lots" data-idx="' + i + '" data-key="mode">' +
          '<option value="annuel"' + (!sais ? ' selected' : '') + '>Annuel</option>' +
          '<option value="saisonnier"' + (sais ? ' selected' : '') + '>Saisonnier</option></select>' +
        (sais
          ? '<input type="number" placeholder="semaines" value="' + esc(l.semaines) + '" data-list="methodesV2.lots" data-idx="' + i + '" data-key="semaines"/>' +
            '<input type="number" placeholder="€/semaine" value="' + esc(l.prixSemaine) + '" data-list="methodesV2.lots" data-idx="' + i + '" data-key="prixSemaine"/>'
          : '<input type="number" placeholder="loyer €/mois" value="' + esc(l.loyerMensuel) + '" data-list="methodesV2.lots" data-idx="' + i + '" data-key="loyerMensuel"/>' +
            '<div class="av-cmp-calc" style="align-self:center;">×12</div>') +
        '<button class="av-del" data-listdel="methodesV2.lots" data-idx="' + i + '" title="Supprimer">✕</button>' +
        '</div>';
    }).join('');

    var _terrLbl = (inp._terr && inp._terr.libelle) || '';
    var act = r.actives, P = r.poids;
    // Une méthode compte si elle est utilisée, que son poids est positif et qu'elle donne une valeur.
    var cles = ['comparaison', 'solConstruction', 'capitalisation'];
    var somme = cles.reduce(function (a, k) { return a + (act[k] && num(P[k]) > 0 ? num(P[k]) : 0); }, 0);
    function part(k) { return act[k] && num(P[k]) > 0 && somme > 0 ? Math.round(num(P[k]) / somme * 100) : 0; }
    // Pourquoi une méthode n'est pas utilisée (dit en clair, avec ce qu'il faut faire).
    var RAISON = {
      comparaison: inp.comparaison.central > 0 ? '' : 'aucun prix au m² : ajoutez des comparables (rubrique « Comparables ») ou saisissez un prix ci-dessous',
      solConstruction: inp._terrainOff ? 'sans objet pour un lot de copropriété (base « bâti »)' : (inp.chargeFonciere.central > 0 ? '' : (inp._estTerrain ? 'prix au m² du terrain inconnu : complétez « Marché immobilier local » ou saisissez la valeur du terrain' : 'valeur du terrain à saisir ci-dessous (elle n\'est pas calculée d\'office pour un bien bâti)')),
      capitalisation: inp._nbLots > 0 ? '' : 'aucun loyer : ajoutez un lot loué ci-dessous'
    };
    function etat(k) {
      if (act[k] && num(P[k]) > 0) return '<span class="av-etat av-etat-ok">utilisée · ' + part(k) + ' %</span>';
      if (act[k]) return '<span class="av-etat av-etat-non">poids à 0</span>';
      return '<span class="av-etat av-etat-non">non utilisée</span>';
    }
    function ligne(k, label) {
      var on = act[k] && num(P[k]) > 0, m = act[k] ? r[k] : { bas: 0, central: 0, haut: 0 };   // méthode non utilisée : aucun montant affiché
      return '<tr class="' + (on ? '' : 'av-mm-off') + '"><th scope="row">' + esc(label) + '<div class="av-mm-etat">' + etat(k) + (!act[k] && RAISON[k] ? ' <span class="av-mm-raison">' + esc(RAISON[k]) + '</span>' : '') + '</div></th>' +
        '<td>' + (m.central > 0 ? fmtE(m.bas) : '—') + '</td><td><b>' + (m.central > 0 ? fmtE(m.central) : '—') + '</b></td><td>' + (m.central > 0 ? fmtE(m.haut) : '—') + '</td></tr>';
    }
    function titre(n, label, k) { return '<div class="av-box-title av-mm-titre"><span>' + n + '. ' + label + '</span>' + etat(k) + '</div>' + (act[k] && r[k].central > 0 ? '<div class="av-mm-res">Résultat : <b>' + fmtE(r[k].bas) + '</b> · <b>' + fmtE(r[k].central) + '</b> · <b>' + fmtE(r[k].haut) + '</b> <span>(bas · central · haut)</span></div>' : (RAISON[k] ? '<div class="av-mm-res av-meth-manque">Pas de résultat : ' + esc(RAISON[k]) + '.</div>' : '')); }

    var origine = { saisie: 'prix saisis ci-dessous', comparables: 'les ' + inp._nbComparables + ' comparable' + (inp._nbComparables > 1 ? 's' : '') + ' inclus (quart bas, médiane, quart haut)', marche: 'le prix du marché repris de l\'étude (aucun comparable inclus pour l\'instant)', retenu: 'le prix au m² saisi dans « Valeur vénale retenue » (± 5 %)', aucune: 'rien pour l\'instant' }[inp._compOrigine];
    var baseTxt = inp._estTerrain ? 'la contenance totale du terrain, ' + fmt(r.comparaison.base) + ' m²' : esc(r.comparaison.baseType) + ' ' + fmt(r.comparaison.base) + ' m²';
    var baseRetenue = inp._terrainOff ? 'Le bâti seul (lot) : le terrain et la surface constructible de l\'immeuble sont ignorés, « Sol + construction » n\'est pas utilisée.' : (inp._baseEval === 'deux' ? 'Le bâti et le terrain.' : (inp._estTerrain ? 'Le terrain.' : 'Le bâti, avec son terrain s\'il est renseigné.'));
    return head('Fourchette multi-méthodes', 'Trois méthodes, une fourchette basse · centrale · haute') +
      '<div class="av-tip av-intro">Chaque méthode donne une valeur basse, centrale et haute ; la synthèse en fait la moyenne selon leur poids. <b>Une cellule vide n\'est pas un oubli</b> : elle affiche en gris la valeur calculée d\'office' + (_terrLbl ? ' (comparables, étude de marché, repères du territoire ' + esc(_terrLbl) + ')' : '') + '. Saisissez un chiffre pour la remplacer, effacez-le pour revenir au calcul. Aide à la décision : ni expertise ni acte notarié.</div>' +

      '<div class="av-box av-mm-synthese">' +
        '<div class="av-box-title">Résultat des méthodes, avant décote</div>' +
        '<table class="av-mm-table"><thead><tr><th scope="col">Méthode</th><th scope="col">Bas</th><th scope="col">Central</th><th scope="col">Haut</th></tr></thead><tbody>' +
          ligne('comparaison', 'Comparaison') + ligne('solConstruction', 'Sol + construction') + ligne('capitalisation', 'Capitalisation des loyers') +
          '<tr class="av-mm-total"><th scope="row">Synthèse (moyenne pondérée)</th><td>' + fmtE(r.synthese.bas) + '</td><td><b>' + fmtE(r.synthese.central) + '</b></td><td>' + fmtE(r.synthese.haut) + '</td></tr>' +
        '</tbody></table>' +
        '<div class="av-tip">Arrondi au millier d\'euros (à 50 000 € au-dessus d\'un million).' + (somme > 0 ? '' : ' <b>Aucune méthode n\'a encore de quoi calculer</b> : voyez sous chaque méthode ce qui manque.') + '</div>' +
      '</div>' +

      '<div class="av-box"><div class="av-box-title">Sur quoi porte l\'évaluation</div>' +
        '<div class="av-grid-2">' +
          '<div class="av-field"><label>Évaluer</label><select data-p="methodesV2.baseEval">' +
            ['auto|Automatique (selon le type de bien)', 'bati|Le bâti seul (appartement, lot)', 'terrain|Le terrain', 'deux|Le bâti et le terrain'].map(function (o) { var v = o.split('|'); return '<option value="' + v[0] + '"' + ((inp._baseEval || 'auto') === v[0] ? ' selected' : '') + '>' + v[1] + '</option>'; }).join('') +
          '</select></div>' +
          '<div class="av-field"><label>Ce qui est retenu</label><div class="av-cmp-calc">' + baseRetenue + '</div></div>' +
        '</div>' +
        '<div class="av-tip">Type du bien : <b>' + esc(d.bien.type || '—') + '</b>. Ce choix décide seulement si « Sol + construction » est utilisée : pour un appartement elle ne l\'est pas (le terrain appartient à la copropriété), pour un terrain ou une maison elle l\'est. Les deux autres méthodes ne changent pas.</div>' +
      '</div>' +

      '<div class="av-box">' + titre(1, 'Comparaison', 'comparaison') +
        '<div class="av-tip">Prix au m² × ' + baseTxt + '. Prix tirés de : <b>' + origine + '</b>.</div>' +
        '<label class="av-mm-lbl">Prix au m² de référence (€/m²)</label>' +
        tri3('methodesV2.comparaison.prixM2', inp._compAuto, '') +
        (inp._estTerrain && inp._abattement && inp._abattement.on ? '<div class="av-tip">Grand terrain : le prix au m² de référence (celui d\'une parcelle d\'environ 1 000 m²) est réduit pour ' + fmt(inp._contenance) + ' m² — abattement de contenance α = ' + String(inp._abattement.alpha).replace('.', ',') + (inp._K !== 1 ? ', puis décote opérateur × ' + fmt(inp._K, 2) : '') + '. Prix appliqué : <b>' + fmt(inp.comparaison.bas) + ' · ' + fmt(inp.comparaison.central) + ' · ' + fmt(inp.comparaison.haut) + ' €/m²</b>. Réglage : rubrique « Stratégie &amp; coût acquéreur ».</div>' : '') +
      '</div>' +

      '<div class="av-box">' + titre(2, 'Sol + construction', 'solConstruction') +
        '<div class="av-tip">Valeur du terrain (charge foncière) + ce que coûterait la construction, diminuée de sa vétusté. Adaptée au terrain à bâtir et au bien récent.</div>' +
        '<label class="av-mm-lbl">Valeur du terrain — charge foncière (€)</label>' +
        tri3('methodesV2.solConstruction.chargeFonciere', inp._cfSaisie ? null : inp.chargeFonciere, inp._estTerrain ? 'Calcul d\'office : prix au m² du terrain (étude)' + ((inp._abattement && inp._abattement.on) ? ' après abattement de contenance (' + fmt(inp._abattement.m2Brut) + ' → ' + fmt(inp._abattement.m2Dec) + ' €/m²)' : '') + ' × ' + fmt(inp._contenance) + ' m²' + (inp._K !== 1 ? ' × ' + fmt(inp._K, 2) + ' (acquéreur professionnel)' : '') + '.' : 'Pour un bien bâti, la valeur du terrain n\'est pas calculée d\'office : saisissez-la si vous utilisez cette méthode.') +
        '<div class="av-grid-4">' +
          fld('Coût de construction (€/m²)', 'methodesV2.solConstruction.coutShonM2', { type: 'number', ph: ((inp._terr.cout || {}).shon ? fmt((inp._terr.cout || {}).shon) + ' (repère)' : ''), tip: 'Surface constructible : ' + (inp.shon ? fmt(inp.shon) + ' m²' : 'non renseignée') }) +
          fld('Coût des annexes (€/m²)', 'methodesV2.solConstruction.coutAnnexesM2', { type: 'number', ph: ((inp._terr.cout || {}).annexes ? fmt((inp._terr.cout || {}).annexes) + ' (repère)' : ''), tip: 'Sur la surface hors œuvre au-delà de la surface de plancher' }) +
          fld('Forfait (€)', 'methodesV2.solConstruction.forfait', { type: 'number', tip: 'Piscine, voirie, aménagements' }) +
          fld('Vétusté (%)', 'methodesV2.solConstruction.vetustePct', { type: 'number', ph: vetusteGlobale(d) + ' (grille d\'état)' }) +
        '</div>' +
        '<label class="av-mm-lbl">Prime de rareté (%)</label>' +
        tri3('methodesV2.solConstruction.prime', inp.prime, 'Plus-value d\'un terrain rare ou recherché (vue mer, littoral, marché tendu).') +
        (r.solConstruction.batiNeuf > 0 ? '<div class="av-tip">Construction à neuf : ' + fmtE(r.solConstruction.batiNeuf) + ' ; après vétusté : ' + fmtE(r.solConstruction.batiDeprecie) + '.</div>' : '') +
      '</div>' +

      '<div class="av-box">' + titre(3, 'Capitalisation des loyers', 'capitalisation') +
        '<div class="av-tip">Ce que vaut le bien d\'après les loyers qu\'il rapporte (baux à l\'année et locations saisonnières). Utile pour un bien loué ou de rapport ; sans loyer, la méthode n\'est pas utilisée.</div>' +
        (lotRows || '') +
        '<button class="av-add" data-listadd="methodesV2.lots" style="border:1px solid var(--av-blue);border-radius:6px;padding:.25rem .6rem;margin:.3rem 0;">+ Ajouter un lot loué</button>' +
        (lots.length ? '<div class="av-grid-4">' +
          fld('Gestion saisonnière (%)', 'methodesV2.charges.gestionSaisonnierePct', { type: 'number', ph: '25 (repère)', tip: 'Conciergerie, ménage, commissions' }) +
          fld('Vacance (%)', 'methodesV2.charges.vacancePct', { type: 'number', ph: '5 (repère)', tip: 'Périodes sans locataire' }) +
          fld('Charges (€/an)', 'methodesV2.charges.forfaitCharges', { type: 'number', tip: 'Taxe foncière, assurance, entretien' }) +
          '<div class="av-field"><label>Revenu net par an</label><div class="av-cmp-calc hl">' + fmtE(rev.revenuNet) + '</div></div>' +
        '</div>' +
        '<div class="av-tip">Revenu brut ' + fmtE(rev.revenuBrut) + ' (à l\'année ' + fmtE(rev.revenuAnnuel) + ' + saisonnier ' + fmtE(rev.revenuSaisonnier) + ') − charges ' + fmtE(rev.charges) + '.</div>' +
        '<label class="av-mm-lbl">Taux de capitalisation (%)</label>' +
        tri3('methodesV2.taux', inp.taux, 'Rendement attendu par un acquéreur. Un taux bas donne une valeur haute.') : '') +
      '</div>' +

      '<div class="av-box"><div class="av-box-title">Poids de chaque méthode</div>' +
        '<div class="av-grid-3">' +
          fld('Comparaison', 'methodesV2.poids.comparaison', { type: 'number', tip: act.comparaison ? 'Compte pour ' + part('comparaison') + ' % de la synthèse' : 'Non utilisée' }) +
          fld('Sol + construction', 'methodesV2.poids.solConstruction', { type: 'number', tip: act.solConstruction ? 'Compte pour ' + part('solConstruction') + ' % de la synthèse' : 'Non utilisée' }) +
          fld('Capitalisation', 'methodesV2.poids.capitalisation', { type: 'number', tip: act.capitalisation ? 'Compte pour ' + part('capitalisation') + ' % de la synthèse' : 'Non utilisée' }) +
        '</div>' +
        '<div class="av-tip">Seul le rapport entre les poids compte, et seulement entre les méthodes utilisées : une méthode sans donnée ne tire pas la synthèse vers zéro.</div>' +
      '</div>' +
      renderPontValeur(syntheseFinale(d)) +
      renderLectureComparables(d);
  }

  // Écran : passage des méthodes (avant décote) à la valeur de l'avis.
  function renderPontValeur(F) {
    var n = F.net.synthese, b0 = F.brut.synthese;
    function l(lbl, v, fort) { return '<div class="av-r-row' + (fort ? ' hl' : '') + '"><span>' + lbl + '</span><span>' + v + '</span></div>'; }
    return '<div class="av-result"><div class="av-box-title">Des méthodes à la valeur de l\'avis</div>' +
      l('Synthèse des méthodes, avant décote', fmtE(b0.central)) +
      (F.dEtat > 0 ? l('Décote d\'état / vétusté', '−' + F.dEtat + ' %') : '') +
      (F.dContr > 0 ? l('Décote de contraintes du terrain', '−' + String(F.dContr).replace('.', ',') + ' %') : '') +
      (F.dOcc > 0 ? l('Décote d\'occupation', '−' + F.dOcc + ' %') : '') +
      (F.dEtat > 0 || F.dContr > 0 || F.dOcc > 0 ? '' : l('Décote', 'aucune')) +
      l('Valeur après décotes (bas / central / haut)', fmtE(n.bas) + ' / ' + fmtE(n.central) + ' / ' + fmtE(n.haut), true) +
      l('Valeur retenue par l\'avis (rubrique « Valeur vénale retenue »)', fmtE(F.retenue.bas) + ' – ' + fmtE(F.retenue.haut), true) +
      (F.coherent ? '<div class="small text-muted mt-1">Les deux lectures concordent. La stratégie de prix part de la valeur après décotes.</div>'
        : '<div class="small mt-1" style="color:#dc3545;">⛔ Écart de ' + fmt(Math.abs(Math.round(F.ecartPct))) + ' % entre la synthèse après décotes et la valeur retenue : le document afficherait deux valeurs. Ajustez la pondération ci-dessus ou les bornes de la valeur retenue.</div>') +
      '<div class="small text-muted">La décote d\'état s\'applique à la comparaison (les comparables sont en état courant) ; « Sol + construction » porte déjà sa vétusté.</div>' +
      '</div>';
  }
  // Écran : ce que disent les comparables retenus.
  function renderLectureComparables(d) {
    var L = lectureComparables(d);
    if (!L.n && !L.ecartes.length) return '<div class="av-box"><div class="av-box-title">Comparables retenus</div><div class="av-tip">Aucun comparable exploitable (surface et prix renseignés, case « inclus » cochée).</div></div>';
    var rem = remarquesComparables(d, L);
    return '<div class="av-box"><div class="av-box-title">Comparables retenus : ' + L.n + ' (' + L.ventes + ' vente' + (L.ventes > 1 ? 's' : '') + ', ' + L.annonces + ' annonce' + (L.annonces > 1 ? 's' : '') + ')</div>' +
      (L.n ? '<div class="small">Surfaces de ' + fmt(Math.round(L.surfMin)) + ' à ' + fmt(Math.round(L.surfMax)) + ' m² · €/m² médian ' + fmt(L.m2Med) + ' €' + (segmentApplicable(d) ? ' · ' + L.anciens + ' ancien' + (L.anciens > 1 ? 's' : '') + ', ' + L.neufs + ' neuf' + (L.neufs > 1 ? 's' : '') + ', ' + L.nonPrecises + ' non précisé' + (L.nonPrecises > 1 ? 's' : '') : '') + '.</div>' : '') +
      (rem.length ? '<ul class="small" style="margin:.3rem 0 0;padding-left:1.1rem;">' + rem.map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('') + '</ul>' : '') +
      '</div>';
  }

  // ── Cadastre (LOT D) ─────────────────────────────────────────────────────────
  // Chargeur pdf.js à la demande (CDN cdnjs) — lecture 100 % côté client.
  var _pdfjsLoading = null;
  function loadPdfJs() {
    if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
    if (_pdfjsLoading) return _pdfjsLoading;
    var BASE = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/';
    _pdfjsLoading = new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = BASE + 'pdf.min.js';
      s.onload = function () {
        try { window.pdfjsLib.GlobalWorkerOptions.workerSrc = BASE + 'pdf.worker.min.js'; } catch (e) {}
        resolve(window.pdfjsLib);
      };
      s.onerror = function () { reject(new Error('Chargement pdf.js impossible')); };
      document.head.appendChild(s);
    });
    return _pdfjsLoading;
  }

  function importCadastrePdf(file) {
    if (!file) return;
    toast('Lecture du PDF cadastral…');
    loadPdfJs().then(function (pdfjsLib) {
      return file.arrayBuffer().then(function (buf) {
        return pdfjsLib.getDocument({ data: buf }).promise;
      }).then(function (pdf) {
        var pages = [];
        for (var i = 1; i <= pdf.numPages; i++) pages.push(i);
        return Promise.all(pages.map(function (n) {
          return pdf.getPage(n).then(function (pg) { return pg.getTextContent(); })
            .then(function (tc) { return tc.items.map(function (it) { return it.str; }).join(' '); });
        }));
      });
    }).then(function (texts) {
      var txt = texts.join(' \n ').replace(/\s+/g, ' ');
      parseCadastreText(txt);
    }).catch(function (e) {
      toast('PDF illisible (scan image ?) : ' + e.message + ' — saisie manuelle.', true);
    });
  }

  // Extraction best-effort depuis le texte d'un relevé / fiche parcelle.
  function parseCadastreText(txt) {
    var cad = state.data.cadastre;
    var hit = [];
    var section = '', numero = '', contenance = '';
    // Référence : "Référence cadastrale de la parcelle : 000 AX 07" ou "Section AX N° 7"
    var mRef = txt.match(/parcelle[^:]{0,30}:?\s*([0-9]{0,3}\s*[A-Z]{1,2})\s*0*([0-9]{1,4})/i)
            || txt.match(/section\s*:?\s*([A-Z]{1,2})\b[^0-9]{0,12}(?:n[°o]|numéro)?\s*0*([0-9]{1,4})/i);
    if (mRef) {
      section = mRef[1].replace(/\s+/g, '').replace(/^0+/, '');
      numero = String(parseInt(mRef[2], 10));
      hit.push('référence ' + section + ' ' + numero);
    }
    // Contenance : "Contenance cadastrale : 1 125 m²" (ou en ares/centiares "11 a 25 ca")
    var mCont = txt.match(/contenance[^0-9]{0,20}([0-9][0-9\s.]{1,9})\s*m²/i);
    if (mCont) { contenance = String(num(mCont[1])); hit.push('contenance ' + contenance + ' m²'); }
    else {
      var mAca = txt.match(/([0-9]{1,3})\s*ha\s*([0-9]{1,2})\s*a\s*([0-9]{1,2})\s*ca/i) || txt.match(/([0-9]{1,2})\s*a\s*([0-9]{1,2})\s*ca/i);
      if (mAca) {
        var m2;
        if (mAca.length === 4) m2 = num(mAca[1]) * 10000 + num(mAca[2]) * 100 + num(mAca[3]);
        else m2 = num(mAca[1]) * 100 + num(mAca[2]);
        contenance = String(m2); hit.push('contenance ' + m2 + ' m²');
      }
    }
    // Adresse : "Adresse : Chemin ..." → complète bien.adresse si vide
    var mAdr = txt.match(/adresse[^:]{0,10}:\s*([A-Za-z0-9À-ÿ' ,.-]{5,80}?)(?:\s{2,}|Contenance|Section|Références|$)/i);
    if (mAdr && !state.data.bien.adresse) { state.data.bien.adresse = mAdr[1].trim(); hit.push('adresse'); }

    if (!hit.length) { toast('Aucune donnée reconnue dans le PDF — saisie manuelle.', true); return; }
    if (cad.mode === 'multiple') {
      // Ajoute une parcelle à l'ensemble (n'écrase pas les précédentes).
      if (!Array.isArray(cad.parcelles)) cad.parcelles = [];
      cad.parcelles.push({ section: section, numero: numero, feuille: '', contenance: contenance, origine: '', nue: !!(state.data.bien && isTerrain(state.data.bien.type)), zonage: '', note: 'Importé PDF' });
      toast('Parcelle ajoutée : ' + hit.join(' · '));
    } else {
      if (section) cad.section = section;
      if (numero) cad.numero = numero;
      if (contenance) cad.contenance = contenance;
      toast('Importé : ' + hit.join(' · '));
    }
    showSection('cadastre');
  }

  // Pré-remplissage via API Carto IGN (cadastre) depuis les coordonnées GPS de l'étude.
  function prefillCadastreIgn() {
    var lat = num(getPath(state.data, 'loc.lat')), lon = num(getPath(state.data, 'loc.lon'));
    if (!lat || !lon) { toast('Coordonnées GPS absentes (section « Localisation »)', true); return; }
    toast('Interrogation API Carto IGN…');
    var geom = encodeURIComponent(JSON.stringify({ type: 'Point', coordinates: [lon, lat] }));
    fetch('https://apicarto.ign.fr/api/cadastre/parcelle?geom=' + geom, { headers: { 'Accept': 'application/json' } })
      .then(function (r) { return r.ok ? r.json() : Promise.reject(new Error('HTTP ' + r.status)); })
      .then(function (fc) {
        var f = fc && fc.features && fc.features[0];
        if (!f) { toast('Aucune parcelle trouvée à ces coordonnées', true); return; }
        var p = f.properties || {};
        var cad = state.data.cadastre;
        var sec = p.section || '', numP = p.numero ? String(parseInt(p.numero, 10) || p.numero) : '', cont = p.contenance ? String(num(p.contenance)) : '', feu = p.feuille ? String(p.feuille) : '';
        if (cad.mode === 'multiple') {
          if (!Array.isArray(cad.parcelles)) cad.parcelles = [];
          cad.parcelles.push({ section: sec, numero: numP, feuille: feu, contenance: cont, origine: '', nue: !!(state.data.bien && isTerrain(state.data.bien.type)), zonage: '', note: 'IGN' });
        } else {
          if (sec) cad.section = sec;
          if (numP) cad.numero = numP;
          if (cont) cad.contenance = cont;
          if (feu) cad.feuille = feu;
        }
        showSection('cadastre');
        toast('IGN : ' + [sec, numP].filter(Boolean).join(' ') + (cont ? ' · ' + cont + ' m²' : ''));
      })
      .catch(function (e) { toast('API Carto IGN indisponible (' + e.message + ') — saisie manuelle.', true); });
  }

  // Importe les ventes DVF proches (transactions individuelles de l'étude) comme comparables
  function importDvf() {
    var tx = window.__fidiTransactions || [];
    if (!tx.length) { toast('Aucune transaction DVF chargée', true); return; }
    var typeBien = (state.data.bien.type || '').toLowerCase();
    var wantMaison = /maison|villa/.test(typeBien);
    var sref = num(state.data.bien.surfaceCarrez);
    // Filtre par type, surface bâtie présente, puis tri par proximité de surface
    var rows = tx.filter(function (r) {
      if (!num(r.surface_bati) || !num(r.prix)) return false;
      var tl = (r.type_local || '').toLowerCase();
      if (wantMaison) return tl.indexOf('maison') >= 0;
      return tl.indexOf('appartement') >= 0;
    });
    rows.sort(function (x, y) { return Math.abs(num(x.surface_bati) - sref) - Math.abs(num(y.surface_bati) - sref); });
    var top = rows.slice(0, 8);
    if (!top.length) { toast('Aucune vente du même type', true); return; }
    var existing = {};
    state.data.comparables.forEach(function (c) { if (c.nature === 'vendu') existing[c.adresse + '|' + c.prix] = true; });
    var added = 0;
    top.forEach(function (r) {
      var keyD = (r.adresse || '') + '|' + r.prix;
      if (existing[keyD]) return;
      state.data.comparables.push(comparableTemplate({
        nature: 'vendu', source: 'DVF', type: r.type_local || '', secteur: r.adresse || '',
        surface: r.surface_bati, prix: r.prix, date: r.date || '', adresse: r.adresse || ''
      }));
      added++;
    });
    showSection('comparables');
    toast(added + ' vente(s) DVF importée(s)');
  }

  // Extraction best-effort depuis le texte d'une annonce collée
  function parsePaste() {
    var ta = document.getElementById('avPasteText');
    var txt = ta ? ta.value : '';
    if (!txt.trim()) { toast('Collez d\'abord un texte', true); return; }
    var t = txt.replace(/ /g, ' ');
    // Prix : plus grand nombre suivi de € (ou précédé de "prix")
    var prix = '';
    var prixMatches = t.match(/(\d[\d .]{2,})\s*€/g) || [];
    if (prixMatches.length) {
      var vals = prixMatches.map(function (s) { return num(s.replace(/[^\d]/g, '')); });
      prix = String(Math.max.apply(null, vals));
    }
    // Surface : nombre suivi de m²/m2
    var surf = '';
    var sm = t.match(/(\d+(?:[.,]\d+)?)\s*m(?:²|2)/i);
    if (sm) surf = sm[1].replace(',', '.');
    // Type
    var type = '';
    var tm = t.match(/\b(studio|T\s?[1-6]|F\s?[1-6]|maison|villa|appartement)\b/i);
    if (tm) type = tm[1].toUpperCase().replace(/\s+/g, '');
    if (!prix && !surf) { toast('Rien d\'exploitable trouvé', true); return; }
    state.data.comparables.push(comparableTemplate({ nature: 'annonce', source: 'Autre', type: type, surface: surf, prix: prix, note: 'Importé par collage' }));
    if (ta) ta.value = '';
    showSection('comparables');
    toast('Annonce ajoutée (à vérifier)');
  }

  function navSection(dir) {
    // Suit l'ordre RÉEL des onglets affichés (nature/mode-dependent), pas la liste
    // statique SECTIONS. Sinon en location : loyers (masqué) et locatif (dynamique)
    // décalent la nav et « Suivant » renvoie à la mauvaise section.
    var vis = visibleSections();
    var i = vis.findIndex(function (s) { return s.id === state.section; });
    if (i < 0) { showSection(vis[0].id); return; }
    var j = i + dir;
    if (j >= 0 && j < vis.length) showSection(vis[j].id);
  }
  function togglePreview() {
    state.preview = !state.preview;
    var lay = document.getElementById('avLayout');
    var wrap = document.getElementById('avPreviewWrap');
    if (lay) lay.classList.toggle('av-with-preview', state.preview);
    if (wrap) wrap.style.display = state.preview ? '' : 'none';
    majBoutonApercu();
    if (estMobile()) { var corps = document.querySelector('#avisModal .modal-body'); if (corps) corps.scrollTop = 0; }
    refreshOutputs();
    ajusterHauteurs();   // la largeur du formulaire vient de changer
  }

  // ── Actions ─────────────────────────────────────────────────
  // Métadonnées d'un avis sauvegardé (pour picker + bibliothèque)
  function avisMeta(ref) {
    try {
      var raw = localStorage.getItem(AVIS_PREFIX + ref);
      if (!raw) return { ref: ref };
      var d = JSON.parse(raw), c = compute(d);
      return {
        ref: ref,
        date: (d.metadata && d.metadata.date) || '',
        client: (d.metadata && d.metadata.client) || '',
        commune: (d.bien && d.bien.commune) || (d.loc && d.loc.adresse) || '',
        type: (d.bien && d.bien.type) || '',
        valeur: (c.voccBas && c.voccHaut) ? (fmt(c.voccBas) + ' – ' + fmt(c.voccHaut) + ' €') : ''
      };
    } catch (e) { return { ref: ref }; }
  }
  function avisList() { return listSavedAvis().map(avisMeta); }

  function refreshSavedSelect() {
    var sel = document.getElementById('avSavedSelect');
    if (!sel) return;
    var metas = avisList();
    function dmy(s) { var d = s ? new Date(s) : null; return (d && !isNaN(d)) ? d.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric' }) : (s || ''); }
    sel.innerHTML = '<option value="">— Avis sauvegardés (' + metas.length + ') —</option>' +
      metas.map(function (m, i) {
        // Numéro chronologique : le plus récent porte le plus grand numéro.
        // Libellé reconnaissable : n° · nom (destinataire, sinon type + commune) · réf · date · valeur.
        var n = metas.length - i;
        var nom = m.client || [m.type, m.commune].filter(Boolean).join(' ') || 'Sans destinataire';
        var parts = ['#' + n, nom, refAff(m.ref)];
        if (m.date) parts.push(dmy(m.date));
        if (m.valeur) parts.push(m.valeur);
        return '<option value="' + esc(m.ref) + '">' + esc(parts.join(' · ')) + '</option>';
      }).join('');
  }

  // Bibliothèque « Mes avis de valeur » (accessible depuis l'étude)
  function openLibrary() {
    if (typeof bootstrap === 'undefined') { alert('Bootstrap non chargé.'); return; }
    var root = document.getElementById('avisLibRoot');
    if (!root) { root = document.createElement('div'); root.id = 'avisLibRoot'; document.body.appendChild(root); }
    var metas = avisList();
    var rows = metas.length ? metas.map(function (m) {
      return '<div class="av-lib-item">' +
        '<div class="av-lib-info"><div class="av-lib-ref">' + esc(refAff(m.ref)) + '</div>' +
        '<div class="av-lib-sub">' + esc((m.type ? m.type + ' · ' : '') + (m.commune || '') + (m.date ? ' · ' + m.date : '')) + '</div>' +
        '<div class="av-lib-val">' + (m.valeur || '—') + '</div></div>' +
        '<div class="av-lib-act">' +
        '<button class="btn btn-sm btn-primary" onclick="AvisValeur.open(\'' + esc(m.ref).replace(/'/g, "\\'") + '\')">Ouvrir</button>' +
        '</div></div>';
    }).join('') : '<div class="av-tip" style="padding:1rem;text-align:center;">Aucun avis sauvegardé pour le moment.</div>';
    root.innerHTML = '<div class="modal fade" id="avisLibModal" tabindex="-1" aria-hidden="true"><div class="modal-dialog modal-dialog-scrollable"><div class="modal-content">' +
      '<div class="modal-header" style="background:var(--av-blue);color:#fff;"><h5 class="modal-title">Mes avis de valeur</h5>' +
      '<button type="button" class="btn-close" style="filter:invert(1)" data-bs-dismiss="modal"></button></div>' +
      '<div class="modal-body" id="avisLibBody">' + rows + '</div>' +
      '<div class="modal-footer"><button class="btn btn-sm btn-outline-primary" onclick="AvisValeur.open()">+ Nouvel avis</button></div>' +
      '</div></div></div>';
    var el = document.getElementById('avisLibModal');
    el.addEventListener('hidden.bs.modal', function () { el.remove(); });
    new bootstrap.Modal(el).show();
  }
  function doNew() {
    state.data = ensureExpertBlock(buildPrefillFromEtude(null, null));
    showSection('metadata'); toast('Nouveau brouillon');
  }
  // Rafraîchit l'avis depuis l'étude en cours SANS effacer le travail fait : une valeur fournie
  // par l'étude remplace l'ancienne ; ce que l'étude ne fournit pas est conservé (référence,
  // destinataire, photos, comparables saisis, textes…). L'état d'avant reste dans l'historique.
  function fusionnerPrefill(actuel, neuf) {
    var vide = function (v) { return v == null || v === '' || (Array.isArray(v) && !v.length); };
    var estObjet = function (v) { return v && typeof v === 'object' && !Array.isArray(v); };
    // Une valeur égale au modèle vierge ne vient pas de l'étude : elle ne remplace rien
    // (sinon un taux ou un texte modifié à la main reviendrait à sa valeur par défaut).
    (function aller(cible, source, vierge, racine) {
      Object.keys(source).forEach(function (k) {
        if (racine && (k === 'signataire' || k === '__saved')) return;
        var s = source[k], v = vierge ? vierge[k] : undefined;
        if (estObjet(s)) { if (!estObjet(cible[k])) cible[k] = {}; aller(cible[k], s, estObjet(v) ? v : null, false); }
        else if (!vide(s) && JSON.stringify(s) !== JSON.stringify(v)) cible[k] = s;
      });
    })(actuel, neuf, defaultData(), true);
    return actuel;
  }
  // Complète les cellules restées vides avec ce que l'étude sait (prix du marché, sources, surface, commune, commentaire…).
  // Une cellule déjà remplie n'est jamais touchée ; la référence, la date, la nature, le destinataire, le signataire, l'occupation
  // et le prix de cession ne viennent jamais de l'étude. Rend le nombre de cellules complétées.
  function completerDepuisEtude(actuel, neuf) {
    var vide = function (v) { return v == null || v === '' || (Array.isArray(v) && !v.length); };
    var estObjet = function (v) { return v && typeof v === 'object' && !Array.isArray(v); };
    var JAMAIS = { 'metadata.ref': 1, 'metadata.date': 1, 'metadata.nature': 1, 'metadata.client': 1, 'bien.statut': 1, 'bien.prixVente': 1, 'bien.photos': 1, 'bien.type': 1 };
    var n = 0, vierge0 = defaultData();
    (function aller(cible, source, vierge, chemin) {
      Object.keys(source).forEach(function (k) {
        var ch = chemin ? chemin + '.' + k : k;
        if (!chemin && (k === 'signataire' || k === 'comparables' || k === 'loyers' || k === 'vigilances' || k === 'atouts' || k.charAt(0) === '_')) return;
        if (JAMAIS[ch] || k.charAt(0) === '_') return;
        var s = source[k], v = vierge ? vierge[k] : undefined;
        if (estObjet(s)) { if (cible[k] == null) cible[k] = {}; if (estObjet(cible[k])) aller(cible[k], s, estObjet(v) ? v : null, ch); return; }
        if (vide(s) || JSON.stringify(s) === JSON.stringify(v)) return;          // rien à apporter
        var c = cible[k];
        // Liste vide, ou liste faite uniquement de lignes vides (modèle vierge) : remplacée ; sinon gardée.
        var listeVide = Array.isArray(c) && c.every(function (x) { return x == null || x === '' || (typeof x === 'object' && Object.keys(x).every(function (y) { return vide(x[y]); })); });
        if (vide(c) || (Array.isArray(s) && listeVide)) { cible[k] = JSON.parse(JSON.stringify(s)); n++; }
      });
    })(actuel, neuf, vierge0, '');
    return n;
  }
  function doPrefill() {
    if (!window.__fidiData) { toast('Lancez d\'abord une analyse', true); return; }
    var neuf = buildPrefillFromEtude(window.__fidiData, window.__fidiInputs);
    var m = (state.data && state.data.metadata) || {};
    var ref = (m.ref || '').trim();
    if (ref) avisPushHistory(ref);
    // Identité de l'avis et choix de l'utilisateur : jamais remplacés par l'étude.
    var garde = { ref: m.ref, date: m.date, nature: m.nature, client: m.client };
    var photos = state.data && state.data.bien && state.data.bien.photos;
    state.data = ensureExpertBlock(state.data ? fusionnerPrefill(state.data, neuf) : neuf);
    Object.keys(garde).forEach(function (k) { if (garde[k]) state.data.metadata[k] = garde[k]; });
    if (photos && photos.length) state.data.bien.photos = photos;
    if (window.FidiGuard) { window.FidiGuard.setDirty(); window.FidiGuard.saveHandler = fidiAvisGuardSave; }
    scheduleAvisAutoSave();
    showSection(state.section); toast('Avis mis à jour depuis l\'étude — vos saisies sont conservées');
  }
  function doSave() {
    if (state._cloudReloadPending) { toast('Chargement cloud en cours — patientez avant d\'enregistrer', true); return; }
    var ref = (state.data.metadata.ref || '').trim();
    if (!ref) { toast('Référence requise', true); return; }
    // Rattache l'avis à l'étude courante (pour la reprise automatique) + marque comme sauvegardé.
    if (!state.data.__srcKey && window.__fidiData) {
      try { state.data.__srcKey = etudeKeyOf(window.__fidiData, window.__fidiInputs); } catch (e) {}
    }
    state.data.__saved = true;
    try {
      localStorage.setItem(AVIS_PREFIX + ref, JSON.stringify(state.data));
      try { localStorage.setItem('fidi:avis:last', ref); } catch (e) {}
      refreshSavedSelect(); toast('Avis enregistré');
      if (window.FidiGuard) FidiGuard.setClean(); // données à jour → plus de garde-fou
      avisPushHistory(ref); // historique local : 10 dernières versions (rotation)
    }
    catch (e) { toast('Erreur de sauvegarde', true); }
    // En ligne : l'avis complet et une version retrouvable dans « Mes avis & versions ».
    enregistrerEnLigne({ motif: 'manuel' }, true);
    cloudSaveAvis(ref, true); // fiche Notion (suivi CRM), en arrière-plan
  }
  // Sauvegarde appelée par le garde-fou sortie (bouton « Enregistrer » de la modale de sortie).
  function fidiAvisGuardSave() { try { doSave(); } catch (e) {} return Promise.resolve(); }

  // ── Historique local : 10 dernières versions par avis (rotation, anti-perte) ────
  function histKey(ref) { return AVIS_PREFIX + ref + '::hist'; }
  function avisPushHistory(ref) {
    if (!ref) return;
    try {
      var snap = JSON.stringify(state.data);
      var arr = [];
      try { arr = JSON.parse(localStorage.getItem(histKey(ref)) || '[]'); } catch (e) { arr = []; }
      if (!Array.isArray(arr)) arr = [];
      if (arr.length && arr[0].d === snap) return; // identique à la dernière → pas de doublon
      arr.unshift({ ts: Date.now(), d: snap });
      arr = arr.slice(0, 10); // ne garde que les 10 dernières, les plus anciennes sont supprimées
      try { localStorage.setItem(histKey(ref), JSON.stringify(arr)); }
      catch (e) { while (arr.length > 1) { arr.pop(); try { localStorage.setItem(histKey(ref), JSON.stringify(arr)); break; } catch (_) {} } }
    } catch (e) {}
  }
  // ── Sauvegarde fichier (export/import JSON) — à déposer dans le dossier du bien ──
  function avisExportJson() {
    try {
      var meta = (state.data && state.data.metadata) || {};
      var ref = (meta.ref || 'avis').trim();
      var client = (meta.client || '').trim();
      var base = ['Avis', client, ref].filter(Boolean).join('_').replace(/[^a-zA-Z0-9]+/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, '') || 'Avis';
      var s = new Date();
      var p2 = function (n) { return String(n).padStart(2, '0'); };
      var stamp = s.getFullYear() + p2(s.getMonth() + 1) + p2(s.getDate()) + '_' + p2(s.getHours()) + p2(s.getMinutes());
      var payload = { _fidi: 'avis', app_version: (window.APP_VERSION || ''), ref: ref, exportedAt: s.toISOString(), data: state.data };
      var blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a'); a.href = url; a.download = base + '_' + stamp + '.json';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
      toast('Sauvegarde exportée — déposez le .json dans le dossier du bien');
    } catch (e) { toast('Export impossible : ' + e.message, true); }
  }
  function avisImportJson(file) {
    if (!file) return;
    var r = new FileReader();
    r.onload = function () {
      try {
        var j = JSON.parse(r.result);
        var d = (j && j.data) ? j.data : j; // tolère un JSON de données brut
        if (!d || typeof d !== 'object' || !d.metadata) { toast('Fichier de sauvegarde invalide', true); return; }
        if (!confirm('Importer cette sauvegarde ? L\'avis courant sera remplacé (il est d\'abord ajouté à l\'historique).')) return;
        try { var cur = (state.data && state.data.metadata && state.data.metadata.ref || '').trim(); if (cur) avisPushHistory(cur); } catch (e) {}
        state.data = ensureExpertBlock(d);
        state.data.__saved = true;
        var ref = (state.data.metadata && state.data.metadata.ref || '').trim();
        if (ref) { try { localStorage.setItem(AVIS_PREFIX + ref, JSON.stringify(state.data)); } catch (e) {} }
        refreshSavedSelect();
        showSection('metadata');
        toast('Sauvegarde importée : ' + ref);
      } catch (e) { toast('Import impossible : ' + e.message, true); }
    };
    r.readAsText(file);
  }
  function doHistory() {
    var ref = (state.data && state.data.metadata && state.data.metadata.ref || '').trim();
    if (!ref) { toast('Référence requise', true); return; }
    var arr = [];
    try { arr = JSON.parse(localStorage.getItem(histKey(ref)) || '[]'); } catch (e) { arr = []; }
    if (typeof bootstrap === 'undefined') { alert('Bootstrap non chargé.'); return; }
    var root = document.getElementById('avisHistRoot');
    if (!root) { root = document.createElement('div'); root.id = 'avisHistRoot'; document.body.appendChild(root); }
    var rows = arr.length ? arr.map(function (v, i) {
      var dt = new Date(v.ts);
      var lbl = (!isNaN(dt) ? dt.toLocaleString('fr-FR') : '—');
      var val = '';
      try { var dd = JSON.parse(v.d); var c = compute(dd); if (c.voccBas && c.voccHaut) val = fmt(c.voccBas) + ' – ' + fmt(c.voccHaut) + ' €'; } catch (e) {}
      return '<div class="av-lib-item"><div class="av-lib-info">' +
        '<div class="av-lib-ref">Version ' + (i === 0 ? 'la plus récente' : '−' + i) + '</div>' +
        '<div class="av-lib-sub">' + esc(lbl) + (val ? ' · ' + esc(val) : '') + '</div></div>' +
        '<div class="av-lib-act"><button class="btn btn-sm btn-primary" onclick="AvisValeur.histRestore(' + i + ')">Restaurer</button></div></div>';
    }).join('') : '<div class="av-tip" style="padding:1rem;text-align:center;">Aucune version antérieure enregistrée pour cet avis.</div>';
    root.innerHTML = '<div class="modal fade" id="avisHistModal" tabindex="-1"><div class="modal-dialog modal-dialog-scrollable"><div class="modal-content">' +
      '<div class="modal-header" style="background:var(--av-blue);color:#fff;"><h5 class="modal-title"><i class="bi bi-clock-history me-2"></i>Versions antérieures — ' + esc(ref) + '</h5>' +
      '<button type="button" class="btn-close" style="filter:invert(1)" data-bs-dismiss="modal"></button></div>' +
      '<div class="modal-body"><div class="av-tip" style="margin-bottom:.6rem;">10 dernières versions enregistrées localement (à chaque Sauvegarder). Restaurer remplace l\'avis courant.</div>' + rows + '</div>' +
      '</div></div></div>';
    var el = document.getElementById('avisHistModal');
    el.addEventListener('hidden.bs.modal', function () { el.remove(); });
    fidiStackModal(el);
    new bootstrap.Modal(el).show();
  }
  function histRestore(i) {
    var ref = (state.data && state.data.metadata && state.data.metadata.ref || '').trim();
    var arr = [];
    try { arr = JSON.parse(localStorage.getItem(histKey(ref)) || '[]'); } catch (e) { arr = []; }
    var v = arr[i]; if (!v) { toast('Version introuvable', true); return; }
    if (!confirm('Restaurer cette version ? L\'avis courant sera remplacé (la version actuelle reste dans l\'historique).')) return;
    try {
      avisPushHistory(ref); // sauve l'état courant avant de restaurer
      state.data = ensureExpertBlock(JSON.parse(v.d));
      state.data.__saved = true;
      try { localStorage.setItem(AVIS_PREFIX + ref, JSON.stringify(state.data)); } catch (e) {}
      var m = document.getElementById('avisHistModal'); if (m) { var bm = bootstrap.Modal.getInstance(m); if (bm) bm.hide(); }
      showSection(state.section || 'metadata');
      toast('Version restaurée');
    } catch (e) { toast('Restauration impossible', true); }
  }

  // ── Autosave LOCAL temps réel ───────────────────────────────────────────────
  // Chaque édition persiste l'avis dans localStorage (anti-perte sur ce poste), sans
  // attendre « Sauvegarder ». La synchro CLOUD (Notion) reste manuelle (Sauvegarder / Partager).
  var _avisAutoTimer = null;
  function avisAutoSaveNow() {
    try {
      if (state._cloudReloadPending) return false; // repli cloud en cours → ne pas écraser
      var ref = (state.data && state.data.metadata && state.data.metadata.ref || '').trim();
      if (!ref) return false; // pas de référence → rien à clé-stocker
      localStorage.setItem(AVIS_PREFIX + ref, JSON.stringify(state.data));
      try { localStorage.setItem('fidi:avis:last', ref); } catch (e) {}
      if (window.FidiGuard) FidiGuard.setClean(); // données en sécurité en local
      _avisLocalA = new Date();
      afficherEtatEnregistrement();
      return true;
    } catch (e) { return false; }
  }
  function scheduleAvisAutoSave() {
    if (state._cloudReloadPending) return; // repli cloud en cours → pas d'autosave
    if (_avisAutoTimer) clearTimeout(_avisAutoTimer);
    _avisAutoTimer = setTimeout(avisAutoSaveNow, 600);
    // L'envoi en ligne suit, après une pause dans la saisie.
    if (_avisEnLigneTimer) clearTimeout(_avisEnLigneTimer);
    _avisEnLigneTimer = setTimeout(function () { _avisEnLigneTimer = null; enregistrerEnLigne(); }, 4000);
    if (window.AvisDossiers) { _avisEnLigne = { etat: 'attente' }; afficherEtatEnregistrement(); }
  }

  // ── Enregistrement en ligne, rattaché au compte (/api/avis-store, voir avis-dossiers.js) ──
  // L'avis complet, photos comprises, est accessible de tout poste. Une version est figée à
  // chaque « Enregistrer » et à chaque diffusion (PDF, impression, partage, facture, Word).
  var _avisLocalA = null, _avisEnLigneTimer = null, _avisEnLigne = { etat: '' }, _avisEnvoi = Promise.resolve();
  function resumeAvis(d) {
    var c = {}; try { c = compute(d); } catch (e) {}
    var m = (d && d.metadata) || {}, b = (d && d.bien) || {};
    return {
      client: m.client || '', commune: b.commune || '', type: b.type || '',
      adresse: b.adresse || (d && d.loc && d.loc.adresse) || '', date: m.date || '', nature: m.nature || '',
      valeur_min: c.voccBas || null, valeur_max: c.voccHaut || null
    };
  }
  function afficherEtatEnregistrement() {
    var tag = document.getElementById('avAutoSaveTag'); if (!tag) return;
    var h = function (d) { return d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }); };
    var local = _avisLocalA ? '✓ Ce poste ' + h(_avisLocalA) : '';
    var e = _avisEnLigne, ligne = '';
    if (e.etat === 'ok') ligne = '☁ En ligne ' + h(e.quand);
    else if (e.etat === 'attente') ligne = '☁ Envoi en ligne…';
    else if (e.etat === 'erreur') ligne = '⚠ Pas en ligne';
    tag.className = 'av-etat-enreg' + (e.etat === 'erreur' ? ' av-erreur' : (e.etat === 'attente' ? ' av-attente' : ''));
    tag.innerHTML = esc(local) + (local && ligne ? '<br>' : '') + esc(ligne);
    tag.title = e.etat === 'erreur' ? e.message : 'L\'avis est enregistré automatiquement, sur ce poste puis en ligne';
  }
  // version : { motif, libelle } pour figer une version. annoncer : affiche le résultat.
  // Les envois se suivent un par un : une version figée ne peut pas être dépassée par un envoi plus ancien.
  // donnees : copie déjà figée à enregistrer (sinon l'avis courant, copié à l'instant de l'appel).
  function enregistrerEnLigne(version, annoncer, donnees) {
    if (!window.AvisDossiers || state._cloudReloadPending || !state.data) return Promise.resolve(null);
    var source = donnees || state.data;
    var ref = (source.metadata && source.metadata.ref || '').trim();
    if (!ref) return Promise.resolve(null);
    if (_avisEnLigneTimer) { clearTimeout(_avisEnLigneTimer); _avisEnLigneTimer = null; }
    // Copie figée à l'instant de la demande : c'est exactement ce qui est diffusé.
    var copie; try { copie = donnees || JSON.parse(JSON.stringify(state.data)); } catch (e) { return Promise.resolve(null); }
    var resume = resumeAvis(copie);
    if (version && !version.libelle) version.libelle = resume.client ? 'Destinataire : ' + resume.client : '';
    _avisEnLigne = { etat: 'attente' }; afficherEtatEnregistrement();
    _avisEnvoi = _avisEnvoi.then(function () { return window.AvisDossiers.enregistrer(ref, copie, resume, version); }).then(function (r) {
      // Avis transmis à un autre compte : il n'est remis en ligne sous ce nom que si l'utilisateur le demande, à l'enregistrement manuel.
      if (r && r.transfere && annoncer && window.confirm('Cet avis a été transmis à ' + (r.vers || 'un autre compte') + ' : il n\'est plus dans vos documents.\n\nVoulez-vous en établir un nouveau à votre nom, sous la même référence ?')) {
        return window.AvisDossiers.enregistrer(ref, copie, resume, version, { recreer: true });
      }
      return r;
    }).then(function (r) {
      if (r.ok) {
        _avisEnLigne = { etat: 'ok', quand: new Date() };
        if (annoncer) toast(r.version ? 'Avis enregistré en ligne — version conservée' : 'Avis enregistré en ligne');
      } else {
        _avisEnLigne = { etat: 'erreur', message: window.AvisDossiers.messageErreur(r) };
        if (annoncer || (version && version.motif !== 'manuel')) toast(_avisEnLigne.message, true);
      }
      afficherEtatEnregistrement();
      return r;
    }).catch(function () { return null; });
    return _avisEnvoi;
  }
  function envoyerEnLigneMaintenant() { if (_avisEnLigneTimer) enregistrerEnLigne(); }
  // Fige la version remise à un tiers. Ne bloque jamais l'édition du document.
  function figerVersion(motif) { try { avisAutoSaveNow(); enregistrerEnLigne({ motif: motif }); } catch (e) {} }

  // ── Synchronisation Notion (cloud) ──────────────────────────
  // Fiche Notion de l'avis (suivi CRM, facturation). discret : sans message, l'enregistrement
  // en ligne de référence étant celui d'/api/avis-store.
  function cloudSaveAvis(ref, discret) {
    try {
      var d = state.data, c = compute(d);
      var valeur = (c.voccBas && c.voccHaut) ? Math.round((c.voccBas + c.voccHaut) / 2) : null;
      var payload = {
        kind: 'avis', ref: ref,
        date: (d.metadata && d.metadata.date) || '',
        adresse: (d.bien && d.bien.adresse) || (d.loc && d.loc.adresse) || '',
        commune: (d.bien && d.bien.commune) || '',
        type_bien: (d.bien && d.bien.type) || '',
        surface: num(d.bien && d.bien.surfaceCarrez) || null,
        valeur: valeur,
        valeur_min: c.voccBas || null,
        valeur_max: c.voccHaut || null,
        client: (d.metadata && d.metadata.client) || '',
        email_client: (d.metadata && d.metadata.emailClient) || '',
        statut: 'En cours',
        data: d
      };
      fetch('/api/notion-save', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      }).then(function (r) { return r.json().catch(function () { return {}; }); })
        .then(function (j) {
          if (j && j.ok) { if (!discret) toast('☁️ Sauvegardé dans Notion'); }
          // Échec cloud : la sauvegarde locale (localStorage) fait foi, MAIS on prévient
          // (sinon l'avis n'apparaît pas dans « Mes documents » sans que l'utilisateur le sache).
          else if (j && j.error) {
            try { console.warn('[avis] cloud non synchronisé :', j.error); } catch (e) {}
            if (!discret) toast('⚠️ Avis enregistré en local mais non synchronisé au cloud (Mes documents). Réessayez.', true);
          }
        })
        .catch(function () { /* hors-ligne : localStorage suffit */ });
    } catch (e) { /* non bloquant */ }
  }

  function cloudList(cb) {
    fetch('/api/notion-list?kind=avis&limit=50')
      .then(function (r) { return r.json(); })
      .then(function (j) { cb(j && j.items ? j.items : [], j); })
      .catch(function () { cb([], { error: 'réseau' }); });
  }

  function cloudOpen(ref) {
    toast('Chargement…');
    fetch('/api/notion-get?kind=avis&ref=' + encodeURIComponent(ref))
      .then(function (r) { return r.json(); })
      .then(function (j) {
        if (j && j.data) {
          // Écrit en cache local puis ouvre l'éditeur via open(ref) (construit+affiche la modale)
          try { localStorage.setItem(AVIS_PREFIX + ref, JSON.stringify(j.data)); } catch (e) {}
          var m = document.getElementById('avisCloudModal');
          if (m && bootstrap) { var bm = bootstrap.Modal.getInstance(m); if (bm) bm.hide(); }
          // Laisse la modale cloud se fermer avant d'ouvrir l'éditeur (évite conflit de backdrop)
          setTimeout(function () { open(ref); toast('☁️ Avis chargé depuis Notion'); }, 250);
        } else { toast('Introuvable dans Notion', true); }
      })
      .catch(function () { toast('Erreur chargement cloud', true); });
  }

  function doFacturer() {
    if (typeof window.proposerFacture === 'function') {
      // Pré-remplir client/email depuis l'avis courant
      var d = state.data || {};
      var meta = d.metadata || {}, bien = d.bien || {};
      window.__factureAvisCtx = {
        client: meta.client || '',
        email:  meta.emailClient || '',
        telephone: meta.telephoneClient || '',
        adresse: bien.adresse || '',
        commune: bien.commune || '',
        ref:    (meta.ref || '').trim(),
        // HTML du document, pour générer automatiquement le PDF de l'avis livré.
        htmlString: buildAvisDocHTML(d, compute(d)),
        doc: avisDoc()
      };
      figerVersion('facture');
      window.proposerFacture('avis');
    } else {
      alert('Module facturation non disponible (rechargez la page).');
    }
  }

  // Base du nom de fichier avis : inclut le destinataire (client) pour différencier les PDF.
  function avisFileBase() {
    var d = state.data || {};
    var client = ((d.metadata && d.metadata.client) || '').trim();
    var ref = (d.metadata && d.metadata.ref) || 'nouveau';
    return ['Avis_de_valeur', client, ref].filter(Boolean).join('_')
      .replace(/[^a-zA-Z0-9]+/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, '').slice(0, 90);
  }

  // Identité du document pour la facturation : un même numéro d'avis peut resservir tant
  // qu'il n'est pas sauvegardé, d'où l'adresse et le client dans la clé.
  function avisDoc(donnees) {
    var d = donnees || state.data || {}, m = d.metadata || {}, b = d.bien || {};
    var ref = (m.ref || '').trim() || 'rapport';
    var texte = [ref, b.adresse, b.commune, m.client].map(function (x) { return String(x || '').trim().toLowerCase(); }).join('|');
    return { kind: 'avis', ref: ref, cle: 'A-' + hashStr(texte).toUpperCase() };
  }

  function doPartager() {
    var ref = (state.data && state.data.metadata && state.data.metadata.ref || '').trim();
    if (!ref) { toast('Sauvegardez d\'abord l\'avis pour le partager', true); return; }
    // Le partage génère le PDF : acte facturé, débité par le serveur si le rendu réussit.
    if (window.Compte && !window.Compte.confirmerCredit('Partager génère le PDF de l\'avis : 1 crédit, sauf si ce document a déjà été édité. Continuer ?')) return;
    var d = state.data;
    var titre = (d.bien && d.bien.adresse) ? d.bien.adresse : ref;
    var filename = avisFileBase() + '.pdf';
    try { cloudSaveAvis(ref, true); } catch (e) {} // fiche Notion en arrière-plan
    // Génère un PDF autonome de l'avis (lisible sans accès à l'app)
    if (typeof window.fidiSharePdf === 'function') {
      figerVersion('partage');
      var html = '<div class="avis-doc">' + buildAvisDocHTML(d, compute(d)) + '</div>';
      window.fidiSharePdf({ htmlString: html, filename: filename, titre: titre, kind: 'Avis de valeur', doc: avisDoc() });
    } else {
      toast('Module de partage non disponible (rechargez la page).', true);
    }
  }

  function doCloud() {
    // « Mes avis de valeur » ouvre la fenêtre des avis et versions ; l'ancienne liste Notion
    // ne sert plus que si ce module n'a pas pu être chargé.
    if (window.AvisDossiers) { window.AvisDossiers.ouvrir(); return; }
    if (typeof bootstrap === 'undefined') { alert('Bootstrap non chargé.'); return; }
    var root = document.getElementById('avisCloudRoot');
    if (!root) { root = document.createElement('div'); root.id = 'avisCloudRoot'; document.body.appendChild(root); }
    root.innerHTML = '<div class="modal fade" id="avisCloudModal" tabindex="-1" aria-hidden="true"><div class="modal-dialog modal-dialog-scrollable"><div class="modal-content">' +
      '<div class="modal-header" style="background:var(--av-blue);color:#fff;"><h5 class="modal-title">☁️ Mes dossiers (Notion)</h5>' +
      '<button type="button" class="btn-close" style="filter:invert(1)" data-bs-dismiss="modal"></button></div>' +
      '<div class="modal-body" id="avisCloudBody"><div class="text-center text-muted py-3"><span class="spinner-border spinner-border-sm me-2"></span>Chargement depuis Notion…</div></div>' +
      '</div></div></div>';
    var el = document.getElementById('avisCloudModal');
    el.addEventListener('hidden.bs.modal', function () { el.remove(); });
    new bootstrap.Modal(el).show();
    cloudList(function (items, meta) {
      var body = document.getElementById('avisCloudBody');
      if (!body) return;
      if (meta && meta.configured === false) {
        body.innerHTML = '<div class="alert alert-warning small mb-0">Notion non configuré sur ce site.</div>'; return;
      }
      if (!items.length) { body.innerHTML = '<div class="av-tip" style="padding:1rem;text-align:center;">Aucun dossier dans Notion pour le moment.</div>'; return; }
      // Tri chronologique (date décroissante, réf. décroissante en cas d'égalité) puis numérotation.
      var sorted = items.slice().sort(function (a, b) {
        var da = a.date || '', db = b.date || '';
        if (da !== db) return da < db ? 1 : -1;
        return String(b.ref || '').localeCompare(String(a.ref || ''), 'fr', { numeric: true });
      });
      function dmy(s) { var d = s ? new Date(s) : null; return (d && !isNaN(d)) ? d.toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' }) : (s || '—'); }
      body.innerHTML = sorted.map(function (m, i) {
        var n = sorted.length - i; // le plus récent porte le plus grand numéro
        var nom = (m.client || '').trim();
        var meta = [nom, (m.type_bien || ''), (m.commune || '')].filter(Boolean).join(' · ');
        var val = m.valeur ? (Number(m.valeur).toLocaleString('fr-FR') + ' €') : '—';
        var r = String(m.ref).replace(/'/g, "\\'");
        var verrou = !!m.verrou;
        var dot = '<span title="' + (verrou ? ('Dossier ' + esc(m.verrou_raison || 'envoyé') + ' — non supprimable') : 'Supprimable') + '" style="color:' + (verrou ? '#c0392b' : '#198754') + ';font-size:1.1rem;line-height:1;margin-right:.4rem;">●</span>';
        var delB = verrou
          ? '<button class="btn btn-sm btn-outline-secondary" disabled title="Dossier ' + esc(m.verrou_raison || 'envoyé') + ' — suppression interdite"><i class="bi bi-lock-fill"></i></button>'
          : '<button class="btn btn-sm btn-outline-danger" title="Supprimer (corbeille Notion)" onclick="AvisValeur.cloudDelete(\'' + r + '\', this)"><i class="bi bi-trash"></i></button>';
        return '<div class="av-lib-item" data-avis-ref="' + esc(m.ref) + '">' +
          '<div class="av-lib-info"><div class="av-lib-ref">' + dot +
            '<span class="text-muted me-1" style="font-variant-numeric:tabular-nums;">#' + n + '</span>' + esc(refAff(m.ref)) +
            '<span class="badge bg-light text-dark ms-2" style="font-weight:600;"><i class="bi bi-calendar3 me-1"></i>' + dmy(m.date) + '</span></div>' +
          '<div class="av-lib-sub">' + esc(meta) + '</div><div class="av-lib-val">' + val + '</div></div>' +
          '<div class="av-lib-act">' + delB + '<button class="btn btn-sm btn-primary ms-1" onclick="AvisValeur.cloudOpen(\'' + r + '\')">Ouvrir</button></div></div>';
      }).join('');
    });
  }
  // Suppression d'un avis cloud (corbeille Notion). Bloquée serveur si envoyé/payé (409).
  function cloudDelete(ref, btn) {
    if (!confirm('Supprimer l\'avis « ' + ref + ' » ?\n\n(Page mise à la corbeille Notion — récupérable 30 jours.)')) return;
    var orig = btn ? btn.innerHTML : '';
    if (btn) { btn.disabled = true; btn.innerHTML = '…'; }
    fetch('/api/notion-delete', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind: 'avis', ref: ref }) })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { ok: r.ok, j: j }; }); })
      .then(function (res) {
        if (res.ok && res.j && res.j.ok) {
          var row = btn && btn.closest('[data-avis-ref]');
          if (row) {
            row.style.transition = 'opacity .25s'; row.style.opacity = '0';
            setTimeout(function () { row.remove(); var body = document.getElementById('avisCloudBody'); if (body && !body.querySelector('[data-avis-ref]')) body.innerHTML = '<div class="av-tip" style="padding:1rem;text-align:center;">Aucun dossier dans Notion.</div>'; }, 250);
          }
          toast('Avis supprimé');
        } else {
          alert((res.j && res.j.error) || 'Suppression impossible.');
          if (btn) { btn.disabled = false; btn.innerHTML = orig; }
        }
      })
      .catch(function () { alert('Suppression impossible : réseau.'); if (btn) { btn.disabled = false; btn.innerHTML = orig; } });
  }
  function doLoad() {
    var sel = document.getElementById('avSavedSelect'); var ref = sel && sel.value;
    if (!ref) { toast('Sélectionnez un avis', true); return; }
    try { var raw = localStorage.getItem(AVIS_PREFIX + ref); if (raw) { state.data = ensureExpertBlock(JSON.parse(raw)); showSection('metadata'); toast('Avis chargé'); } }
    catch (e) { toast('Erreur de chargement', true); }
  }
  function doDelete() {
    var sel = document.getElementById('avSavedSelect'); var ref = sel && sel.value;
    if (!ref) { toast('Sélectionnez un avis', true); return; }
    localStorage.removeItem(AVIS_PREFIX + ref); refreshSavedSelect(); toast('Avis supprimé');
  }

  function exportWord() {
    var html = buildWordDoc(state.data, compute(state.data));
    var blob = new Blob(['﻿', html], { type: 'application/msword;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = avisFileBase() + '.doc';
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    figerVersion('word');
    toast('Document Word exporté');
  }
  // Sélecteur d'échelle avant impression ; le débit du crédit n'a lieu qu'à la
  // confirmation (annuler = aucun crédit consommé). Échelle partagée via la
  // variable CSS --print-scale (mémorisée dans localStorage).
  function exportPdf() {
    var saved = 100; try { saved = parseInt(localStorage.getItem('fidiPrintScale')) || 100; } catch (e) {}
    setAvisScale(saved);
    var old = document.getElementById('avPrintDialog'); if (old) old.remove();
    var d = document.createElement('div');
    d.id = 'avPrintDialog';
    d.style.cssText = 'position:fixed;inset:0;z-index:20050;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;';
    d.innerHTML =
      '<div style="background:#fff;border-radius:12px;max-width:420px;width:92%;padding:22px 24px;box-shadow:0 12px 40px rgba(0,0,0,.3);">'
      + '<h5 style="margin:0 0 6px;font-weight:700;color:#1a2233;"><i class="bi bi-file-earmark-pdf me-1"></i>Éditer le PDF</h5>'
      + '<p style="font-size:.85rem;color:#556;margin:0 0 14px;">Réglez l\'échelle pour faire tenir l\'avis sans couper les blocs. '
        + 'Dans la fenêtre d\'impression, choisissez <b>« Enregistrer au format PDF »</b>.</p>'
      + '<div style="display:flex;align-items:center;gap:12px;margin-bottom:8px;">'
        + '<span style="font-size:.8rem;color:#556;">Échelle</span>'
        + '<input id="avScaleRange" type="range" min="50" max="100" step="5" value="' + saved + '" style="flex:1;">'
        + '<span id="avScaleVal" style="font-weight:600;min-width:48px;text-align:right;">' + saved + ' %</span>'
      + '</div>'
      + '<div style="display:flex;justify-content:flex-end;gap:8px;margin-top:16px;">'
        + '<button class="btn btn-sm btn-outline-secondary" id="avPrintCancel">Annuler</button>'
        + '<button class="btn btn-sm btn-danger" id="avPrintGo"><i class="bi bi-printer me-1"></i>Imprimer / PDF</button>'
      + '</div></div>';
    document.body.appendChild(d);
    d.querySelector('#avScaleRange').addEventListener('input', function () { setAvisScale(this.value); });
    d.querySelector('#avPrintCancel').addEventListener('click', function () { d.remove(); });
    d.addEventListener('click', function (e) { if (e.target === d) d.remove(); });
    d.querySelector('#avPrintGo').addEventListener('click', function () { d.remove(); doExportPdf(); });
  }
  function setAvisScale(v) {
    var pct = Math.max(50, Math.min(100, parseInt(v) || 100));
    document.documentElement.style.setProperty('--print-scale', (pct / 100).toFixed(2));
    var lbl = document.getElementById('avScaleVal'); if (lbl) lbl.textContent = pct + ' %';
    try { localStorage.setItem('fidiPrintScale', pct); } catch (e) {}
  }
  async function doExportPdf() {
    // Édition d'un avis de valeur = acte facturé : débit d'un crédit (sauf admin/
    // illimité, péage inactif, ou ré-édition du même document). Bloque si épuisé.
    var doc = avisDoc();
    if (window.Compte && !(await window.Compte.consume(doc.kind, doc.ref, doc.cle))) return;
    figerVersion('impression');
    imprimerDocument(state.data, avisFileBase());
  }
  // Imprime un avis tel qu'il est dans `data` : l'avis courant, ou une version conservée.
  function imprimerDocument(data, filename) {
    if (!document.getElementById('avisPrintRoot')) {
      var racine = document.createElement('div'); racine.id = 'avisPrintRoot'; document.body.appendChild(racine);
    }
    var pr = document.getElementById('avisPrintRoot');
    pr.innerHTML = '<div class="avis-doc">' + buildAvisDocHTML(data, compute(data)) + '</div>';
    var origTitle = document.title;
    document.title = filename;
    document.body.classList.add('avis-print');
    var done = function () {
      document.body.classList.remove('avis-print');
      pr.innerHTML = '';
      document.title = origTitle;
      window.removeEventListener('afterprint', done);
    };
    window.addEventListener('afterprint', done);
    setTimeout(function () { window.print(); }, 60);
  }

  // ── PDF haute qualité via /api/pdf-render (Chromium serverless) ─────────
  // Le serveur débite le crédit après un rendu réussi.
  async function doExportPdfServer() {
    var filename = avisFileBase() + '.pdf';
    // Copie des données rendues : la version figée est celle du PDF, même si l'avis change pendant le rendu.
    var copiePdf = JSON.parse(JSON.stringify(state.data));
    try { avisAutoSaveNow(); } catch (e) {}
    var body = '<div class="avis-doc">' + buildAvisDocHTML(copiePdf, compute(copiePdf)) + '</div>';
    var css = Array.from(document.styleSheets).map(function (s) {
      try { return Array.from(s.cssRules).map(function (r) { return r.cssText; }).join('\n'); }
      catch (e) { return ''; }
    }).join('\n');
    // <base href> critique : sans lui, Chromium résout les URL relatives depuis about:blank
    // (échec silencieux des <img src="/api/img-proxy?..."> = carte IGN + assets internes).
    var origin = (location && location.origin) || 'https://fidi-etude-marche-app.netlify.app';
    var html = '<!doctype html><html><head><meta charset="utf-8"><base href="' + origin + '/"><title>' + filename + '</title><style>' + css + '\nbody{background:#fff;}</style></head><body>' + body + '</body></html>';
    toast('Génération PDF serveur…');
    try {
      var r = await fetch('/api/pdf-render', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ html: html, filename: filename, doc: avisDoc() }),
      });
      if (window.Compte && window.Compte.renduPdf(r) === 'bloque') return;
      if (!r.ok) {
        var t = await r.text();
        alert('Rendu PDF serveur échoué (HTTP ' + r.status + ')\n\n' + t.slice(0, 400) + '\n\nFallback : impression navigateur.');
        doExportPdf();
        return;
      }
      var blob = await r.blob();
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a'); a.href = url; a.download = filename;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
      enregistrerEnLigne({ motif: 'pdf' }, false, copiePdf);
      toast('PDF téléchargé');
    } catch (e) {
      alert('Erreur réseau : ' + e.message + '\n\nFallback : impression navigateur.');
      doExportPdf();
    }
  }

  // ── Toast léger ─────────────────────────────────────────────
  var toastTimer = null;
  function toast(msg, isErr) {
    var el = document.getElementById('avToast');
    if (!el) {
      el = document.createElement('div'); el.id = 'avToast';
      el.style.cssText = 'position:fixed;bottom:20px;left:50%;transform:translateX(-50%);z-index:20000;pointer-events:none;max-width:92vw;padding:.6rem 1.2rem;border-radius:8px;color:#fff;font-size:.85rem;font-weight:600;box-shadow:0 4px 16px rgba(0,0,0,.25);transition:opacity .2s;';
      document.body.appendChild(el);
    }
    el.style.background = isErr ? '#b71c1c' : '#198754';
    el.textContent = (isErr ? '⚠ ' : '✓ ') + msg;
    el.style.opacity = '1';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.style.opacity = '0'; }, 2200);
  }

  // ── Génération du document (aperçu / PDF / Word) ────────────
  function row(label, value) {
    if (value === '' || value === null || value === undefined) return '';
    return '<tr><td class="lbl">' + esc(label) + '</td><td>' + value + '</td></tr>';
  }
  // ─── Import de l'inbox extension (comparables scrapés par le navigateur) ──
  var EXT_TOKEN_KEY = 'fidi:acm:extToken';
  function getExtToken() { try { return localStorage.getItem(EXT_TOKEN_KEY) || ''; } catch (_) { return ''; } }
  function setExtToken(v) { try { localStorage.setItem(EXT_TOKEN_KEY, v); } catch (_) {} }

  function openExtensionImport() {
    var wrap = document.getElementById('avExtImport');
    if (!wrap) return;
    if (wrap.style.display === 'block') { wrap.style.display = 'none'; return; }
    wrap.style.display = 'block';
    var tok = getExtToken();
    wrap.innerHTML =
      '<div class="d-flex align-items-center gap-2 mb-2">' +
        '<strong style="font-size:.85rem;">Extension FIDI ACM</strong>' +
        '<input type="text" id="avExtTok" class="form-control form-control-sm" style="max-width:220px;" placeholder="votre token (ex : agence-2026)" value="' + esc(tok) + '">' +
        '<button class="btn btn-sm btn-outline-secondary" data-action="ext-set-token">Enregistrer token</button>' +
        '<button class="btn btn-sm btn-primary" data-action="ext-refresh"><i class="bi bi-arrow-clockwise me-1"></i>Actualiser</button>' +
      '</div>' +
      '<div id="avExtList" class="small text-muted">' +
        (tok ? 'Cliquez « Actualiser » pour charger votre boîte de réception.' : 'Configurez d\'abord un token (extension + ici, valeur identique).') +
      '</div>';
    if (tok) loadExtensionInbox();
  }

  function setExtensionToken() {
    var inp = document.getElementById('avExtTok');
    var v = inp ? inp.value.trim().replace(/[^a-zA-Z0-9_-]/g, '') : '';
    if (!v) { toast('Token vide', true); return; }
    setExtToken(v);
    if (inp) inp.value = v;
    toast('Token enregistré');
    loadExtensionInbox();
  }

  async function loadExtensionInbox() {
    var list = document.getElementById('avExtList');
    if (!list) return;
    var tok = getExtToken();
    if (!tok) { list.innerHTML = '<span class="text-danger">Token requis.</span>'; return; }
    list.innerHTML = '<span class="spinner-border spinner-border-sm me-2"></span>Chargement…';
    try {
      var r = await fetch('/api/comparables-inbox', { method: 'GET', headers: { 'X-FIDI-Token': tok } });
      var j = await r.json();
      if (!r.ok) throw new Error(j.error || 'Erreur');
      window.__fidiExtInbox = j.items || [];
      if (!window.__fidiExtInbox.length) {
        list.innerHTML = '<div class="text-muted small">Boîte vide. Envoyez des annonces depuis l\'extension (bouton bleu flottant sur SeLoger / LeBonCoin / DomImmo).</div>';
        return;
      }
      list.innerHTML = renderExtInboxList(window.__fidiExtInbox);
    } catch (e) {
      list.innerHTML = '<span class="text-danger">Erreur : ' + esc(e.message) + '</span>';
    }
  }

  function renderExtInboxList(items) {
    var rows = items.map(function (it, i) {
      var d = new Date(it.ts || Date.now());
      var when = d.toLocaleDateString('fr-FR') + ' ' + d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
      var src = it.source || '';
      var pxm2 = (it.prix && it.surface) ? Math.round(it.prix / it.surface) : null;
      return '<div class="d-flex align-items-center gap-2 py-1" style="border-bottom:1px solid #dee2e6;font-size:.8rem;">' +
        '<input type="checkbox" data-ext-idx="' + i + '" checked>' +
        '<span class="badge bg-secondary" style="font-size:.6rem;">' + esc(src) + '</span>' +
        '<span style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="' + esc(it.titre || '') + '">' +
          esc((it.titre || '(sans titre)').slice(0, 60)) +
        '</span>' +
        (it.type ? '<span class="text-muted">' + esc(it.type) + '</span>' : '') +
        (it.surface ? '<span class="fw-semibold">' + it.surface + ' m²</span>' : '') +
        (it.pieces ? '<span>' + it.pieces + ' pcs</span>' : '') +
        (it.prix ? '<span class="fw-bold text-primary">' + fmt(it.prix) + ' €</span>' : '') +
        (pxm2 ? '<span class="text-muted small">' + fmt(pxm2) + ' €/m²</span>' : '') +
        (it.url ? '<a href="' + esc(it.url) + '" target="_blank" rel="noopener" class="text-muted" title="Ouvrir l\'annonce"><i class="bi bi-box-arrow-up-right"></i></a>' : '') +
        '<span class="text-muted" style="font-size:.7rem;">' + when + '</span>' +
      '</div>';
    }).join('');
    return rows +
      '<div class="d-flex gap-2 mt-2">' +
        '<button class="btn btn-sm btn-success" data-action="ext-import-selected"><i class="bi bi-check-circle me-1"></i>Importer la sélection</button>' +
        '<button class="btn btn-sm btn-outline-danger ms-auto" data-action="ext-clear-inbox"><i class="bi bi-trash me-1"></i>Vider la boîte</button>' +
      '</div>';
  }

  function importSelectedFromExt() {
    var items = window.__fidiExtInbox || [];
    var boxes = document.querySelectorAll('#avExtList [data-ext-idx]');
    var picked = [];
    boxes.forEach(function (b) { if (b.checked) picked.push(items[+b.dataset.extIdx]); });
    if (!picked.length) { toast('Aucun élément coché', true); return; }
    var srcMap = { seloger: 'SeLoger', leboncoin: 'Leboncoin', domimmo: 'DomImmo', 'bien\'ici': 'Bien’ici' };
    picked.forEach(function (it) {
      var src = srcMap[(it.source || '').toLowerCase()] || 'Autre';
      // En location : le champ 'prix' du comparable = loyer HC mensuel
      // (le formulaire affiche 'Loyer HC (€/mois)' comme libellé)
      var montant = it.prix;
      if ((it.nature === 'location' || (!montant && it.loyer)) && it.loyer) montant = it.loyer;
      state.data.comparables.push(comparableTemplate({
        nature: 'annonce', source: src, type: it.type || '',
        secteur: it.commune || '',
        surface: it.surface || '', prix: montant || '',
        date: '', etat: '', etage: '', exposition: '', annexes: '',
        lien: it.url || '', note: (it.ref ? 'Réf ' + it.ref + ' — ' : '') + (it.titre || '') + (it.nature === 'location' ? ' [loyer HC]' : ''),
      }));
    });
    toast(picked.length + ' comparable' + (picked.length > 1 ? 's' : '') + ' importé' + (picked.length > 1 ? 's' : ''));
    showSection('comparables');
  }

  async function clearExtensionInbox() {
    var tok = getExtToken();
    if (!tok) { toast('Token requis', true); return; }
    if (!confirm('Vider votre boîte de réception ACM ?')) return;
    try {
      var r = await fetch('/api/comparables-inbox', { method: 'DELETE', headers: { 'X-FIDI-Token': tok } });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      window.__fidiExtInbox = [];
      toast('Boîte vidée');
      loadExtensionInbox();
    } catch (e) { toast('Erreur : ' + e.message, true); }
  }

  // ─── Marché locatif : auto-remplissage depuis Carte des loyers DHUP/MEF ──
  // La Carte des loyers (DHUP/MEF) fournit un loyer médian €/m²/mois par commune.
  // On l'appelle via /api/loyers avec le citycode récupéré depuis window.__fidiData
  // ou depuis la commune saisie (fallback géocodage).
  window.factRemplirLoyersDHUP = async function () {
    try {
      var b = state.data.bien;
      // 1. citycode direct depuis l'étude en cours ?
      var citycode = (window.__fidiData && window.__fidiData.localisation && window.__fidiData.localisation.citycode) || '';
      // 2. sinon, géocode la commune saisie
      if (!citycode && (b.commune || b.cp)) {
        var q = encodeURIComponent(((b.commune || '') + ' ' + (b.cp || '')).trim());
        var g = await fetch('https://api-adresse.data.gouv.fr/search/?q=' + q + '&limit=1').then(function (r) { return r.json(); });
        citycode = (((g || {}).features || [])[0] || {}).properties && g.features[0].properties.citycode || '';
      }
      if (!citycode) { toast('Impossible : commune inconnue (renseignez commune + code postal)', true); return; }
      toast('Appel DHUP…');
      var r = await fetch('/api/loyers', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code_insee: citycode }) });
      var j = await r.json();
      if (!j || j.disponible === false) { toast('Carte des loyers indisponible pour cette commune', true); return; }
      // Le bien peut être maison ou appartement → choix selon b.type
      var typeBien = (b.type || '').toLowerCase();
      var isMaison = /maison|villa/.test(typeBien);
      var loyerM2 = isMaison ? j.loyer_m2_maison : j.loyer_m2_appartement;
      var loyerAlt = isMaison ? j.loyer_m2_appartement : j.loyer_m2_maison;
      if (!loyerM2 && loyerAlt) loyerM2 = loyerAlt;
      if (!loyerM2) { toast('Aucun loyer médian retourné', true); return; }
      // Fourchette : ±15 % autour de la médiane (usage marché)
      var bas = Math.round(loyerM2 * 0.85 * 100) / 100;
      var med = Math.round(loyerM2 * 100) / 100;
      var haut = Math.round(loyerM2 * 1.15 * 100) / 100;
      // Ajout comme source + remplissage moyennes
      var d = state.data;
      // Nettoie sources précédentes DHUP pour éviter les doublons
      d.marche.sources = (d.marche.sources || []).filter(function (s) { return s.nom && s.nom.indexOf('DHUP') < 0; });
      d.marche.sources.push({
        nom: 'Carte des loyers DHUP/MEF ' + (j.annee || '') + (isMaison ? ' — maison' : ' — appartement'),
        bas: bas, moyen: med, haut: haut,
      });
      d.marche.moyenneBas = String(bas);
      d.marche.moyenneMoyen = String(med);
      d.marche.moyenneHaut = String(haut);
      d.marche.commentaire = 'Loyer médian de marché issu de la Carte des loyers DHUP/MEF ' + (j.annee || '') + ' pour la commune de ' + (j.libelle || b.commune || '') + '. Fourchette ± 15 %.';
      toast('Loyers DHUP importés : ' + med + ' €/m²/mois');
      showSection('marche');
    } catch (e) {
      toast('Erreur DHUP : ' + e.message, true);
    }
  };

  // ─── Pré-remplissage bâti depuis ADEME (DPE V2) + RNB (contour + adresse) ─
  // BDNB officielle CSTB nécessite un abonnement. On combine à la place les
  // sources publiques ouvertes : ADEME DPE V2 (perf énergétique + année de
  // construction + surface) + RNB (identifiant national bâtiment + adresses).
  // Importe des loyers de référence par typologie depuis la Carte des loyers DHUP.
  // Applique le loyer médian €/m²/mois de la commune à des surfaces types (studio→T4).
  window.avisImportLoyersEtude = async function () {
    var b = state.data.bien || {};
    var citycode = (window.__fidiData && window.__fidiData.localisation && window.__fidiData.localisation.citycode) || '';
    if (!citycode && (b.commune || b.cp)) {
      var q = encodeURIComponent(((b.commune || '') + ' ' + (b.cp || '')).trim());
      try {
        var g = await fetch('https://api-adresse.data.gouv.fr/search/?q=' + q + '&limit=1').then(function (r) { return r.json(); });
        citycode = (((g || {}).features || [])[0] || {}).properties && g.features[0].properties.citycode || '';
      } catch (e) {}
    }
    if (!citycode) { toast('Commune inconnue (renseignez commune + CP dans « Le bien »)', true); return; }
    toast('Carte des loyers DHUP…');
    try {
      var r = await fetch('/api/loyers', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code_insee: citycode }) });
      var j = await r.json();
      if (!j || j.disponible === false) { toast('Carte des loyers indisponible pour cette commune', true); return; }
      var lApp = j.loyer_m2_appartement, lMai = j.loyer_m2_maison;
      var secteur = (b.commune || '') + (j.annee ? ' · DHUP ' + j.annee : '');
      // Typologies standard avec surfaces représentatives
      var typos = [
        { type: 'Studio / T1', surf: 28, m2: lApp },
        { type: 'T2', surf: 45, m2: lApp },
        { type: 'T3', surf: 65, m2: lApp },
        { type: 'T4', surf: 85, m2: lApp },
        { type: 'Maison', surf: 100, m2: lMai },
      ].filter(function (t) { return t.m2; });
      if (!typos.length) { toast('Aucun loyer médian retourné', true); return; }
      state.data.loyers = typos.map(function (t) {
        return { type: t.type, surface: String(t.surf), loyer: String(Math.round(t.surf * t.m2)), secteur: secteur };
      });
      showSection('loyers');
      toast(typos.length + ' loyers de référence importés (DHUP)');
    } catch (e) { toast('Erreur DHUP : ' + e.message, true); }
  };

  // Synchronise les infos société depuis le registre national des entreprises (Sirene)
  // via /api/entreprise. Recherche par SIRET (ou nom société si pas de SIRET).
  window.avisSyncSociete = async function () {
    var s = state.data.signataire || {};
    var q = String(s.siret || '').replace(/\s/g, '') || String(s.societe || '').trim();
    if (!q) { toast('Renseignez un SIRET (ou un nom de société) d\'abord', true); return; }
    toast('Recherche registre entreprises…');
    try {
      var r = await fetch('/api/entreprise', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ q: q })
      });
      var j = await r.json();
      if (!r.ok || !j.results || !j.results.length) { toast('Société introuvable au registre', true); return; }
      var e = j.results[0];
      // Remplit les champs société (n'écrase que si le registre a la donnée)
      if (e.nom) state.data.signataire.societe = e.nom;
      if (e.siret_siege) state.data.signataire.siret = e.siret_siege;
      if (e.siege_adresse && e.siege_adresse !== '—') state.data.signataire.adresseSociete = e.siege_adresse;
      if (e.siege_code_postal) state.data.signataire.codePostal = e.siege_code_postal;
      if (e.siege_commune) state.data.signataire.ville = e.siege_commune;
      if (e.siren) state.data.signataire.rcs = 'RCS ' + (e.siege_commune || '') + ' ' + e.siren;
      showSection('signature');
      toast('Société synchronisée : ' + (e.nom || q));
    } catch (err) { toast('Erreur registre : ' + err.message, true); }
  };

  window.avisEnrichirRisques = async function () {
    try {
      var L = state.data.loc || {};
      var lat = num(L.lat), lon = num(L.lon);
      if (!lat || !lon) { toast('Coordonnées manquantes (lat/lon dans Localisation)', true); return; }
      var cp = (state.data.bien && state.data.bien.cp) || '';
      var insee = ((window.__fidiData || {}).localisation || {}).citycode || '';
      toast('Interrogation Géorisques + IDG régionales…');
      // Sélection IDG selon zone
      var idgUrl = '';
      if (lat >= 14 && lat <= 15 && lon <= -60.5 && lon >= -61.5) idgUrl = '/api/geomartinique?lat=' + lat + '&lon=' + lon;
      else if (lat >= 15 && lat <= 17 && lon <= -60 && lon >= -62.5) idgUrl = '/api/karugeo?lat=' + lat + '&lon=' + lon;
      else if (lat >= 2 && lat <= 6 && lon <= -51 && lon >= -55) idgUrl = '/api/geoguyane?lat=' + lat + '&lon=' + lon;
      // Fetch en parallèle : Géorisques par point, ONF, IDG régionale
      var urls = [
        '/api/georisques-adresse?lat=' + lat + '&lon=' + lon + (insee ? '&insee=' + insee : ''),
        '/api/onf?lat=' + lat + '&lon=' + lon + '&radius=1',
      ];
      if (idgUrl) urls.push(idgUrl);
      var results = await Promise.all(urls.map(function (u) {
        return fetch(u).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; });
      }));
      var gr = results[0], onf = results[1], idg = results[2] || null;
      // Extraction & fusion
      var vigilances = [];
      var risqueSummary = [];
      if (gr && gr.details) {
        var d = gr.details;
        if (d.ppr && d.ppr.count > 0) {
          var pprList = (d.ppr.items || []).map(function (p) { return p.libelle_type_ppr || p.libelle_type_risque || p.libelle || ''; }).filter(Boolean).slice(0, 3);
          if (pprList.length) { risqueSummary.push('PPR : ' + pprList.join(', ')); vigilances.push('PPR applicable : ' + pprList.join(' · ')); }
        }
        if (d.radon && d.radon.items && d.radon.items[0]) {
          var rad = d.radon.items[0];
          var radCat = rad.classe_potentiel || rad.categorie || rad.classe || '';
          if (radCat) { state.data.loc.radon = 'Catégorie ' + radCat; risqueSummary.push('Radon ' + radCat); if (String(radCat) === '3') vigilances.push('Radon catégorie 3 (élevé) — ventilation à contrôler'); }
        }
        if (d.argiles && d.argiles.items && d.argiles.items[0]) {
          var arg = d.argiles.items[0];
          var argN = arg.exposition || arg.niveau || arg.classe_argile || '';
          if (argN) { risqueSummary.push('Retrait-gonflement argiles : ' + argN); if (/for|éle/i.test(argN)) vigilances.push('Retrait-gonflement argiles ' + argN + ' — fondations à surveiller'); }
        }
        if (d.catnat && d.catnat.count > 5) { risqueSummary.push(d.catnat.count + ' arrêtés CatNat sur la commune'); vigilances.push('Historique CatNat : ' + d.catnat.count + ' arrêtés'); }
        if (d.cavites && d.cavites.count > 0) { risqueSummary.push(d.cavites.count + ' cavité(s) souterraine(s) < 1 km'); vigilances.push('Cavités souterraines dans le rayon (' + d.cavites.count + ')'); }
        if (d.installations_classees && d.installations_classees.count > 0) { risqueSummary.push(d.installations_classees.count + ' ICPE proches'); if (d.installations_classees.count >= 3) vigilances.push('Concentration ICPE (' + d.installations_classees.count + ') dans le rayon'); }
        if (d.sites_pollues && d.sites_pollues.count > 0) { vigilances.push(d.sites_pollues.count + ' site(s) SSP à proximité'); risqueSummary.push('Sites pollués : ' + d.sites_pollues.count); }
      }
      if (onf && onf.count > 0) { risqueSummary.push('Forêt publique ONF détectée'); vigilances.push('Point en/limite forêt publique ONF — impact constructibilité'); }
      if (idg && idg.total_count > 0) {
        Object.keys(idg.groups || {}).forEach(function (k) { risqueSummary.push('IDG · ' + k + ' (' + idg.groups[k].count + ')'); });
      } else if (idg && idg.count > 0) {
        risqueSummary.push('IDG régionale : ' + idg.count + ' couche(s)');
      }
      // Injection state
      state.data.loc.risquesDetail = risqueSummary.join(' | ') || state.data.loc.risquesDetail;
      // Ajoute aux vigilances section 9 sans doublon
      state.data.vigilances = (state.data.vigilances || []).filter(function (v) { return v && v.trim(); });
      vigilances.forEach(function (v) {
        if (state.data.vigilances.indexOf(v) < 0) state.data.vigilances.push(v);
      });
      // Recharge section
      showSection(state.section);
      toast(risqueSummary.length + ' info(s) risque(s) intégrée(s)' + (vigilances.length ? ' + ' + vigilances.length + ' vigilance(s)' : ''));
    } catch (e) { toast('Erreur enrichissement : ' + e.message, true); }
  };

  window.avisPrefillBati = async function () {
    try {
      var b = state.data.bien;
      // 1. Trouve lat/lon : étude en cours ou géocode adresse
      var lat = 0, lon = 0, citycode = '', postcode = '';
      var fd = window.__fidiData || {};
      if (fd.localisation && fd.localisation.lat) {
        lat = num(fd.localisation.lat); lon = num(fd.localisation.lon);
        citycode = fd.localisation.citycode || ''; postcode = fd.localisation.postcode || '';
      }
      if ((!lat || !lon) && (b.adresse || b.commune)) {
        var q = encodeURIComponent(((b.adresse || '') + ' ' + (b.cp || '') + ' ' + (b.commune || '')).trim());
        var g = await fetch('https://api-adresse.data.gouv.fr/search/?q=' + q + '&limit=1').then(function (r) { return r.json(); });
        var f = ((g || {}).features || [])[0];
        if (f) {
          lon = f.geometry.coordinates[0]; lat = f.geometry.coordinates[1];
          citycode = f.properties.citycode; postcode = f.properties.postcode;
        }
      }
      if (!lat || !lon || !citycode) { toast('Impossible : adresse à préciser (avec code postal)', true); return; }
      toast('Recherche ADEME + RNB…');

      // 2. Appelle /api/batiment (déjà en place)
      var r = await fetch('/api/batiment', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code_insee: citycode, lat: lat, lon: lon, postcode: postcode || '' })
      });
      var j = await r.json();
      if (!j || !j.ok) { toast('Aucune donnée bâti', true); return; }

      // 3. Prend le résultat le plus proche
      var closest = ((j.dpe || j.results || []).slice().sort(function (a, c) { return (a.distance_m || 99999) - (c.distance_m || 99999); }))[0];

      // 4. Injecte dans state.data.bien
      var infos = [];
      if (closest) {
        if (closest.annee_construction) infos.push('Construit vers ' + closest.annee_construction);
        else if (closest.periode_construction) infos.push(String(closest.periode_construction));
        if (closest.type_batiment) infos.push(String(closest.type_batiment));
        if (closest.surface_habitable) infos.push('Surface DPE ' + closest.surface_habitable + ' m²');
        if (closest.etiquette_dpe) {
          if (!state.data.locatif) state.data.locatif = { dpe: closest.etiquette_dpe };
          else state.data.locatif.dpe = closest.etiquette_dpe;
          infos.push('DPE ' + closest.etiquette_dpe);
        }
        if (closest.type_energie) infos.push('Énergie ' + closest.type_energie);
      }
      if (!infos.length) { toast('Aucun bâti trouvé à proximité', true); return; }
      var desc = infos.join(' · ') + ' (source : ADEME DPE + RNB, ' + (closest.distance_m || '?') + ' m du point)';
      // Préserve ce que l'user a saisi, complète en fin de ligne si vide
      if (!b.immeuble) b.immeuble = desc;
      else b.immeuble = b.immeuble + '\n' + desc;
      toast('Bâti pré-rempli');
      showSection('bien');
    } catch (e) {
      toast('Erreur pré-remplissage : ' + e.message, true);
    }
  };

  // ─── Photos du bien (max 2, compression canvas ~800px JPEG 80%) ──────────
  function handlePhotoAdd(file) {
    if (!file) return;
    if (!/^image\//.test(file.type)) { toast('Fichier non image', true); return; }
    if (!state.data.bien.photos) state.data.bien.photos = [];
    if (state.data.bien.photos.length >= 2) { toast('Maximum 2 photos', true); return; }
    var reader = new FileReader();
    reader.onload = function (ev) {
      var img = new Image();
      img.onload = function () {
        // Compression : max 800 px de côté, JPEG 80 %
        var MAX = 800;
        var ratio = Math.min(1, MAX / Math.max(img.width, img.height));
        var w = Math.round(img.width * ratio), h = Math.round(img.height * ratio);
        var cv = document.createElement('canvas');
        cv.width = w; cv.height = h;
        var ctx = cv.getContext('2d');
        ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h); // évite transparence PNG noir
        ctx.drawImage(img, 0, 0, w, h);
        var dataUrl;
        try { dataUrl = cv.toDataURL('image/jpeg', 0.80); }
        catch (e) { toast('Erreur compression : ' + e.message, true); return; }
        state.data.bien.photos.push({
          dataUrl: dataUrl,
          name: (file.name || 'photo').slice(0, 60),
          w: w, h: h,
        });
        toast('Photo ajoutée (' + Math.round(dataUrl.length * 0.75 / 1024) + ' Ko)');
        showSection('bien');
      };
      img.onerror = function () { toast('Image illisible', true); };
      img.src = ev.target.result;
    };
    reader.onerror = function () { toast('Lecture fichier impossible', true); };
    reader.readAsDataURL(file);
  }

  function handlePhotoDelete(idx) {
    if (!state.data.bien.photos) return;
    if (!confirm('Supprimer cette photo ?')) return;
    state.data.bien.photos.splice(idx, 1);
    toast('Photo supprimée');
    showSection('bien');
  }

  // ─── Import loyers depuis l'extension (nature=location) ──────────────────
  function openExtensionImportLoyers() {
    var wrap = document.getElementById('avExtImportLoyers');
    if (!wrap) return;
    if (wrap.style.display === 'block') { wrap.style.display = 'none'; return; }
    wrap.style.display = 'block';
    var tok = getExtToken();
    wrap.innerHTML =
      '<div class="d-flex align-items-center gap-2 mb-2">' +
        '<strong style="font-size:.85rem;">Extension FIDI ACM — Loyers</strong>' +
        '<input type="text" id="avExtTokLoyers" class="form-control form-control-sm" style="max-width:220px;" placeholder="votre token" value="' + esc(tok) + '">' +
        '<button class="btn btn-sm btn-outline-secondary" data-action="ext-set-token-loyers">Enregistrer token</button>' +
        '<button class="btn btn-sm btn-primary" data-action="ext-refresh-loyers"><i class="bi bi-arrow-clockwise me-1"></i>Actualiser</button>' +
      '</div>' +
      '<div id="avExtListLoyers" class="small text-muted">' +
        (tok ? 'Cliquez « Actualiser » pour charger les locations recues.' : 'Configurez d\'abord un token identique a l\'extension.') +
      '</div>';
    if (tok) loadExtensionInboxLoyers();
  }

  function setExtensionTokenLoyers() {
    var inp = document.getElementById('avExtTokLoyers');
    var v = inp ? inp.value.trim().replace(/[^a-zA-Z0-9_-]/g, '') : '';
    if (!v) { toast('Token vide', true); return; }
    setExtToken(v);
    if (inp) inp.value = v;
    toast('Token enregistré');
    loadExtensionInboxLoyers();
  }

  async function loadExtensionInboxLoyers() {
    var list = document.getElementById('avExtListLoyers');
    if (!list) return;
    var tok = getExtToken();
    if (!tok) { list.innerHTML = '<span class="text-danger">Token requis.</span>'; return; }
    list.innerHTML = '<span class="spinner-border spinner-border-sm me-2"></span>Chargement…';
    try {
      var r = await fetch('/api/comparables-inbox', { method: 'GET', headers: { 'X-FIDI-Token': tok } });
      var j = await r.json();
      if (!r.ok) throw new Error(j.error || 'Erreur');
      // Filtre : uniquement les items nature=location (ou avec loyer renseigné)
      var all = j.items || [];
      var loc = all.filter(function (it) { return it.nature === 'location' || (it.loyer && it.loyer > 0); });
      window.__fidiExtInboxLoyers = loc;
      if (!loc.length) {
        list.innerHTML = '<div class="text-muted small">Aucune location dans la boite. Envoyez des annonces de location depuis l\'extension (SeLoger, LBC, DomImmo section « location »).</div>';
        return;
      }
      list.innerHTML = renderExtInboxLoyersList(loc);
    } catch (e) {
      list.innerHTML = '<span class="text-danger">Erreur : ' + esc(e.message) + '</span>';
    }
  }

  function renderExtInboxLoyersList(items) {
    var rows = items.map(function (it, i) {
      var d = new Date(it.ts || Date.now());
      var when = d.toLocaleDateString('fr-FR') + ' ' + d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
      var src = it.source || '';
      var loyerM2 = (it.loyer && it.surface) ? (it.loyer / it.surface).toFixed(2) : null;
      return '<div class="d-flex align-items-center gap-2 py-1" style="border-bottom:1px solid #dee2e6;font-size:.8rem;">' +
        '<input type="checkbox" data-ext-loy-idx="' + i + '" checked>' +
        '<span class="badge bg-secondary" style="font-size:.6rem;">' + esc(src) + '</span>' +
        '<span style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="' + esc(it.titre || '') + '">' +
          esc((it.titre || '(sans titre)').slice(0, 60)) +
        '</span>' +
        (it.type ? '<span class="text-muted">' + esc(it.type) + '</span>' : '') +
        (it.surface ? '<span class="fw-semibold">' + it.surface + ' m²</span>' : '') +
        (it.loyer ? '<span class="fw-bold text-success">' + fmt(it.loyer) + ' €/mois</span>' : '') +
        (loyerM2 ? '<span class="text-muted small">' + loyerM2 + ' €/m²</span>' : '') +
        (it.url ? '<a href="' + esc(it.url) + '" target="_blank" rel="noopener" class="text-muted"><i class="bi bi-box-arrow-up-right"></i></a>' : '') +
        '<span class="text-muted" style="font-size:.7rem;">' + when + '</span>' +
      '</div>';
    }).join('');
    return rows +
      '<div class="d-flex gap-2 mt-2">' +
        '<button class="btn btn-sm btn-success" data-action="ext-import-selected-loyers"><i class="bi bi-check-circle me-1"></i>Importer la sélection</button>' +
        '<button class="btn btn-sm btn-outline-danger ms-auto" data-action="ext-clear-inbox"><i class="bi bi-trash me-1"></i>Vider toute la boite</button>' +
      '</div>';
  }

  function importSelectedLoyersFromExt() {
    var items = window.__fidiExtInboxLoyers || [];
    var boxes = document.querySelectorAll('#avExtListLoyers [data-ext-loy-idx]');
    var picked = [];
    boxes.forEach(function (b) { if (b.checked) picked.push(items[+b.dataset.extLoyIdx]); });
    if (!picked.length) { toast('Aucun élément coché', true); return; }
    picked.forEach(function (it) {
      state.data.loyers.push({
        type: it.type || '',
        surface: it.surface || '',
        loyer: it.loyer || '',
        secteur: it.commune || it.adresse || '',
      });
    });
    toast(picked.length + ' loyer' + (picked.length > 1 ? 's' : '') + ' importé' + (picked.length > 1 ? 's' : ''));
    showSection('loyers');
  }

  // ── Bloc HTML : détail des méthodes CEE dans le document imprimable ─────
  function buildExpertMethodesHTML(data, calc) {
    var M = window.FidiAvisMethodes;
    if (!M) return '';
    var e = data.expert, b = data.bien;

    // Refaire les calculs (mêmes formules que renderMethodesSection)
    var surfaces = (e.surfaces && e.surfaces.length) ? e.surfaces : M.defaults.surfacesLignes(num(b.surfaceCarrez));
    var vetD = (e.vetusteDetail && Object.keys(e.vetusteDetail).length) ? e.vetusteDetail : M.defaults.vetuste();
    var sppRes = M.spp(surfaces);
    var vetRes = M.vetuste(vetD);
    var ceRes = M.coeffEnv({
      chargeFoncierePct: num(e.coeffEnv.chargeFoncierePct),
      axes: e.coeffEnv.axes, mode: e.coeffEnv.mode || 'moyenne',
      coefManuel: num(e.coeffEnv.coefManuel),
    });
    var scRes = M.sc({
      terrain: {
        surfTotale: num(e.sc.terrain.surfTotale),
        surfAgrement: num(e.sc.terrain.surfAgrement),
        prixAgrementM2: num(e.sc.terrain.prixAgrementM2),
        prixResteM2: num(e.sc.terrain.prixResteM2),
        decotePct: num(e.sc.terrain.decotePct),
      },
      construction: {
        spp: sppRes.total,
        prixNeufM2: num(e.sc.construction.prixNeufM2) || 850,
        anneeEval: num(e.sc.construction.anneeEval) || new Date().getFullYear(),
        vetustePct: vetRes.total,
      },
      amenagements: num(e.sc.amenagements),
      coeffEnvPct: ceRes.coefFinal,
    });
    var loyerM = num(b.loyer), dcfRes = null;
    if (loyerM > 0) {
      var chgAuto = M.defaults.dcfCharges(num(b.surfaceCarrez), loyerM * 12);
      var ch = e.dcf.charges || {};
      dcfRes = M.dcf({
        loyerMensuel: loyerM, tauxRevalLoyer: num(e.dcf.tauxRevalLoyer),
        horizonAn: num(e.dcf.horizonAn) || 10,
        charges: {
          taxeFonc: num(ch.taxeFonc) || chgAuto.taxeFonc,
          pno: num(ch.pno) || chgAuto.pno,
          gestionPct: num(ch.gestionPct), impayesPct: num(ch.impayesPct),
          vacancePct: num(ch.vacancePct), maintenanceParM2: num(ch.maintenanceParM2),
        },
        surface: num(b.surfaceCarrez), travauxImmediat: num(e.dcf.travauxImmediat),
        depotGarantie: loyerM, tauxRemDG: num(e.dcf.tauxRemDG),
        tauxActualisation: num(e.dcf.tauxActualisation),
        tauxCapitalisationFin: num(e.dcf.tauxCapitalisationFin),
        tauxRevalCharges: num(e.dcf.tauxRevalCharges),
      });
    }
    var valComp = calc && calc.vlMoy ? calc.vlMoy : 0;
    var pondRes = M.ponderation({
      sc: scRes.valeurVenale, dcf: dcfRes ? dcfRes.valeurVenale : 0, comp: valComp,
      poids: e.pond,
    });

    var h = '<h1>5 bis. Analyse détaillée — Méthodes CEE (mode Expert)</h1>';

    // — Surfaces pondérées —
    h += '<h2>Surfaces pondérées (SPP)</h2><table>' +
      '<tr><th>Libellé</th><th class="center">Surface m²</th><th class="center">Coef.</th><th class="center">SPP</th></tr>' +
      surfaces.map(function (l) {
        return '<tr><td>' + esc(l.label) + '</td><td class="center">' + num(l.surface).toFixed(2) + '</td><td class="center">' + num(l.coef).toFixed(2) + '</td><td class="center">' + (num(l.surface) * num(l.coef)).toFixed(2) + '</td></tr>';
      }).join('') +
      '<tr class="gold-row"><td colspan="3">Total SPP</td><td class="center">' + sppRes.total.toFixed(2) + ' m²</td></tr></table>';

    // — Vétusté —
    h += '<h2>Vétusté par corps d\'état</h2><table>' +
      '<tr><th>Poste</th><th class="center">Poids</th><th class="center">Vétusté %</th><th class="center">Contribution</th></tr>' +
      vetRes.postes.filter(function (p) { return p.pct > 0; }).map(function (p) {
        return '<tr><td>' + esc(p.label) + '</td><td class="center">' + p.poids.toFixed(2) + ' %</td><td class="center">' + p.pct + ' %</td><td class="center">' + p.contrib.toFixed(2) + ' %</td></tr>';
      }).join('') +
      '<tr class="gold-row"><td colspan="3">Vétusté globale pondérée</td><td class="center">' + vetRes.total.toFixed(2) + ' %</td></tr></table>';

    // — Sol + Construction —
    h += '<h2>Méthode Sol + Construction</h2>' +
      '<p><b>Terrain</b> : ' + num(e.sc.terrain.surfTotale) + ' m² dont ' + num(e.sc.terrain.surfAgrement) + ' m² d\'agrément à ' + fmt(num(e.sc.terrain.prixAgrementM2)) + ' €/m² et ' + Math.max(0, num(e.sc.terrain.surfTotale) - num(e.sc.terrain.surfAgrement)) + ' m² de zone restante à ' + num(e.sc.terrain.prixResteM2) + ' €/m², avec décote encombrement ' + num(e.sc.terrain.decotePct) + ' %.</p>' +
      '<p><b>Construction</b> : ' + sppRes.total.toFixed(2) + ' m² SPP × ' + num(e.sc.construction.prixNeufM2) + ' €/m² (base janvier 2001) × BT01 ' + scRes.construction.coefBT01.toFixed(4) + ' × (1 − vétusté ' + vetRes.total.toFixed(2) + ' %).</p>' +
      '<table>' +
        '<tr><td class="lbl">Valeur du terrain</td><td class="center">' + fmtE(scRes.terrain.valeur) + '</td></tr>' +
        '<tr><td class="lbl">Valeur des constructions</td><td class="center">' + fmtE(scRes.construction.valeur) + '</td></tr>' +
        '<tr><td class="lbl">Aménagements extérieurs</td><td class="center">' + fmtE(scRes.amenagements) + '</td></tr>' +
        '<tr><td class="lbl">Coefficient environnemental</td><td class="center">' + ceRes.coefFinal + ' %</td></tr>' +
        '<tr class="gold-row"><td>VALEUR VÉNALE MÉTHODE SC</td><td class="center">' + fmtE(scRes.valeurVenale) + '</td></tr>' +
      '</table>';

    // — Coefficient environnemental —
    h += '<h2>Coefficient environnemental (grille socio-économique)</h2><table>' +
      '<tr><th>Axe</th><th class="center">Valeur retenue</th></tr>' +
      Object.keys(M.COEFF_ENV_AXES).map(function (k) {
        var v = num(e.coeffEnv.axes[k]);
        var ax = M.COEFF_ENV_AXES[k];
        var opt = ax.options.find(function (o) { return o.v === v; });
        return '<tr><td>' + esc(ax.label) + '</td><td>' + v + ' % ' + (opt ? '— ' + esc(opt.l) : '') + '</td></tr>';
      }).join('') +
      '<tr><td class="lbl">Charge foncière (' + ceRes.chargeFoncierePct + ' %) → coefficient</td><td class="center">' + ceRes.coefBase + ' %</td></tr>' +
      '<tr><td class="lbl">Somme des critères</td><td class="center">' + ceRes.sommeAxes + ' %</td></tr>' +
      '<tr class="gold-row"><td>Coefficient environnemental final (mode : ' + ceRes.mode + ')</td><td class="center">' + ceRes.coefFinal + ' %</td></tr>' +
      '</table>';

    // — DCF —
    if (dcfRes) {
      h += '<h2>Méthode DCF (Discounted Cash Flow)</h2>' +
        '<p>Horizon ' + num(e.dcf.horizonAn) + ' ans · actualisation ' + num(e.dcf.tauxActualisation) + ' % · capitalisation résiduelle ' + num(e.dcf.tauxCapitalisationFin) + ' % · réévaluation loyer ' + num(e.dcf.tauxRevalLoyer) + ' %/an.</p>' +
        '<table style="font-size:9pt;">' +
          '<tr><th>Année</th><th class="center">Revenus</th><th class="center">Charges</th><th class="center">Net</th><th class="center">Actualisé</th></tr>' +
          dcfRes.lignes.map(function (l) {
            return '<tr><td class="center">' + l.annee + '</td><td class="center">' + fmt(l.revenus) + ' €</td><td class="center">' + fmt(l.charges) + ' €</td><td class="center">' + fmt(l.revenuNet) + ' €</td><td class="center">' + fmt(l.netActualise) + ' €</td></tr>';
          }).join('') +
          '<tr><td class="lbl" colspan="4">Somme des revenus nets actualisés</td><td class="center">' + fmtE(dcfRes.sommeActualisee) + '</td></tr>' +
          '<tr><td class="lbl" colspan="4">Valeur résiduelle actualisée</td><td class="center">' + fmtE(dcfRes.valeurResiduelleActu) + '</td></tr>' +
          '<tr class="gold-row"><td colspan="4">VALEUR VÉNALE MÉTHODE DCF</td><td class="center">' + fmtE(dcfRes.valeurVenale) + '</td></tr>' +
        '</table>';
    }

    // — Pondération finale —
    h += '<h2>Pondération des méthodes et valeur retenue</h2><table>' +
      '<tr><th>Méthode</th><th class="center">Valeur</th><th class="center">Poids</th></tr>' +
      '<tr><td>Sol + Construction</td><td class="center">' + fmtE(scRes.valeurVenale) + '</td><td class="center">' + num(e.pond.sc) + '</td></tr>' +
      '<tr><td>DCF</td><td class="center">' + (dcfRes ? fmtE(dcfRes.valeurVenale) : '—') + '</td><td class="center">' + num(e.pond.dcf) + '</td></tr>' +
      '<tr><td>Comparative (ACM)</td><td class="center">' + fmtE(valComp) + '</td><td class="center">' + num(e.pond.comp) + '</td></tr>' +
      '<tr class="gold-row"><td colspan="2">VALEUR VÉNALE RETENUE (arrondie centaine)</td><td class="center" style="font-size:14pt;">' + fmtE(pondRes.valeur) + '</td></tr>' +
      '</table>';

    return h;
  }

  // ── Graphiques SVG inline (LOT G) — pas de librairie, compatibles impression ────
  var GOLD = '#b8860b', BLEU = '#1a3a6e';
  function svgEl(w, h, inner) {
    return '<svg viewBox="0 0 ' + w + ' ' + h + '" width="100%" style="max-width:' + w + 'px;height:auto;font-family:Calibri,Arial,sans-serif;" xmlns="http://www.w3.org/2000/svg">' + inner + '</svg>';
  }
  function txt(x, y, s, opts) {
    opts = opts || {};
    return '<text x="' + x + '" y="' + y + '" font-size="' + (opts.size || 11) + '" fill="' + (opts.fill || '#333') + '"' +
      (opts.anchor ? ' text-anchor="' + opts.anchor + '"' : '') + (opts.weight ? ' font-weight="' + opts.weight + '"' : '') + '>' + esc(s) + '</text>';
  }
  // 1) Barres horizontales €/m² des comparables inclus, avec bande bas–haut + retenu + moyenne.
  function chartComparablesM2(data) {
    var vals = comparablesM2(data);
    if (vals.length < 2) return '';
    var inp = buildV2Input(data);
    var bas = inp.comparaison.bas, central = inp.comparaison.central, haut = inp.comparaison.haut;
    var moyenne = Math.round(vals.reduce(function (s, v) { return s + v; }, 0) / vals.length);
    var maxV = Math.max(haut, vals[vals.length - 1]) * 1.05, minV = 0;
    var W = 560, padL = 40, padR = 90, padT = 26, rowH = 20, H = padT + vals.length * rowH + 30;
    var plotW = W - padL - padR;
    var xOf = function (v) { return padL + (v - minV) / (maxV - minV) * plotW; };
    var inner = '';
    // bande bas–haut
    inner += '<rect x="' + xOf(bas) + '" y="' + (padT - 6) + '" width="' + (xOf(haut) - xOf(bas)) + '" height="' + (vals.length * rowH + 6) + '" fill="' + GOLD + '" opacity="0.10"/>';
    vals.forEach(function (v, i) {
      var y = padT + i * rowH;
      inner += '<rect x="' + padL + '" y="' + y + '" width="' + (xOf(v) - padL) + '" height="' + (rowH - 6) + '" fill="' + BLEU + '" opacity="0.75"/>';
      inner += txt(xOf(v) + 4, y + rowH - 8, fmt(Math.round(v)) + ' €/m²', { size: 9, fill: '#333' });
    });
    // trait retenu (central) + moyenne (pointillé)
    inner += '<line x1="' + xOf(central) + '" y1="' + (padT - 8) + '" x2="' + xOf(central) + '" y2="' + (padT + vals.length * rowH) + '" stroke="' + GOLD + '" stroke-width="2"/>';
    inner += txt(xOf(central), padT - 12, 'retenu ' + fmt(central), { size: 9, fill: GOLD, anchor: 'middle', weight: 'bold' });
    inner += '<line x1="' + xOf(moyenne) + '" y1="' + (padT - 8) + '" x2="' + xOf(moyenne) + '" y2="' + (padT + vals.length * rowH) + '" stroke="#666" stroke-width="1" stroke-dasharray="4 3"/>';
    inner += txt(xOf(moyenne), padT + vals.length * rowH + 14, 'moyenne ' + fmt(moyenne), { size: 8, fill: '#666', anchor: 'middle' });
    return svgEl(W, H, inner);
  }
  // 2) Fourchettes des méthodes : une ligne par méthode + synthèse, point central,
  //    traits pointillés verticaux aux prix des annonces du bien sujet.
  function chartMethodesFourchette(data, r) {
    var rows = [
      { lbl: 'Comparaison', m: r.comparaison, on: r.actives.comparaison },
      { lbl: 'Sol + constr.', m: r.solConstruction, on: r.actives.solConstruction },
      { lbl: 'Capitalisation', m: r.capitalisation, on: r.actives.capitalisation },
      { lbl: 'SYNTHÈSE', m: r.synthese, on: true, synth: true },
    ].filter(function (x) { return x.on; });
    var all = [];
    rows.forEach(function (x) { all.push(x.m.bas, x.m.central, x.m.haut); });
    var sujet = (data.comparables || []).filter(function (c) { return /bien sujet|veille auto/i.test(c.note || '') && num(c.prix); }).map(function (c) { return num(c.prix); });
    sujet.forEach(function (p) { all.push(p); });
    var maxV = Math.max.apply(null, all) * 1.05, minV = Math.min.apply(null, all) * 0.95;
    if (!(maxV > minV)) return '';
    var W = 560, padL = 110, padR = 30, padT = 20, rowH = 30, H = padT + rows.length * rowH + 34;
    var plotW = W - padL - padR;
    var xOf = function (v) { return padL + (v - minV) / (maxV - minV) * plotW; };
    var inner = '';
    sujet.forEach(function (p) {
      inner += '<line x1="' + xOf(p) + '" y1="' + (padT - 4) + '" x2="' + xOf(p) + '" y2="' + (padT + rows.length * rowH) + '" stroke="#c0392b" stroke-width="1" stroke-dasharray="3 3"/>';
      inner += txt(xOf(p), padT + rows.length * rowH + 12, 'annonce ' + fmt(Math.round(p / 1000)) + 'k', { size: 8, fill: '#c0392b', anchor: 'middle' });
    });
    rows.forEach(function (x, i) {
      var y = padT + i * rowH + rowH / 2;
      inner += txt(6, y + 3, x.lbl, { size: 10, fill: x.synth ? BLEU : '#333', weight: x.synth ? 'bold' : 'normal' });
      inner += '<line x1="' + xOf(x.m.bas) + '" y1="' + y + '" x2="' + xOf(x.m.haut) + '" y2="' + y + '" stroke="' + (x.synth ? GOLD : BLEU) + '" stroke-width="' + (x.synth ? 5 : 3) + '" stroke-linecap="round" opacity="' + (x.synth ? 1 : 0.7) + '"/>';
      inner += '<circle cx="' + xOf(x.m.central) + '" cy="' + y + '" r="' + (x.synth ? 5 : 4) + '" fill="' + (x.synth ? GOLD : BLEU) + '"/>';
      inner += txt(xOf(x.m.haut) + 4, y + 3, fmt(Math.round(x.m.central / 1000)) + 'k', { size: 8, fill: '#666' });
    });
    return svgEl(W, H, inner);
  }
  // 3) Anneau de répartition des revenus (annuel / saisonnier) avec total au centre.
  function chartRevenusAnneau(r) {
    var cap = r.capitalisation, a = cap.revenuAnnuel, s = cap.revenuSaisonnier, tot = a + s;
    if (tot <= 0) return '';
    var W = 260, H = 180, cx = 90, cy = 90, R = 70, rin = 42;
    function arc(start, frac, color) {
      var end = start + frac * Math.PI * 2;
      var large = frac > 0.5 ? 1 : 0;
      var x1 = cx + R * Math.cos(start), y1 = cy + R * Math.sin(start);
      var x2 = cx + R * Math.cos(end), y2 = cy + R * Math.sin(end);
      var xi2 = cx + rin * Math.cos(end), yi2 = cy + rin * Math.sin(end);
      var xi1 = cx + rin * Math.cos(start), yi1 = cy + rin * Math.sin(start);
      return '<path d="M ' + x1 + ' ' + y1 + ' A ' + R + ' ' + R + ' 0 ' + large + ' 1 ' + x2 + ' ' + y2 +
        ' L ' + xi2 + ' ' + yi2 + ' A ' + rin + ' ' + rin + ' 0 ' + large + ' 0 ' + xi1 + ' ' + yi1 + ' Z" fill="' + color + '"/>';
    }
    var start = -Math.PI / 2;
    var inner = arc(start, a / tot, BLEU) + arc(start + a / tot * Math.PI * 2, s / tot, GOLD);
    inner += txt(cx, cy - 2, fmt(Math.round(tot / 1000)) + 'k €', { size: 13, fill: BLEU, anchor: 'middle', weight: 'bold' });
    inner += txt(cx, cy + 14, 'revenu brut', { size: 8, fill: '#666', anchor: 'middle' });
    inner += '<rect x="180" y="60" width="12" height="12" fill="' + BLEU + '"/>' + txt(196, 70, 'Annuel ' + fmt(Math.round(a / 1000)) + 'k', { size: 9 });
    inner += '<rect x="180" y="82" width="12" height="12" fill="' + GOLD + '"/>' + txt(196, 92, 'Saisonnier ' + fmt(Math.round(s / 1000)) + 'k', { size: 9 });
    return svgEl(W, H, inner);
  }

  // Bloc « Fourchette multi-méthodes » pour le document (tuiles + tableau + graphiques).
  function buildFourchetteDocHTML(data) {
    var mv = data.methodesV2;
    if (!mv) return '';
    var hasData = (data.comparables || []).length || (mv.lots || []).length || num((data.cadastre || {}).shonAutorisee);
    if (!hasData) return '';
    var F = syntheseFinale(data);
    var inpF = F.inp, r = F.brut;        // méthodes AVANT décote
    var syn = r.synthese, fin = F.net.synthese;   // fin = valeur APRÈS décotes
    if (!(syn.central > 0)) return '';
    var b = data.bien, cad = data.cadastre || {};
    var estTer = !!inpF._estTerrain;
    var L = lectureComparables(data);
    // 4 tuiles
    function tile(lbl, val, sous) {
      return '<td style="border:.4pt solid #bfbfbf;padding:8pt;text-align:center;width:25%;">' +
        '<div style="font-size:8pt;color:#5c6470;text-transform:uppercase;">' + esc(lbl) + '</div>' +
        '<div style="font-size:13pt;font-weight:800;color:' + BLEU + ';">' + val + '</div>' +
        (sous ? '<div style="font-size:7.5pt;color:#5c6470;">' + esc(sous) + '</div>' : '') + '</td>';
    }
    var decotes = [F.dEtat > 0 ? 'état −' + F.dEtat + ' %' : '', F.dContr > 0 ? 'contraintes du terrain −' + String(F.dContr).replace('.', ',') + ' %' : '', F.dOcc > 0 ? 'occupation −' + F.dOcc + ' %' : ''].filter(Boolean).join(', ');
    var html = '<h1>5 ter. Contrôle de la valeur par plusieurs méthodes</h1>';
    html += '<p>Cette rubrique recoupe la valeur du bien par plusieurs méthodes. Les méthodes donnent une valeur pour un bien <b>en état courant et libre</b>. La valeur de l\'avis tient ensuite compte de l\'état du bien' + (F.occ ? ' et de son occupation' : '') + '.</p>';
    html += '<table style="margin-bottom:8pt;"><tr>' +
      tile(estTer ? 'Terrain évalué' : 'Bien évalué', fmt(r.comparaison.base) + ' m²', estTer ? 'contenance' : (r.comparaison.baseType === 'SHON' ? 'SHON autorisée' : 'surface habitable') + (segmentApplicable(data) ? ' · ' + segmentBien(data) : '')) +
      tile('Comparables retenus', String(L.n), L.n ? L.ventes + ' vente' + (L.ventes > 1 ? 's' : '') + ' · ' + L.annonces + ' annonce' + (L.annonces > 1 ? 's' : '') : 'aucun') +
      tile('Méthodes, avant décote', fmtE(syn.central), 'bien en état courant') +
      tile('Valeur de l\'avis', fmtE(fin.central), decotes ? 'après décote : ' + decotes : 'sans décote') +
      '</tr></table>';

    // ── Comparables : ce qui est comparé ──
    if (L.n) {
      html += '<h2>Les comparables retenus</h2>';
      var aff = L.retenus.slice().sort(function (x, y) { return x.m2Adj - y.m2Adj; });
      var MAXL = 12, coupe = aff.length > MAXL;
      html += '<table><thead><tr><th>Nature</th><th>Source</th>' + (segmentApplicable(data) ? '<th class="center">Neuf / ancien</th>' : '') + '<th class="center">Surface</th><th class="center">Prix</th><th class="center">€/m²</th></tr></thead><tbody>' +
        aff.slice(0, MAXL).map(function (x) {
          return '<tr><td class="lbl">' + (x.vendu ? 'Vente enregistrée' : 'Annonce (prix demandé)') + '</td>' +
            '<td>' + esc([x.cp.source, x.cp.type].filter(Boolean).join(' · ')) + '</td>' +
            (segmentApplicable(data) ? '<td class="center">' + (x.segment || 'non précisé') + '</td>' : '') +
            '<td class="center">' + fmt(x.surface) + ' m²</td><td class="center">' + fmtE(x.prix) + '</td>' +
            '<td class="center">' + fmt(Math.round(x.m2Adj)) + ' €' + (num(x.cp.ajustementPct) ? ' <span style="color:#5c6470;">(ajusté ' + (num(x.cp.ajustementPct) > 0 ? '+' : '') + num(x.cp.ajustementPct) + ' %)</span>' : '') + '</td></tr>';
        }).join('') + '</tbody></table>';
      if (coupe) html += '<p style="font-size:8.5pt;color:#5c6470;">' + (aff.length - MAXL) + ' autres comparables retenus ne sont pas listés.</p>';
      html += '<p>Surfaces de <b>' + fmt(Math.round(L.surfMin)) + ' à ' + fmt(Math.round(L.surfMax)) + ' m²</b> pour un bien de <b>' + fmt(r.comparaison.base) + ' m²</b>. ' +
        (inpF._autoComparaison
          ? 'Prix au m² des comparables : bas <b>' + fmt(inpF._compRef.bas) + ' €</b> (quart inférieur), central <b>' + fmt(inpF._compRef.central) + ' €</b> (médiane), haut <b>' + fmt(inpF._compRef.haut) + ' €</b> (quart supérieur).'
          : 'Prix au m² saisis par l\'évaluateur : bas <b>' + fmt(inpF._compRef.bas) + ' €</b>, central <b>' + fmt(inpF._compRef.central) + ' €</b>, haut <b>' + fmt(inpF._compRef.haut) + ' €</b>.') +
        (estTer && inpF.comparaison.central !== inpF._compRef.central ? ' Après abattement lié à la taille du terrain : <b>' + fmt(inpF.comparaison.central) + ' €/m²</b>.' : '') +
        (L.m2Etude > 0 ? ' L\'étude de marché relève <b>' + fmt(L.m2Etude) + ' €/m²</b>' + (estTer ? '' : ' (ventes enregistrées)') + '.' : '') + '</p>';
      var rem = remarquesComparables(data, L);
      if (rem.length) html += '<ul style="margin:0 0 6pt;padding-left:1.1rem;font-size:9pt;">' + rem.map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('') + '</ul>';
    }

    // ── Tableau des méthodes (avant décote) ──
    function mrow(lbl, m, strong) {
      return '<tr' + (strong ? ' style="background:#eaf0f8;font-weight:bold;"' : '') + '><td' + (strong ? '' : ' class="lbl"') + '>' + esc(lbl) + '</td>' +
        '<td class="center">' + fmtE(Math.round(m.bas)) + '</td><td class="center">' + fmtE(Math.round(m.central)) + '</td><td class="center">' + fmtE(Math.round(m.haut)) + '</td></tr>';
    }
    html += '<h2>Valeur par méthode, avant décote</h2>' +
      '<table><thead><tr><th>Méthode</th><th class="center">Bas</th><th class="center">Central</th><th class="center">Haut</th></tr></thead><tbody>' +
      (r.actives.comparaison ? mrow('Comparaison : ' + fmt(r.comparaison.base) + ' m² × ' + fmt(inpF.comparaison.central) + ' €/m²', r.comparaison) : '') +
      (r.actives.solConstruction ? mrow('Sol + construction', r.solConstruction) : '') +
      (r.actives.capitalisation ? mrow('Capitalisation des loyers', r.capitalisation) : '') +
      mrow('Synthèse des méthodes (pondérée, arrondie)', syn, true) +
      '</tbody></table>';

    // ── Des méthodes à la valeur de l'avis ──
    html += '<h2>Des méthodes à la valeur de l\'avis</h2><table><tbody>' +
      '<tr><td class="lbl">Synthèse des méthodes, avant décote</td><td class="center">' + fmtE(syn.central) + '</td></tr>' +
      (F.dEtat > 0 ? '<tr><td class="lbl">Décote d\'état / vétusté</td><td class="center">−' + F.dEtat + ' %</td></tr>' : '') +
      (F.dContr > 0 ? '<tr><td class="lbl">Décote de contraintes du terrain</td><td class="center">−' + String(F.dContr).replace('.', ',') + ' %</td></tr>' : '') +
      (F.dOcc > 0 ? '<tr><td class="lbl">Décote d\'occupation locative</td><td class="center">−' + F.dOcc + ' %</td></tr>' : '') +
      (decotes ? '' : '<tr><td class="lbl">Décote</td><td class="center">aucune</td></tr>') +
      '<tr class="gold-row"><td>VALEUR APRÈS DÉCOTES — bas / central / haut</td><td class="center">' + fmtE(fin.bas) + ' / ' + fmtE(fin.central) + ' / ' + fmtE(fin.haut) + '</td></tr>' +
      (F.retenue.central > 0 ? '<tr><td class="lbl">Fourchette retenue par l\'avis (rubriques 5 et 7)</td><td class="center">' + fmtE(F.retenue.bas) + ' – ' + fmtE(F.retenue.haut) + '</td></tr>' : '') +
      '</tbody></table>';
    if (decotes && r.actives.solConstruction && !estTer) html += '<p style="font-size:8.5pt;color:#5c6470;">La décote d\'état porte sur la comparaison (les comparables sont en état courant) ; « Sol + construction » intègre déjà la vétusté du bâti.</p>';
    if (!F.coherent) html += '<p style="font-size:9pt;"><b>Écart à arbitrer avant diffusion :</b> la valeur après décotes (' + fmtE(fin.central) + ') sort de la fourchette retenue par l\'avis (' + fmtE(F.retenue.bas) + ' – ' + fmtE(F.retenue.haut) + ').</p>';
    // graphiques
    var g1 = chartComparablesM2(data), g2 = chartMethodesFourchette(data, r), g3 = chartRevenusAnneau(r);
    if (g1) html += '<h2>€/m² des comparables</h2><div style="break-inside:avoid;page-break-inside:avoid;">' + g1 + '</div>';
    if (g2) html += '<h2>Fourchettes des méthodes</h2><div style="break-inside:avoid;page-break-inside:avoid;">' + g2 + '</div>';
    if (g3) html += '<h2>Répartition des revenus</h2><div style="break-inside:avoid;page-break-inside:avoid;">' + g3 + '</div>';
    html += '<p style="font-size:8.5pt;color:#5c6470;font-style:italic;">Fourchette d\'aide à la décision. Ni notaire ni expert. Hypothèses « à valider » (coûts, primes, taux) modifiables dans l\'application.</p>';
    return html;
  }

  // Bloc « Stratégie de prix & coût acquéreur » pour le document (LOT F).
  function buildStrategieDocHTML(data) {
    var mv = data.methodesV2, st = data.strategie, b = data.bien;
    if (!mv || !st) return '';
    var SC = strategieCalc(data), F = SC.F;
    var inpDoc = F.inp, r = F.brut;
    var syn = SC.syn;                     // valeur APRÈS décotes : celle de l'avis
    if (!(syn.central > 0)) return '';
    var terr = SC.terr, honoPct = SC.honoPct, marge = SC.marge;
    var prixPres = SC.prixPres, cPres = SC.cPres, cObj = SC.cObj;
    var decotesDoc = [F.dEtat > 0 ? 'état −' + F.dEtat + ' %' : '', F.dContr > 0 ? 'contraintes du terrain −' + String(F.dContr).replace('.', ',') + ' %' : '', F.dOcc > 0 ? 'occupation −' + F.dOcc + ' %' : ''].filter(Boolean).join(', ');
    function crow(lbl, a, c, strong) {
      return '<tr' + (strong ? ' class="gold-row"' : '') + '><td' + (strong ? '' : ' class="lbl"') + '>' + esc(lbl) + '</td>' +
        '<td class="center">' + fmtE(a) + '</td><td class="center">' + fmtE(c) + '</td></tr>';
    }
    var html = '<h1>7 ter. Stratégie de prix et coût global acquéreur</h1>';
    html += '<p>Territoire : <b>' + esc(terr.libelle) + '</b> — droits de mutation ' + terr.droits + ' %, émoluments notaire ' + terr.notaire + ' %, TVA honoraires ' + terr.tva + ' %. Hypothèses « à valider ».</p>';
    var _destDoc = (st.destinataireType === 'professionnel') ? 'professionnel de l\'immobilier (promoteur / aménageur)' : 'particulier';
    html += '<p>Destinataire : <b>' + esc(_destDoc) + '</b>.</p>';
    // Deux valeurs différentes dans le même document : on le dit ici aussi (la rubrique 5 ter n'est pas toujours imprimée).
    if (!F.coherent && F.retenue.central > 0) html += '<p style="font-size:9pt;border-left:3px solid #b8860b;padding-left:6pt;"><b>Écart à arbitrer avant diffusion :</b> cette stratégie part de la synthèse des méthodes après décotes (' + fmtE(syn.central) + '), qui sort de la fourchette retenue par l\'avis en rubrique 7 (' + fmtE(F.retenue.bas) + ' – ' + fmtE(F.retenue.haut) + ').</p>';
    if (isTerrain(b.type)) {
      var _ab = inpDoc._abattement;
      var _absOn = _ab && _ab.on;
      var _parts = [];
      if (_absOn) _parts.push('abattement de contenance (grille surfacique α = ' + fmt(_ab.alpha, 2) + ' : €/m² marché ' + fmt(_ab.m2Brut) + ' → ' + fmt(_ab.m2Dec) + ' €/m² pour ' + fmt(inpDoc._contenance) + ' m²)');
      if (st.destinataireType === 'professionnel') _parts.push('décote opérateur K = ' + fmt(num(st.promoteurK) || 0.62, 2) + ' (portage, viabilisation, aléas et marge à la charge du promoteur)');
      if (_parts.length) {
        html += '<p>Évaluation du terrain — <b>' + (st.destinataireType === 'professionnel' ? 'cas destinataire professionnel' : 'cas destinataire particulier') + '</b> : ' + _parts.join(', puis ') + ', appliqué' + (_parts.length > 1 ? 's' : '') + ' à la charge foncière.</p>';
      }
    }
    html += '<table><tbody>' +
      '<tr><td class="lbl">Prix de présentation net vendeur</td><td class="center">' + fmtE(prixPres) + ' <span style="color:#5c6470;">(' + (SC.prixPresManuel ? 'fixé par l\'évaluateur' : 'objectif + ' + fmt(marge, marge % 1 ? 1 : 0) + ' % de négociation') + ')</span></td></tr>' +
      '<tr><td class="lbl">Objectif de signature</td><td class="center">' + fmtE(syn.central) + '</td></tr>' +
      '<tr><td class="lbl">Plancher</td><td class="center">' + fmtE(SC.plancher) + '</td></tr>' +
      '</tbody></table>' +
      '<p style="font-size:8.5pt;color:#5c6470;">Ces montants partent de la valeur de l\'avis' + (decotesDoc ? ', après décote (' + decotesDoc + ')' : '') + ' — voir la rubrique 5 ter.</p>';
    html += '<h2>Coût global acquéreur</h2>' +
      '<table><thead><tr><th>Poste</th><th class="center">Présentation</th><th class="center">Objectif signature</th></tr></thead><tbody>' +
        crow('Net vendeur', cPres.netVendeur, cObj.netVendeur) +
        crow('Honoraires (' + honoPct + ' %, ' + esc(st.honorairesCharge || 'acquéreur') + ')', cPres.hono, cObj.hono) +
        crow('TVA honoraires', cPres.tvaHono, cObj.tvaHono) +
        crow('Prix FAI', cPres.prixFAI, cObj.prixFAI) +
        crow('Droits de mutation (' + terr.droits + ' %)', cPres.droits, cObj.droits) +
        crow('Émoluments notaire (' + terr.notaire + ' %)', cPres.notaire, cObj.notaire) +
        crow('COÛT TOTAL ACQUÉREUR', cPres.total, cObj.total, true) +
      '</tbody></table>' +
      '<p style="font-size:8.5pt;color:#5c6470;">Base des droits et émoluments = net vendeur si honoraires à charge acquéreur. Indicatif, hors débours et cas particuliers.</p>';
    // Comparatif ancien / neuf (absent si le prix au m² de l'autre catégorie est inconnu)
    var KC = comparatifAncienNeuf(data, SC);
    if (KC && !KC.manque) {
      html += '<div style="break-inside:avoid;page-break-inside:avoid;"><h2>Acheter dans l\'ancien ou dans le neuf</h2>' +
        '<p>Comparaison à surface égale (' + fmt(KC.surf) + ' m²) entre ' + (KC.seg === 'ancien' ? 'ce bien ancien et un logement neuf équivalent du secteur' : 'ce bien neuf et un logement ancien équivalent du secteur') + '.</p>' +
        '<table><thead><tr><th>Poste</th><th class="center">Ancien' + (KC.ancien.estLeBien ? ' — ce bien' : '') + '</th><th class="center">Neuf' + (KC.neuf.estLeBien ? ' — ce bien' : '') + '</th></tr></thead><tbody>' +
        lignesComparatif(KC).map(function (l) {
          return '<tr' + (l[3] ? ' class="gold-row"' : '') + '><td' + (l[3] ? '' : ' class="lbl"') + '>' + esc(l[0]) + '</td><td class="center">' + esc(l[1]) + '</td><td class="center">' + esc(l[2]) + '</td></tr>';
        }).join('') +
        COMPARATIF_A_SAVOIR.map(function (l) {
          return '<tr><td class="lbl">' + esc(l[0]) + '</td><td class="center" style="font-size:8.5pt;">' + esc(l[1]) + '</td><td class="center" style="font-size:8.5pt;">' + esc(l[2]) + '</td></tr>';
        }).join('') +
        '</tbody></table>' +
        '<p><b>' + esc(phraseComparatif(KC)) + '</b></p>' +
        '<p style="font-size:8.5pt;color:#5c6470;">Prix ' + (KC.seg === 'ancien' ? 'du neuf' : 'de l\'ancien') + ' : ' + esc(KC.seg === 'ancien' ? KC.neuf.source : KC.ancien.source) + '.' +
          (KC.ancien.travauxEstime ? ' Travaux : estimation égale à la décote d\'état, à confirmer par des devis.' : '') +
          ' Frais d\'acquisition du neuf : taux réduit indicatif. Hypothèses à valider.</p></div>';
    }
    // Vigilances automatiques
    var vig = vigilancesAuto(data, r);
    if (vig.length) {
      html += '<h2>Vigilances</h2><ul style="margin:0;padding-left:1.1rem;font-size:9pt;">' +
        vig.map(function (v) {
          var ic = v.niveau === 'rouge' ? '⛔ ' : v.niveau === 'orange' ? '⚠️ ' : '';   // la liste porte déjà ses puces
          return '<li>' + ic + v.txt + '</li>';
        }).join('') + '</ul>';
    }
    return html;
  }

  function buildAvisDocHTML(data, calc) {
    var b = data.bien, m = data.marche, sig = data.signataire;
    var occ = b.statut === 'occupe';
    var adresseComplete = [b.adresse, b.cp, b.commune].filter(Boolean).map(esc).join(' – ');
    var atouts = data.atouts.filter(function (a) { return a && a.trim(); });
    var vigilances = data.vigilances.filter(function (v) { return v && v.trim(); });

    var conclusionTexte = data.conclusion.texte ? esc(data.conclusion.texte) : (
      b.prixVente && calc.voccBas && calc.voccHaut
        ? 'Le prix de cession de ' + fmtE(b.prixVente) + ' constitue une transaction économiquement cohérente et conforme à la valeur de marché du bien ' + (occ ? "dans son état d'occupation" : 'libre') + '.' +
          (occ && calc.rendementBrut ? " Il offre à l'acquéreur un rendement brut de " + calc.rendementBrut.toFixed(2) + ' %.' : '') +
          (data.conclusion.potentielBas && data.conclusion.potentielHaut ? ' Le potentiel de revalorisation à la libération est estimé entre ' + fmtE(data.conclusion.potentielBas) + ' et ' + fmtE(data.conclusion.potentielHaut) + '.' : '')
        : '[Saisir le texte de conclusion]'
    );

    var sourcesNoms = m.sources.filter(function (s) { return s.nom; }).map(function (s) { return esc(s.nom.split(' (')[0]); }).join(', ') || '[sources de marché]';

    var html = '';
    // ─── EN-TÊTE personnalisable par l'agent ─────────────────────────────────
    var _lieuHeader = [sig.ville, sig.region].filter(Boolean).join(' – ');
    var _natureHeader = (data.metadata && data.metadata.nature === 'location') ? 'Avis de valeur locative' : 'Avis de valeur immobilière';
    var _logo = sig.logoUrl || charte().logo; // logo du signataire, à défaut celui de la charte
    var _logoCell = _logo
      ? '<td style="border:none;width:80px;padding:0;vertical-align:top;"><img src="' + esc(_logo) + '" alt="logo" style="max-width:80px;max-height:60px;object-fit:contain;"/></td>'
      : '';
    html += '<div class="header-bar"><table style="border:none;width:100%;"><tr style="border:none;">' +
      _logoCell +
      '<td style="border:none;padding:0;"><div class="left">' + esc(sig.societe || nomSociete()) + '</div>' +
      '<div style="color:#5c6470;font-size:9px;font-style:italic;">' + _natureHeader + '</div>' +
      ((_lieuHeader || sig.headerLibre) ? '<div style="color:#5c6470;font-size:9px;">' + esc(_lieuHeader) + (_lieuHeader && sig.headerLibre ? ' — ' : '') + esc(sig.headerLibre || '') + '</div>' : '') + '</td>' +
      '<td style="border:none;padding:0;text-align:right;vertical-align:top;">' +
        '<div style="color:#1a3a6e;font-weight:bold;">' + esc([sig.prenom, sig.nom].filter(Boolean).join(' ')) + '</div>' +
        '<div>' + esc(sig.fonction) + '</div>' +
        '<div>' + esc(sig.email) + (sig.telephone ? ' · ' + esc(sig.telephone) : '') + '</div>' +
      '</td></tr></table></div>';

    var _nature = (data.metadata && data.metadata.nature) || 'vente';
    var _titreDoc = _nature === 'location' ? 'AVIS DE VALEUR LOCATIVE' : 'AVIS DE VALEUR';
    // Dédoublonnage : si adresse contient déjà commune ou CP, on n'ajoute pas la mention commune/cp
    var _adrClean = String(b.adresse || '').trim();
    var _hasCommune = b.commune && _adrClean.toLowerCase().indexOf(String(b.commune).toLowerCase()) >= 0;
    var _hasCP = b.cp && _adrClean.indexOf(String(b.cp)) >= 0;
    var _locStr = '';
    if (b.cp && !_hasCP && b.commune && !_hasCommune) _locStr = ' – ' + esc(b.commune) + ' (' + esc(b.cp) + ')';
    else if (b.commune && !_hasCommune) _locStr = ' – ' + esc(b.commune);
    var _client = (data.metadata && data.metadata.client) || '';
    html += '<div class="title-block"><div class="t1">' + _titreDoc + '</div>' +
      '<div class="t2">' + esc(b.type || '[Type de bien]') + _locStr + (_adrClean ? ', ' + esc(_adrClean) : '') + '</div>' +
      '<div class="t3">Réf. : ' + esc(refAff(data.metadata.ref, data.metadata.auteur)) + '  –  Établi le ' + (formatDateFR(data.metadata.date) || '[date]') + '</div>' +
      (function () { var t = window.Marque && Marque.mentionEdition ? Marque.mentionEdition(cleAuteur(), data.metadata.auteur) : ''; return t ? '<div class="t3" style="margin-top:2pt;">' + esc(t) + '</div>' : ''; })() +
      (data.metadata.refEtude ? '<div class="t3" style="margin-top:2pt;">D\'après l\'étude de marché ' + esc(refAff(data.metadata.refEtude, data.metadata.auteur)) + '</div>' : '') +
      (_client ?
        '<div class="t3" style="margin-top:4pt;">Destinataire : <b>' + esc(_client) + '</b>' +
        (data.metadata.adresseClient ? ' — ' + esc(data.metadata.adresseClient) : '') +
        (data.metadata.emailClient ? ' &lt;' + esc(data.metadata.emailClient) + '&gt;' : '') +
        (data.metadata.telephoneClient ? ' · ' + esc(data.metadata.telephoneClient) : '') +
        '</div>' : '') +
      '</div>';

    // Bloc « Cadre locatif » injecté dans le document si nature=location et données saisies
    if (_nature === 'location' && data.locatif) {
      var LL = data.locatif;
      var bailLbl = { vide: 'Bail vide (loi 89-462, 3 ans)', meuble: 'Bail meublé (loi ALUR, 1 an)', mobilite: 'Bail mobilité (loi ELAN, 1-10 mois)', commercial: 'Bail commercial (3-6-9, art. L.145 C.com.)', professionnel: 'Bail professionnel (6 ans)' }[LL.typeBail || 'vide'];
      var _surf = num(b.surfaceCarrez);
      // Sanity : loyer HC > 50 000 €/mois = prix vente confondu, on n'affiche rien
      var _lhc = num(LL.loyerHC);
      if (_lhc >= 50000) _lhc = 0;
      var _loyM2 = (_lhc && _surf) ? (_lhc / _surf).toFixed(2) : null;
      var _annuel = _lhc * 12;
      var _cap = (num(LL.tauxCapitalisation) > 0 && _annuel) ? Math.round(_annuel * 100 / num(LL.tauxCapitalisation)) : null;
      var _rend = (_lhc && num(b.prixVente)) ? (_annuel * 100 / num(b.prixVente)) : null;
      var _dpe = String(LL.dpe || '').toUpperCase();
      var _y = new Date().getFullYear();
      var _interdit = (_dpe === 'G' && _y >= 2025) || (_dpe === 'F' && _y >= 2028) || (_dpe === 'E' && _y >= 2034);

      var mentionsLoc = [];
      if (bailLbl) mentionsLoc.push(row('Cadre juridique', bailLbl));
      if (LL.dureeBail) mentionsLoc.push(row('Durée', esc(LL.dureeBail) + ' mois'));
      if (_lhc) mentionsLoc.push(row('Loyer HC retenu', fmtE(_lhc) + ' / mois' + (_loyM2 ? ' — soit ' + _loyM2 + ' €/m²/mois' : '')));
      if (LL.chargesRecup) mentionsLoc.push(row('Charges récupérables', fmtE(LL.chargesRecup) + ' / mois (décret 87-713)'));
      if (LL.depotGarantie) mentionsLoc.push(row('Dépôt de garantie', fmtE(LL.depotGarantie)));
      if (LL.honoraires) mentionsLoc.push(row('Honoraires de location', fmtE(LL.honoraires) + ' (plafond loi ALUR)'));
      if (LL.loyerM2Marche) mentionsLoc.push(row('Loyer marché de référence', num(LL.loyerM2Marche).toFixed(2) + ' €/m²/mois'));
      if (LL.zoneTendue && LL.loyerRef) mentionsLoc.push(row('Loyer de référence (zone tendue)', num(LL.loyerRef).toFixed(2) + ' €/m²/mois — majoré : ' + num(LL.loyerRefMajore).toFixed(2) + ' €/m²/mois'));
      if (LL.dpe) mentionsLoc.push(row('DPE', esc(_dpe) + (_interdit ? ' — <span style="color:#b71c1c;font-weight:700;">LOCATION INTERDITE (loi Climat 2021)</span>' : '')));
      if (_rend != null) mentionsLoc.push(row('Rendement brut', _rend.toFixed(2) + ' % / an'));
      if (_cap != null) mentionsLoc.push(row('Valeur vénale par capitalisation', fmtE(_cap) + ' (loyer annuel × 100 ÷ ' + LL.tauxCapitalisation + ' %)'));

      if (mentionsLoc.length) {
        html += '<h1>1 bis. Cadre locatif</h1><table>' + mentionsLoc.join('') + '</table>' +
          (LL.commentaire ? '<p>' + esc(LL.commentaire) + '</p>' : '') +
          '<div style="background:#f4f6fa;border-left:3pt solid #1a3a6e;padding:10pt;margin-top:10pt;font-size:9pt;">' +
            '<strong>Rappels réglementaires :</strong> IRL (INSEE trim.) plafonne la révision annuelle · décence : décret 2002-120 · charges récupérables : décret 87-713 · calendrier DPE (loi Climat 2021) : G interdit 2025, F 2028, E 2034 · zones tendues métropole seulement.' +
          '</div>';
      }
    }

    html += '<h1>1. Préambule et cadre de l\'avis</h1>' +
      '<p>Le présent document constitue un <b>avis de valeur</b> établi par <b>' + esc(sig.societe || nomSociete() || '[Société]') + '</b>' + (data.metadata.lieuEtablissement ? ', à ' + esc(data.metadata.lieuEtablissement) : '') + ', par ' + esc([sig.prenom, sig.nom].filter(Boolean).join(' ') || '[Nom du signataire]') + (sig.fonction ? ', ' + esc(sig.fonction) : '') + '. Il porte sur ' + (b.type ? 'un ' + esc(b.type.toLowerCase()) : 'le bien') + ' situé ' + (adresseComplete || '[adresse]') + '.</p>' +
      '<p>Conformément aux usages de la profession et à la Charte de l\'Expertise en Évaluation Immobilière, le présent avis <b>ne constitue pas une expertise judiciaire ou réglementée</b>. Il est délivré à titre indicatif et matérialise une opinion motivée sur la valeur vénale du bien au jour de son établissement, sur la base des éléments communiqués et des données de marché disponibles.</p>' +
      (b.prixVente ? '<p style="font-style:italic;color:#5c6470;">Le bien faisant l\'objet du présent avis ' + (occ ? 'a été cédé' : 'est proposé') + ' pour un prix de ' + fmtE(b.prixVente) + ' net vendeur.</p>' : '');

    // ── Contexte pro (requérant, hors mission) — si mode Expert et contexte renseigné ──
    var ctxDoc = (data.expert && data.expert.contexte) ? data.expert.contexte : null;
    if (ctxDoc && (ctxDoc.requerant && (ctxDoc.requerant.nom || ctxDoc.requerant.dateVisite))) {
      html += '<h2>Requérant et cadre de mission</h2><table>' +
        (ctxDoc.requerant.nom ? row('À la requête de', esc(ctxDoc.requerant.nom) + (ctxDoc.requerant.adresse ? ' — ' + esc(ctxDoc.requerant.adresse) : '')) : '') +
        (ctxDoc.requerant.dateVisite ? row('Visite du bien effectuée le', formatDateFR(ctxDoc.requerant.dateVisite)) : '') +
        '</table>';
    }
    if (ctxDoc && ctxDoc.horsMission) {
      html += '<h2>Éléments non considérés dans la mission</h2><p style="font-size:9pt;color:#5c6470;">' + esc(ctxDoc.horsMission) + '</p>';
    }

    var _cadDoc = data.cadastre || {};
    var _refCadDoc = parcellesRefLabel(_cadDoc) || b.refCadastrale || '';
    html += '<h1>2. Identification et description du bien</h1><table>' +
      row('Type de bien', esc(b.type)) +
      row('Adresse', adresseComplete) +
      row('Référence cadastrale', _refCadDoc ? esc(_refCadDoc) : '') +
      row('Zonage PLU', b.zonagePlu ? esc(b.zonagePlu) : '') +
      row('Immeuble', b.immeuble ? esc(b.immeuble) : '') +
      row('Étage', b.etage ? esc(b.etage) : '') +
      (function () {
        var _tot = contenanceTotale(_cadDoc);
        var _multi = _cadDoc.mode === 'multiple' && (_cadDoc.parcelles || []).length > 1;
        if (isTerrain(b.type)) {
          var _surfTer = _tot || num(b.surfaceCarrez);
          return row('Surface du terrain (cadastre)', _surfTer ? '≈ ' + fmt(_surfTer) + ' m²' + (_multi ? ' (assiette : ' + _cadDoc.parcelles.length + ' parcelles)' : '') : '');
        }
        return row('Surface habitable (loi Carrez)', b.surfaceCarrez ? '≈ ' + esc(b.surfaceCarrez) + ' m²' + (b.sejour ? ' – séjour de ' + esc(b.sejour) + ' m²' : '') : '');
      })() +
      row('Surface SHOB annoncée', b.surfaceShob ? '≈ ' + esc(b.surfaceShob) + ' m²' : '') +
      row('Terrasse / Balcon', b.terrasse ? esc(b.terrasse) + ' m²' : '') +
      row('Stationnement', b.parking ? esc(b.parking) : '') +
      row('Nombre de pièces', b.nbPieces ? esc(b.nbPieces) : '') +
      row('Régime juridique', esc(b.regime) + (b.nbLots ? ' – ' + esc(b.nbLots) + ' lots' : '')) +
      row('Taxe foncière', b.taxeFonciere ? fmtE(b.taxeFonciere) + ' / an' : '') +
      (occ ? row('Situation locative', 'Bien occupé – loyer ' + fmtE(b.loyer) + '/mois' + (b.bailDateDebut ? ' – bail du ' + formatDateFR(b.bailDateDebut) : '') + (b.bailDuree ? ' (durée ' + esc(b.bailDuree) + ' mois)' : '')) : row('Situation locative', 'Bien libre')) +
      (occ && b.loyer ? row('Rapport locatif annuel', fmtE(num(b.loyer) * 12) + ' / an (hors charges)') : '') +
      ((calc.vetuste > 0 || data.etat.commentaire) ? row('État / vétusté', (calc.vetuste ? 'Vétusté estimée ' + calc.vetuste + ' %' : '') + (data.etat.commentaire ? (calc.vetuste ? ' — ' : '') + esc(data.etat.commentaire) : '')) : '') +
      '</table>';

    // ── Fiche descriptive du bien, reprise de l'étude (valorisation.js) : composition, pièces, annexes, atouts — sans montant ──
    if (b.fiche && !isTerrain(b.type) && window.FidiValorisation && window.FidiValorisation.htmlAvis) {
      try { html += window.FidiValorisation.htmlAvis(b.fiche); } catch (e) {}
    }

    // ── Ensemble de parcelles (cadastre multi-parcelles) ─────────────────────
    if (_cadDoc.mode === 'multiple' && (_cadDoc.parcelles || []).length) {
      var _totCont = contenanceTotale(_cadDoc);
      html += '<h2>Assiette foncière — ' + (_cadDoc.parcelles.length) + ' parcelles (contenance totale ≈ ' + fmt(_totCont) + ' m²)</h2>' +
        '<table><thead><tr><th>Parcelle</th><th>Réf.</th><th class="center">Contenance</th><th>Origine</th><th class="center">Bâtie</th><th>Zonage</th></tr></thead><tbody>' +
        _cadDoc.parcelles.map(function (p, i) {
          return '<tr><td>P' + (i + 1) + '</td>' +
            '<td>' + esc([p.section, p.numero].filter(Boolean).join(' ') || '—') + (p.feuille ? ' <span style="color:#5c6470;">(f. ' + esc(p.feuille) + ')</span>' : '') + '</td>' +
            '<td class="center">' + (num(p.contenance) ? fmt(num(p.contenance)) + ' m²' : '—') + '</td>' +
            '<td>' + (p.origine ? esc(p.origine) : '—') + '</td>' +
            '<td class="center">' + (p.nue ? 'nue' : 'bâtie') + '</td>' +
            '<td>' + (p.zonage ? esc(p.zonage) : '—') + '</td></tr>';
        }).join('') +
        '<tr class="gold-row"><td colspan="2">CONTENANCE TOTALE</td><td class="center">' + fmt(_totCont) + ' m²</td><td colspan="3"></td></tr>' +
        '</tbody></table>' +
        '<p style="font-size:8.5pt;color:#5c6470;">Ensemble de parcelles ' + (_cadDoc.parcelles.every(function (p) { return p.nue; }) ? 'nues (non bâties)' : 'mixtes') + '. La valorisation retient la contenance totale ci-dessus.</p>';
    }

    // ── Bloc photos du bien (bien.photos) — format A5 (moitié A4), une par ligne ──
    // Conditionnel : n'apparaît que si au moins une photo. break-inside:avoid pour
    // ne pas couper une photo entre 2 pages.
    if (Array.isArray(b.photos) && b.photos.length) {
      html += '<h2>2.1 Photos du bien</h2>' +
        b.photos.map(function (p) {
          return '<div style="text-align:center;margin:8pt 0;break-inside:avoid;page-break-inside:avoid;">' +
            '<img src="' + esc(p.dataUrl) + '" alt="Photo du bien" ' +
              // A5 dans un A4 portrait = ~148 mm × 105 mm max
              'style="max-width:100%;max-height:148mm;object-fit:contain;border:1px solid #bfbfbf;"/>' +
            (p.name ? '<div style="font-size:8pt;color:#5c6470;margin-top:2pt;">' + esc(p.name) + '</div>' : '') +
          '</div>';
        }).join('');
    }

    // 2.1 — Localisation & risques (carte IGN + PPRN)
    var L = data.loc || {};
    var mapImg = (L.lat && L.lon) ? ignStaticMapUrl(num(L.lat), num(L.lon)) : '';
    var riskLines = [
      L.sismicite ? ['Sismicité', L.sismicite] : null,
      L.radon ? ['Radon', L.radon] : null,
      L.ppr ? ['PPRN — plans de prévention', L.ppr] : null,
      L.risquesDetail ? ['Synthèse risques', L.risquesDetail] : null,
      L.secteurs ? ['Zones de risque sur le terrain', L.secteurs] : null,
      L.zonages ? ['Zonages réglementaires', L.zonages] : null,
      L.permis ? ['Permis délivrés sur la parcelle', L.permis] : null,
      L.icpe ? ['Installations classées', L.icpe] : null
    ].filter(Boolean);
    if (mapImg || riskLines.length) {
      var _sec21 = (Array.isArray(b.photos) && b.photos.length) ? '2.2' : '2.1';
      html += '<h2>' + _sec21 + ' Localisation & risques naturels</h2>';
      if (mapImg) {
        // Marker rouge au centre (le bien analysé est toujours au centre de la BBOX ignStaticMapUrl).
        // Position via wrapper positionné : image + pin absolu centré.
        html += '<div style="text-align:center;margin:8px 0;">' +
          '<div style="position:relative;display:inline-block;max-width:100%;">' +
            '<img src="' + esc(mapImg) + '" alt="Carte de localisation (IGN)" style="max-width:100%;border:1px solid #bfbfbf;display:block;"/>' +
            // Pin rouge SVG centré (le bien est au centre de la carte)
            '<div style="position:absolute;top:50%;left:50%;transform:translate(-50%,-100%);pointer-events:none;">' +
              '<svg width="34" height="46" viewBox="0 0 24 32"><path d="M12 0C5.4 0 0 5.4 0 12c0 8 12 20 12 20s12-12 12-20c0-6.6-5.4-12-12-12z" fill="#e4241c" stroke="#fff" stroke-width="1.5"/><circle cx="12" cy="12" r="4.5" fill="#fff"/></svg>' +
            '</div>' +
            // Cadre orange indicatif zone du bien (±40 % du centre)
            '<div style="position:absolute;top:35%;left:35%;width:30%;height:30%;border:2px solid #ffc107;pointer-events:none;box-shadow:0 0 0 2px rgba(255,255,255,.6);"></div>' +
          '</div>' +
          '<div style="font-size:8px;color:#5c6470;">📍 Bien analysé (marqueur rouge) · Fond cartographique © IGN — Géoplateforme</div>' +
        '</div>';
      }
      if (L.carteAleas) {
        html += '<div style="text-align:center;margin:8px 0;page-break-inside:avoid;">' +
          '<div style="position:relative;display:inline-block;max-width:' + (L.carteAleasVue ? '100%' : '70%') + ';">' +
            '<img src="' + esc(L.carteAleas) + '" alt="Zonage réglementaire du PPRN et cadastre" style="max-width:100%;border:1px solid #bfbfbf;display:block;"/>' +
            '<div style="position:absolute;top:50%;left:50%;transform:translate(-50%,-100%);pointer-events:none;' + (L.carteAleasVue ? 'display:none;' : '') + '">' +
              '<svg width="26" height="35" viewBox="0 0 24 32"><path d="M12 0C5.4 0 0 5.4 0 12c0 8 12 20 12 20s12-12 12-20c0-6.6-5.4-12-12-12z" fill="#e4241c" stroke="#fff" stroke-width="1.5"/><circle cx="12" cy="12" r="4.5" fill="#fff"/></svg>' +
            '</div>' +
          '</div>' +
          (L.carteAleasVue
            ? '<div style="font-size:8px;color:#5c6470;">' + esc(L.carteAleasTexte || '') + ' Document indicatif : seul le plan approuvé fait foi.</div>' +
              ((L.carteAleasLegendes || []).length ? '<div style="margin-top:6px;text-align:left;">' + L.carteAleasLegendes.map(function (x) {
                return '<div style="display:inline-block;vertical-align:top;margin:0 10px 6px 0;page-break-inside:avoid;"><div style="font-size:8px;font-weight:700;color:#1a3a6e;">' + esc(x.nom) + '</div><img src="' + esc(x.url) + '" alt="Légende : ' + esc(x.nom) + '" style="max-width:230px;display:block;"/></div>';
              }).join('') + '</div>' : '')
            : '<div style="font-size:8px;color:#5c6470;">Zonage réglementaire du plan de prévention des risques naturels et parcelles cadastrales — service officiel du PPRN de Martinique. Document indicatif : seul le plan approuvé fait foi.</div>') +
        '</div>';
      }
      if (riskLines.length) html += '<table>' + riskLines.map(function (r) { return row(r[0], esc(r[1])); }).join('') + '</table>';
      if (L.commentaire) html += '<p>' + esc(L.commentaire) + '</p>';
    }

    // ── 2.2 Environnement, urbanisme, composition, aménagements ext. ──
    if (ctxDoc) {
      var env = ctxDoc.environnement || {};
      var envRows = [
        env.commerces ? ['Commerces', env.commerces] : null,
        env.ecoles ? ['Scolarité', env.ecoles] : null,
        env.sante ? ['Santé', env.sante] : null,
        env.sport ? ['Sport / vie locale', env.sport] : null,
        env.vie ? ['Vie locale', env.vie] : null,
        env.historique ? ['Historique', env.historique] : null,
        env.ressources ? ['Ressources & productions', env.ressources] : null,
        env.sites ? ['Sites', env.sites] : null,
      ].filter(Boolean);
      if (envRows.length) {
        html += '<h2>2.2 Environnement de la commune</h2><table>' +
          envRows.map(function (r) { return row(r[0], esc(r[1])); }).join('') + '</table>';
      }
      var urb = ctxDoc.urbanisme || {};
      if (urb.pluZone || urb.reglementExtrait) {
        html += '<h2>2.3 Urbanisme (extrait PLU)</h2>' +
          (urb.pluZone ? '<p>Zone <b>' + esc(urb.pluZone) + '</b>' + (urb.pluDate ? ' — PLU approuvé le ' + formatDateFR(urb.pluDate) : '') + '.</p>' : '') +
          (urb.reglementExtrait ? '<div style="background:#f4f6fa;padding:10pt;border-left:3pt solid #1a3a6e;font-size:9pt;white-space:pre-wrap;">' + esc(urb.reglementExtrait) + '</div>' : '');
      }
      if (ctxDoc.composition && ctxDoc.composition.length) {
        var comp = ctxDoc.composition.filter(function (c) { return c && (c.niveau || c.pieces); });
        if (comp.length) {
          html += '<h2>2.4 Composition du bien</h2><table>' +
            comp.map(function (c) { return row(c.niveau || '—', esc(c.pieces || '')); }).join('') +
            '</table>';
        }
      }
      if (ctxDoc.amenagementsExt) {
        html += '<h2>2.5 Aménagements extérieurs</h2><p>' + esc(ctxDoc.amenagementsExt) + '</p>';
      }
    }

    if (_nature === 'location') {
      // ── Section méthodologie LOCATIVE ──────────────────────────
      html += '<h1>3. Méthodologie d\'évaluation locative</h1>' +
        '<p>L\'évaluation de la <b>valeur locative de marché (VLM)</b> a été conduite selon les méthodes suivantes :</p>' +
        '<p>• <b>Méthode par comparaison directe</b> : analyse des loyers pratiqués sur des biens similaires dans le même secteur (sources : ' + sourcesNoms + ' + carte des loyers DHUP/MEF).</p>' +
        '<p>• <b>Méthode par capitalisation inverse</b> : contrôle de cohérence de la valeur vénale du bien avec le rendement locatif attendu.</p>' +
        '<p style="font-style:italic;color:#5c6470;">Cadre de référence : Charte de l\'Expertise en Évaluation Immobilière, loi 89-462 (baux d\'habitation), loi ELAN pour bail mobilité, loi ALUR pour meublé et honoraires plafonnés.</p>';
    } else {
      // ── Section méthodologie VENTE (comme avant) ────────────────
      html += '<h1>3. Méthodologie d\'évaluation</h1>' +
        '<p>L\'évaluation a été conduite selon ' + (occ ? 'deux méthodes complémentaires' : 'la méthode par comparaison directe') + ' :</p>' +
        '<p>• <b>Méthode par comparaison directe</b> : analyse des prix au m² constatés sur les transactions et annonces récentes de biens similaires (sources : ' + sourcesNoms + ').</p>' +
        (occ ? '<p>• <b>Méthode par capitalisation du revenu locatif</b> : détermination de la valeur économique à partir du loyer perçu et du taux de rendement attendu. Une décote d\'occupation est appliquée à la valeur de marché libre pour refléter la contrainte locative.</p>' : '');
    }

    var _titre4 = _nature === 'location' ? '4. Analyse du marché locatif' : '4. Analyse du marché local';
    var _titre41 = _nature === 'location' ? '4.1 Loyers pratiqués' : '4.1 Prix au m² constatés';
    var _u = _nature === 'location' ? ' €/m²/mois' : ' €/m²';
    html += '<h1>' + _titre4 + (b.commune ? ' – ' + esc(b.commune) : '') + '</h1>' +
      '<h2>' + _titre41 + '</h2><table><tr><th>Source</th><th class="center">' + (_nature==='location'?'Loyer bas':'Prix bas') + '</th><th class="center">' + (_nature==='location'?'Loyer moyen':'Prix moyen') + '</th><th class="center">' + (_nature==='location'?'Loyer haut':'Prix haut') + '</th></tr>' +
      m.sources.filter(function (s) { return s.nom; }).map(function (s) {
        return '<tr><td>' + esc(s.nom) + '</td><td class="center">' + (s.bas ? fmt(s.bas) + _u : '—') + '</td><td class="center bold">' + (s.moyen ? fmt(s.moyen) + _u : '—') + '</td><td class="center">' + (s.haut ? fmt(s.haut) + _u : '—') + '</td></tr>';
      }).join('') +
      '<tr style="background:#eaf0f8;"><td class="bold">Moyenne retenue</td><td class="center bold">' + (m.moyenneBas ? fmt(m.moyenneBas) + _u : '—') + '</td><td class="center bold">' + (m.moyenneMoyen ? fmt(m.moyenneMoyen) + _u : '—') + '</td><td class="center bold">' + (m.moyenneHaut ? fmt(m.moyenneHaut) + _u : '—') + '</td></tr></table>' +
      ((m.commentaire || m.evol12m || m.evol3m) ? '<p><b>Tendance :</b> ' + [esc(String(m.commentaire || '').replace(/[\s.]+$/, '')), m.evol12m && 'évolution ' + esc(m.evol12m) + ' sur 12 mois', m.evol3m && esc(m.evol3m) + ' sur 3 mois'].filter(Boolean).join(' ; ') + '.</p>' : '');

    var loyersValid = data.loyers.filter(function (l) { return l.type || l.loyer; });
    if (occ && loyersValid.length) {
      html += '<h2>4.2 Marché locatif – comparables</h2><table><tr><th>Bien</th><th class="center">Surface</th><th class="center">Loyer</th><th class="center">€/m²</th><th>Secteur</th></tr>' +
        loyersValid.map(function (l) {
          return '<tr><td>' + esc(l.type || '—') + '</td><td class="center">' + (l.surface ? esc(l.surface) + ' m²' : '—') + '</td><td class="center">' + (l.loyer ? fmtE(l.loyer) : '—') + '</td><td class="center">' + (l.surface && l.loyer ? (num(l.loyer) / num(l.surface)).toFixed(1) + _u : '—') + '</td><td>' + esc(l.secteur || '—') + '</td></tr>';
        }).join('') +
        '<tr style="background:#eaf0f8;"><td class="bold">Bien évalué (occupé)</td><td class="center bold">' + (b.surfaceCarrez ? esc(b.surfaceCarrez) + ' m²' : '—') + '</td><td class="center bold">' + fmtE(b.loyer) + '</td><td class="center bold">' + (b.surfaceCarrez && b.loyer ? (num(b.loyer) / num(b.surfaceCarrez)).toFixed(1) + _u : '—') + '</td><td class="bold">' + esc(b.adresse || '—') + '</td></tr></table>';
    }

    // 4.3 — Analyse comparative de marché (comparables inclus)
    var comps = (data.comparables || []).filter(function (cp) { return cp.inclus !== false && num(cp.surface) > 0 && num(cp.prix) > 0; });
    if (comps.length) {
      // Extrait la réf annonce depuis le lien (ex : dernière suite de chiffres de l'URL)
      function extractRef(cp) {
        if (cp.ref) return String(cp.ref);
        var s = String(cp.lien || cp.note || '');
        var m = s.match(/(\d{7,})/);
        return m ? m[1] : '';
      }
      var isLoc43 = _nature === 'location';
      var prixLbl = isLoc43 ? 'Loyer HC' : 'Prix';
      var m2Lbl   = isLoc43 ? '€/m²/mois' : '€/m²';
      var m2AdjLbl= isLoc43 ? '€/m²/mois ajusté' : '€/m² ajusté';
      var acmLbl  = isLoc43 ? 'Loyer médian ACM (€/m²/mois ajusté)' : '€/m² ACM retenu (médiane des €/m² ajustés)';
      html += '<h2>4.3 Analyse comparative de marché</h2>' +
        '<p style="font-size:9px;color:#5c6470;">' + (isLoc43 ? 'Comparables : loyers pratiqués issus des annonces des portails, ajustés selon les écarts avec le bien.' : 'Comparables <b>vendus</b> = prix réels constatés (DVF). <b>Annonces</b> = prix demandés sur les portails, généralement supérieurs au prix de vente final. Les valeurs sont ajustées pour refléter les écarts avec le bien évalué.') + '</p>' +
        '<table><tr><th>Source</th><th>Réf annonce</th><th>Nature</th><th>Type</th><th class="center">Surface</th><th class="center">' + prixLbl + '</th><th class="center">' + m2Lbl + '</th><th class="center">Ajust.</th><th class="center">' + m2AdjLbl + '</th></tr>' +
        comps.map(function (cp) {
          var su = num(cp.surface), pr = num(cp.prix), pm2 = pr / su, adj = pm2 * (1 + num(cp.ajustementPct) / 100);
          var ref = extractRef(cp);
          var refCell = ref ? (cp.lien ? '<a href="' + esc(cp.lien) + '" target="_blank" rel="noopener noreferrer" style="color:#1a3a6e;">' + esc(ref) + ' ↗</a>' : esc(ref)) : '—';
          return '<tr><td>' + esc(cp.source) + '</td>' +
            '<td style="font-size:8pt;font-family:monospace;">' + refCell + '</td>' +
            '<td>' + (cp.nature === 'vendu' ? (isLoc43 ? 'Loué' : 'Vendu') : 'Annonce') + '</td><td>' + esc(cp.type || '—') + '</td>' +
            '<td class="center">' + fmt(su) + ' m²</td><td class="center">' + fmtE(pr) + '</td>' +
            '<td class="center">' + fmt(Math.round(pm2)) + ' €</td>' +
            '<td class="center">' + (cp.ajustementPct ? (num(cp.ajustementPct) > 0 ? '+' : '') + cp.ajustementPct + ' %' : '—') + '</td>' +
            '<td class="center bold">' + fmt(Math.round(adj)) + ' €</td></tr>';
        }).join('') +
        '<tr style="background:#eaf0f8;"><td class="bold" colspan="8">' + acmLbl + '</td><td class="center bold">' + fmt(calc.acmRefM2 || calc.acmM2) + ' €</td></tr></table>';
    }

    if (_nature === 'location') {
      // ── Section 5 LOCATIVE : Valeur locative retenue ──────────
      // Sources d'estimation VLM par ordre de priorité :
      //   1. Loyer HC saisi manuellement (locatif.loyerHC)
      //   2. Loyer marché saisi (locatif.loyerM2Marche) × surface
      //   3. Médiane du marché (marche.moyenneMoyen) × surface
      //   4. Médiane des comparables ACM (calc.acmM2) × surface
      var LL5 = data.locatif || {};
      var _surf5 = num(b.surfaceCarrez);
      // Sanity : un loyer m²/mois plausible est < 200 € (Paris < 40, DOM 8-20).
      // Toute valeur >= 200 est un prix VENTE €/m² qu'on refuse.
      var _sanityLoy = function (v) { return (v && v < 200) ? v : 0; };
      var _loyM2Saisi = _sanityLoy(num(LL5.loyerM2Marche));
      var _loyM2Marche = _sanityLoy(num(m.moyenneMoyen));
      var _loyM2ACM = _sanityLoy(num(calc.acmM2));
      var _loyM2Ref = _loyM2Saisi || _loyM2Marche || _loyM2ACM || 0;
      // Loyer HC saisi accepté seulement si < 50 000 €/mois (au-delà = prix vente saisi par erreur)
      var _loyHCSaisi = num(LL5.loyerHC) < 50000 ? num(LL5.loyerHC) : 0;
      var _loyRetenu = _loyHCSaisi || (_surf5 && _loyM2Ref ? Math.round(_surf5 * _loyM2Ref / 10) * 10 : 0);
      var _loyM2Ret = (_loyRetenu && _surf5) ? (_loyRetenu / _surf5) : _loyM2Ref;
      var _annuel5 = _loyRetenu * 12;
      var _tauxCap5 = num(LL5.tauxCapitalisation) || 6.5;
      var _valCap = (_tauxCap5 > 0 && _annuel5) ? Math.round(_annuel5 * 100 / _tauxCap5) : null;
      // Fourchette VLM : ±10 % autour du retenu (usage marché courant)
      var _vlmBas = _loyRetenu ? Math.round(_loyRetenu * 0.90 / 10) * 10 : 0;
      var _vlmHaut = _loyRetenu ? Math.round(_loyRetenu * 1.10 / 10) * 10 : 0;
      var _sourceLbl = _loyHCSaisi ? 'saisi manuellement' :
        _loyM2Saisi ? 'basé sur loyer marché saisi' :
        _loyM2Marche ? 'basé sur médiane marché (section 5)' :
        _loyM2ACM ? 'basé sur médiane comparables ACM' : '[loyer non renseigné]';
      html += '<h1>5. Détermination de la valeur locative de marché (VLM)</h1>' +
        '<p style="font-size:9pt;color:#5c6470;">Méthode retenue : <b>' + _sourceLbl + '</b>. Fourchette ± 10 % (usage CEE marché locatif).</p>' +
        '<table>' +
          '<tr><td class="lbl">Surface habitable</td><td class="center">' + (_surf5 ? _surf5 + ' m²' : '—') + '</td></tr>' +
          (_loyM2Ret ? '<tr><td class="lbl">Loyer médian retenu / m²</td><td class="center">' + _loyM2Ret.toFixed(2) + ' €/m²/mois</td></tr>' : '') +
          (_loyRetenu ? '<tr><td class="lbl">Loyer HC calculé (surface × médiane)</td><td class="center bold">' + fmtE(_loyRetenu) + ' / mois</td></tr>' : '') +
          (_vlmBas && _vlmHaut ? '<tr><td class="lbl">Fourchette basse (−10 %) / haute (+10 %)</td><td class="center">' + fmtE(_vlmBas) + ' – ' + fmtE(_vlmHaut) + ' / mois</td></tr>' : '') +
          (LL5.chargesRecup ? '<tr><td class="lbl">Charges récupérables (décret 87-713)</td><td class="center">' + fmtE(LL5.chargesRecup) + ' / mois</td></tr>' : '') +
          (LL5.chargesRecup && _loyRetenu ? '<tr><td class="lbl">Total charges comprises (CC)</td><td class="center bold">' + fmtE(_loyRetenu + num(LL5.chargesRecup)) + ' / mois</td></tr>' : '') +
          (_annuel5 ? '<tr><td class="lbl">Loyer annuel HC</td><td class="center">' + fmtE(_annuel5) + ' / an</td></tr>' : '') +
          (_valCap ? '<tr><td class="lbl">Valeur vénale par capitalisation (contrôle)</td><td class="center">' + fmtE(_valCap) + ' <span style="color:#5c6470;">(taux ' + _tauxCap5 + ' %)</span></td></tr>' : '') +
          (_valCap && LL5.tauxCapiRationale ? '<tr><td class="lbl" style="font-size:8pt;color:#5c6470;font-style:italic;">Justification du taux</td><td class="center" style="font-size:8pt;color:#5c6470;font-style:italic;">' + esc(LL5.tauxCapiRationale) + '</td></tr>' : '') +
          '<tr class="gold-row"><td>VALEUR LOCATIVE DE MARCHÉ (VLM) — loyer mensuel HC retenu</td><td class="center">' + (_loyRetenu ? fmtE(_loyRetenu) : '[renseignez loyer marché ou HC dans Cadre locatif]') + '</td></tr>' +
        '</table>';
    } else {
      // ── Section 5 VENTE : Valeur vénale (inchangée) ────────────
      html += '<h1>5. Détermination de la valeur vénale</h1>' +
        '<p>La valeur retenue résulte de la <b>combinaison pondérée</b> des méthodes applicables au bien :</p>' +
        (data.calcul && data.calcul.tauxCapiRationale ?
          '<p style="font-size:8pt;color:#5c6470;font-style:italic;margin:-6px 0 6px;"><b>Taux de capitalisation retenu : ' + num(data.calcul.tauxCapi).toFixed(2) + ' %</b> — ' + esc(data.calcul.tauxCapiRationale) + '</p>' : '') +
        '<table><tr><th>Méthode</th><th class="center">Valeur</th><th class="center">Poids</th><th class="center">Contribution</th></tr>' +
        calc.methodes.map(function (e) {
          return '<tr' + (e.actif ? '' : ' style="color:#9aa0a6;"') + '><td>' + esc(e.label) + (e.actif && e.formule ? '<br><span style="font-size:7.5pt;color:#5c6470;">' + esc(e.formule) + '</span>' : '') + '</td>' +
            '<td class="center">' + (e.val ? fmtE(e.val) : '—') + '</td>' +
            '<td class="center">' + (e.actif ? e.poids + ' %' : '—') + '</td>' +
            '<td class="center bold">' + (e.actif ? fmtE(e.contribution) : '—') + '</td></tr>';
        }).join('') +
        '<tr style="background:#eaf0f8;"><td class="bold">Valeur pondérée (hors décote)</td><td class="center bold" colspan="3">' + fmtE(calc.valPonderee) + '</td></tr>' +
        (calc.decoteEtat > 0 ? '<tr><td>Décote d\'état / vétusté (-' + calc.decoteEtat + ' %)</td><td class="center" colspan="3">' + fmtE(calc.centralEtat) + '</td></tr>' : '') +
        (calc.decoteContr > 0 ? '<tr><td>Décote de contraintes du terrain (-' + String(calc.decoteContr).replace('.', ',') + ' %)<br><span style="font-size:7.5pt;color:#5c6470;">' + esc(contraintesTexte(data)) + '</span></td><td class="center" colspan="3">' + fmtE(calc.centralContr) + '</td></tr>' : '') +
        (occ ? '<tr><td>Décote pour occupation locative (-' + data.calcul.decoteOccupation + ' %)</td><td class="center" colspan="3">' + fmtE(Math.round(calc.centralContr * (1 - num(data.calcul.decoteOccupation) / 100))) + '</td></tr>' : '') +
        '<tr class="gold-row"><td>VALEUR VÉNALE ' + (occ ? "EN L'ÉTAT OCCUPÉ" : 'BIEN LIBRE') + ' – fourchette retenue</td><td class="center" colspan="3">' + fmtE(calc.voccBas) + ' – ' + fmtE(calc.voccHaut) + '</td></tr></table>';

      if (b.prixVente) {
        html += '<h2>Analyse de cohérence – prix de cession</h2>' +
          '<p>Le bien ' + (occ ? 'a été cédé' : 'est proposé') + ' au prix de <b style="color:#1a3a6e;">' + fmtE(b.prixVente) + ' net vendeur</b>' + (b.surfaceCarrez ? ', soit environ <b>' + fmt(calc.prixM2) + ' €/m²</b>' : '') + '. Ce prix s\'inscrit <b>dans la fourchette retenue par notre avis (' + fmtE(calc.voccBas) + ' – ' + fmtE(calc.voccHaut) + ')</b>' + (occ && calc.rendementBrut ? ' et offre à l\'acquéreur un <b>rendement brut de ' + calc.rendementBrut.toFixed(2) + ' %</b>' : '') + '.</p>';
      }

      // ── Bloc "Méthodes CEE détaillées" (VENTE uniquement, mode Expert) ──
      if (state.mode === 'expert' && data.expert && window.FidiAvisMethodes) {
        html += buildExpertMethodesHTML(data, calc);
      }
      // 5 ter : contrôle par plusieurs méthodes, à la suite de la rubrique 5 qu'il complète.
      try { html += buildFourchetteDocHTML(data); } catch (e) { /* jamais bloquer le doc */ }
    }

    if (atouts.length || vigilances.length) {
      html += '<h1>6. Atouts et facteurs de décote</h1><table><tr>' +
        '<td style="width:50%;vertical-align:top;" class="atouts"><div class="h">✓ ATOUTS VALORISANTS</div>' + atouts.map(function (a) { return '<div>• ' + esc(a) + '</div>'; }).join('') + '</td>' +
        '<td style="width:50%;vertical-align:top;" class="vigilance"><div class="h">⚠ POINTS DE VIGILANCE</div>' + vigilances.map(function (v) { return '<div>• ' + esc(v) + '</div>'; }).join('') + '</td>' +
        '</tr></table>';
    }

    if (_nature === 'location') {
      // ── Section 7 LOCATIVE : synthèse VLM + détail du calcul ──
      var LL7 = data.locatif || {};
      var _s7 = num(b.surfaceCarrez), _lH7 = num(LL7.loyerHC), _lM27 = _s7 ? (_lH7 / _s7) : null;
      // Fourchette VLM : basse -5 % / haute +10 % (usage CEE, à ajuster)
      var acmM2 = num(calc.acmM2 || 0);
      var loyRef = num(LL7.loyerM2Marche) || acmM2 || _lM27 || 0;
      var vlmM2 = loyRef;
      var vlmBas = _s7 && vlmM2 ? Math.round(vlmM2 * _s7 * 0.95 / 10) * 10 : 0;
      var vlmHaut = _s7 && vlmM2 ? Math.round(vlmM2 * _s7 * 1.10 / 10) * 10 : 0;
      var vlmRet = _lH7 || (_s7 && vlmM2 ? Math.round(vlmM2 * _s7 / 10) * 10 : 0);
      html += '<h1>7. Avis de valeur locative</h1>' +
        '<p>Au vu des loyers pratiqués localement, du cadre juridique applicable et des caractéristiques du bien, ' + esc(sig.societe) + ' estime la valeur locative de marché (VLM) du bien situé ' + (adresseComplete || '[adresse]') + '<b> au ' + (formatDateFR(data.metadata.date) || '[date]') + '</b> comme suit :</p>' +
        // Détail du calcul VLM
        '<h2>Détail du calcul</h2><table>' +
          '<tr><td class="lbl">Surface habitable retenue</td><td class="center">' + (_s7 ? _s7 + ' m²' : '—') + '</td></tr>' +
          '<tr><td class="lbl">Loyer marché médian (comparables ACM + carte des loyers)</td><td class="center">' + (loyRef ? loyRef.toFixed(2) + ' €/m²/mois' : '—') + '</td></tr>' +
          '<tr><td class="lbl">Loyer mensuel HC brut (surface × médiane)</td><td class="center">' + (_s7 && loyRef ? fmtE(Math.round(_s7 * loyRef)) : '—') + '</td></tr>' +
          '<tr><td class="lbl">Fourchette basse (–5 %)</td><td class="center">' + (vlmBas ? fmtE(vlmBas) : '—') + ' / mois</td></tr>' +
          '<tr><td class="lbl">Fourchette haute (+10 %)</td><td class="center">' + (vlmHaut ? fmtE(vlmHaut) : '—') + ' / mois</td></tr>' +
          (LL7.chargesRecup ? '<tr><td class="lbl">Charges récupérables (décret 87-713)</td><td class="center">' + fmtE(LL7.chargesRecup) + ' / mois</td></tr>' : '') +
        '</table>' +
        // Encart bleu — VALEUR LOCATIVE (pas vénale)
        '<table style="margin-top:12pt;"><tr><td class="synth-occ" style="width:100%;text-align:center;">' +
          '<div style="text-transform:uppercase;font-size:9px;opacity:.85;">Valeur locative de marché (VLM) — loyer HC</div>' +
          '<div class="v">' + (vlmRet ? fmtE(vlmRet) + ' / mois' : '—') + '</div>' +
          (vlmBas && vlmHaut && vlmBas !== vlmHaut ? '<div style="font-size:10pt;opacity:.9;">Fourchette : ' + fmtE(vlmBas) + ' – ' + fmtE(vlmHaut) + ' / mois</div>' : '') +
        '</td></tr></table>' +
        '<p style="margin-top:12px;"><b style="color:#1a3a6e;">Conclusion :</b> ' + conclusionTexte + '</p>';
    } else {
      html += '<h1>7. Avis de valeur</h1>' +
        '<p>Au vu de l\'ensemble des éléments analysés – caractéristiques intrinsèques du bien, ' + (occ ? "état d'occupation locative, " : '') + 'données du marché local' + (occ ? ' et capitalisation du revenu' : '') + ' –, ' + esc(sig.societe) + ' estime la valeur vénale du bien situé ' + (adresseComplete || '[adresse]') + ', <b>au ' + (formatDateFR(data.metadata.date) || '[date]') + '</b>, comme suit :</p>' +
        '<table><tr><td class="synth-occ" style="width:50%;"><div style="text-transform:uppercase;font-size:9px;opacity:.85;">Valeur ' + (occ ? "en l'état d'occupation" : 'vénale') + '</div><div class="v">' + ((calc.voccBas && calc.voccHaut) ? fmt(calc.voccBas) + ' – ' + fmt(calc.voccHaut) + ' €' : '—') + '</div></td>' +
        (occ ? '<td class="synth-libre" style="width:50%;"><div style="text-transform:uppercase;font-size:9px;color:#1a2233;">Valeur bien libre (référence marché)</div><div class="v">' + ((calc.vlBas && calc.vlMoy) ? fmt(calc.vlBas) + ' – ' + fmt(calc.vlMoy) + ' €' : '—') + '</div></td>' : '') +
        '</tr></table>' +
        '<p style="margin-top:12px;"><b style="color:#1a3a6e;">Conclusion :</b> ' + conclusionTexte + '</p>';
    }

    // ── Stratégie de prix, coût acquéreur, comparatif ancien / neuf (LOT F) — vente ──
    if (_nature !== 'location') {
      try { html += buildStrategieDocHTML(data); } catch (e) { /* jamais bloquer le doc */ }
    }

    html += '<h1>8. Réserves et limites de l\'avis</h1><div class="reserves">' +
      String(data.reserves || '').split('\n\n').map(function (p) { return '<p>' + esc(p) + '</p>'; }).join('') + '</div>';

    // ─── SIGNATURE — bloc identité complète + mentions légales ─────────────
    var _adrSoc = [sig.adresseSociete, sig.codePostal, sig.ville].filter(Boolean).join(' — ');
    var _contact = [sig.email, sig.telephone].filter(Boolean).join(' · ');
    var _legales = [
      sig.siret ? 'SIRET ' + sig.siret : '',
      sig.rcs ? sig.rcs : '',
      sig.carteProHoguet ? 'Carte pro : ' + sig.carteProHoguet : '',
    ].filter(Boolean).join(' · ');
    html += '<div class="signature">' +
      '<p style="font-style:italic;">Fait à ' + esc(data.metadata.lieuEtablissement || sig.ville || '') + (data.metadata.lieuDit ? ' (' + esc(data.metadata.lieuDit) + ')' : '') + ', le ' + formatDateFR(data.metadata.date) + '</p>' +
      '<p class="name">' + esc([sig.prenom, sig.nom].filter(Boolean).join(' ')) + '</p>' +
      '<p>' + esc(sig.fonction) + '</p>' +
      '<p style="color:#5c6470;">' + esc(sig.societe) + (_adrSoc ? ' – ' + esc(_adrSoc) : '') + '</p>' +
      (_contact ? '<p style="color:#5c6470;">' + esc(_contact) + '</p>' : '') +
      (_legales ? '<p style="color:#5c6470;font-size:8pt;">' + esc(_legales) + '</p>' : '') +
      ((sig.footerLibre || charte().coord.mentions) ? '<p style="color:#5c6470;font-size:8pt;font-style:italic;margin-top:6pt;">' + esc(sig.footerLibre || charte().coord.mentions) + '</p>' : '') +
      '</div>';

    // ── Pied de page OPTIMMO DOM + sources (LOT G) ─────────────────────────────
    var sources = (data.comparables || []).filter(function (c) { return c.lien; }).map(function (c) {
      var dm = (String(c.note || '').match(/(\d{4}-\d{2}-\d{2})/) || [])[1] || '';
      return { url: c.lien, date: dm };
    });
    var srcHtml = sources.length
      ? '<div style="margin-top:10pt;font-size:7.5pt;color:#5c6470;break-inside:avoid;page-break-inside:avoid;"><b>Sources (annonces relevées) :</b><br/>' +
        sources.map(function (s) { return esc(s.url) + (s.date ? ' — relevé le ' + esc(s.date) : ''); }).join('<br/>') + '</div>'
      : '';
    var _adrPied = [sig.adresseSociete, sig.codePostal, sig.ville].filter(Boolean).join(' — ');
    html += srcHtml +
      '<div style="margin-top:14pt;border-top:2pt solid ' + GOLD + ';padding-top:6pt;font-size:8pt;color:#5c6470;text-align:center;break-inside:avoid;page-break-inside:avoid;">' +
        '<b>' + esc(sig.societe || 'OPTIMMO DOM') + '</b>' + (_adrPied ? ' · ' + esc(_adrPied) : '') +
        ' · RCS 799 493 408' +
        (sig.carteProHoguet ? ' · Carte pro ' + esc(sig.carteProHoguet) : '') +
        '<br/>Avis de valeur — document d\'aide à la décision, ne constitue ni une expertise judiciaire ni un acte notarié.' +
      '</div>';

    return recolor(html, { secondaire: false }); // doré d'alerte conservé dans le corps
  }

  function buildWordDoc(data, calc) {
    // En-tête et feuille de style passés à la charte active ; le corps l'est par buildAvisDocHTML.
    return recolor('<!DOCTYPE html><html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40"><head><meta charset="utf-8"><title>Avis de valeur ' + esc(data.metadata.ref) + '</title>' +
      '<xml><w:WordDocument><w:View>Print</w:View><w:Zoom>100</w:Zoom></w:WordDocument></xml>' +
      '<style>@page{size:A4;margin:2cm;}body{font-family:Calibri,Arial,sans-serif;font-size:11pt;color:#000;line-height:1.4;}' +
      'h1{color:#1a3a6e;font-size:14pt;border-bottom:2pt solid #b8860b;padding-bottom:4pt;margin-top:20pt;}' +
      'h2{color:#1a3a6e;font-size:12pt;margin-top:14pt;}table{border-collapse:collapse;width:100%;margin:8pt 0;}' +
      'th{background:#1a3a6e;color:#fff;padding:6pt;text-align:left;font-size:10pt;}td{padding:6pt;border:.5pt solid #bfbfbf;font-size:10pt;vertical-align:top;}' +
      '.lbl{background:#eaf0f8;font-weight:bold;width:38%;}.center{text-align:center;}.bold{font-weight:bold;}' +
      '.title-block{background:#eaf0f8;border-top:3pt solid #1a3a6e;border-bottom:3pt solid #1a3a6e;padding:14pt;text-align:center;margin:12pt 0;}' +
      '.title-block .t1{color:#1a3a6e;font-size:24pt;font-weight:bold;}.title-block .t2{color:#1a3a6e;font-size:14pt;margin-top:6pt;}.title-block .t3{color:#5c6470;font-style:italic;font-size:10pt;margin-top:4pt;}' +
      '.synth-occ{background:#1a3a6e;color:#fff;padding:12pt;}.synth-occ .v{font-size:22pt;font-weight:bold;text-align:center;}' +
      '.synth-libre{background:#eaf0f8;padding:12pt;}.synth-libre .v{font-size:18pt;font-weight:bold;color:#1a3a6e;text-align:center;}' +
      '.header-bar{border-bottom:2pt solid #b8860b;padding-bottom:8pt;margin-bottom:16pt;}.header-bar .left{color:#1a3a6e;font-weight:bold;font-size:14pt;}' +
      '.atouts{background:#e8f5e9;padding:10pt;}.vigilance{background:#ffebee;padding:10pt;}.atouts .h{color:#198754;font-weight:bold;font-size:10pt;margin-bottom:6pt;}.vigilance .h{color:#b71c1c;font-weight:bold;font-size:10pt;margin-bottom:6pt;}' +
      '.signature{text-align:right;margin-top:24pt;}.signature .name{color:#1a3a6e;font-weight:bold;font-size:12pt;}.reserves p{font-size:9pt;color:#5c6470;}.gold-row{background:#b8860b;color:#fff;font-weight:bold;}</style></head><body>') +
      buildAvisDocHTML(data, calc) + '</body></html>';
  }

  // ── API publique ────────────────────────────────────────────
  // open(refOuNature) — accepte :
  //   - une ref d'avis existant (string commençant par 'FIDI-AV-')
  //   - une nature ('vente' | 'location') pour créer un nouvel avis typé
  //   - undefined : demande d'abord la nature (dialogue simple), puis ouvre
  // ── Accueil de l'avis : lien avec l'étude de marché et destinataire ─────────────────────────
  // Destinataire saisi dans l'étude : le champ de la barre de résultats (souvent rempli APRÈS l'analyse) fait foi.
  function destinataireEtude(inputs) {
    var c = document.getElementById('inputDestinataire');
    var v = c ? String(c.value || '').trim() : '';
    if (v) return v;
    var i = inputs || window.__fidiInputs;
    return i && i.destinataire ? String(i.destinataire).trim() : '';
  }
  // Reporte le destinataire de l'avis dans l'étude, pour que les deux documents portent le même nom.
  function poserDestinataireEtude(nom) {
    nom = String(nom || '').trim(); if (!nom) return;
    var c = document.getElementById('inputDestinataire');
    if (c && String(c.value || '').trim() !== nom) { c.value = nom; try { c.dispatchEvent(new Event('change', { bubbles: true })); } catch (e) {} }
    if (window.__fidiInputs) window.__fidiInputs.destinataire = nom;
  }
  // Un avis existe-t-il déjà pour l'étude affichée (en mémoire ou enregistré sur ce poste) ? Sans étude : le brouillon en cours.
  function avisExistePourEtude() {
    if (!window.__fidiData) return !!state.data;
    var cle = etudeKeyOf(window.__fidiData, window.__fidiInputs);
    if (state.data && state.data.__srcKey === cle) return true;
    var sref = stableRefForEtude(window.__fidiData, window.__fidiInputs);
    try { if (sref && localStorage.getItem(AVIS_PREFIX + sref)) return true; } catch (e) {}
    return false;
  }
  function clientConnu(nom) {
    var n = normNom(nom); if (!n) return null;
    var l = listClientsMerged() || [];
    for (var i = 0; i < l.length; i++) { var x = normNom(l[i].nom || l[i].label); if (x && x === n) return l[i]; }
    return null;
  }
  // Ce que l'avis reprend de l'étude affichée : [[libellé, valeur], …].
  function resumeEtude() {
    var f = window.__fidiData; if (!f) return [];
    var loc = f.localisation || {}, est = f.estimation || {}, i = window.__fidiInputs || {}, g = window.__fidiGpu || {}, pa = g.parcelle || {}, z = g.zone || {};
    var type = String(f.type_bien || i.typeBien || ''), surf = i.surface || f.surface;
    var eu = function (n) { return n > 0 ? fmt(Math.round(n)) + ' €' : ''; };
    return [
      ['Bien', [i.adresse || loc.label, loc.city && String(i.adresse || loc.label || '').indexOf(loc.city) < 0 ? loc.city : ''].filter(Boolean).join(' — ')],
      ['Type et surface', [type ? type.charAt(0).toUpperCase() + type.slice(1) : '', surf ? surf + ' m²' : ''].filter(Boolean).join(' · ')],
      ['Parcelle', pa.section ? [pa.section + ' ' + pa.numero, pa.contenance ? fmt(pa.contenance) + ' m² au cadastre' : ''].filter(Boolean).join(' · ') : ''],
      ['Zonage', z.libelle ? z.libelle + (z.libelong ? ' — ' + z.libelong : '') : ''],
      ['Prix médian', est.prix_m2 ? fmt(Math.round(est.prix_m2)) + ' €/m²' : ''],
      ['Estimation de l\'étude', est.valeur_med ? [eu(est.valeur_min), eu(est.valeur_med), eu(est.valeur_max)].filter(Boolean).join(' · ') : '']
    ].filter(function (x) { return x[1]; });
  }
  // mode 'creation' : nature + destinataire, puis l'avis est créé. mode 'destinataire' : avis déjà ouvert, on ne demande que le destinataire.
  function accueilAvis(nature, mode) {
    if (typeof bootstrap === 'undefined') { state._accueil = { nature: nature || 'vente' }; return open(nature || 'vente'); }
    var creation = mode !== 'destinataire';
    var racine = document.getElementById('avAccueilRoot');
    if (!racine) { racine = document.createElement('div'); racine.id = 'avAccueilRoot'; document.body.appendChild(racine); }
    var m = (state.data && state.data.metadata) || {};
    var nom = creation ? destinataireEtude() : (m.client || destinataireEtude());
    var connu = clientConnu(nom) || {};
    var typeDest = (state.data && state.data.strategie && state.data.strategie.destinataireType) || (String(connu.type || '').toLowerCase().indexOf('pro') >= 0 ? 'professionnel' : 'particulier');
    var resume = resumeEtude();
    var clients = (listClientsMerged() || []).slice(0, 200).map(function (c) { return '<option value="' + esc(c.nom || c.label || '') + '"></option>'; }).join('');
    racine.innerHTML =
      '<div class="modal fade" id="avAccueilModal" tabindex="-1" aria-labelledby="avAccueilTitre"><div class="modal-dialog modal-dialog-centered modal-dialog-scrollable"><div class="modal-content av-accueil">' +
      '<div class="modal-header"><h5 class="modal-title" id="avAccueilTitre">' + (creation ? 'Nouvel avis de valeur' : 'À qui est destiné cet avis ?') + '</h5>' +
        '<button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Fermer"></button></div>' +
      '<form class="modal-body" id="avAccueilForm" novalidate>' +
        (creation ? (resume.length
          ? '<div class="av-accueil-etude"><div class="av-accueil-k"><i class="bi bi-link-45deg"></i> Repris de l\'étude de marché</div><dl>' +
              resume.map(function (x) { return '<div><dt>' + esc(x[0]) + '</dt><dd>' + esc(x[1]) + '</dd></div>'; }).join('') +
            '</dl><p>Ces données, le cadastre, le zonage, les risques et les ventes comparables de l\'étude sont repris dans l\'avis. Vous pourrez tout corriger.</p></div>'
          : '<div class="av-accueil-etude av-accueil-sans"><div class="av-accueil-k"><i class="bi bi-info-circle"></i> Aucune étude de marché affichée</div><p>L\'avis sera créé vierge. Pour qu\'il reprenne le bien, le cadastre et le marché, lancez d\'abord l\'étude puis ouvrez l\'avis depuis ses résultats.</p></div>') +
          '<div class="av-accueil-k">Type d\'avis</div>' +
          '<div class="av-accueil-nature" role="radiogroup" aria-label="Type d\'avis">' +
            '<label><input type="radio" name="avAccNature" value="vente"' + (nature !== 'location' ? ' checked' : '') + '><span><i class="bi bi-house-check"></i><b>Vente</b><small>Valeur vénale du bien</small></span></label>' +
            '<label><input type="radio" name="avAccNature" value="location"' + (nature === 'location' ? ' checked' : '') + '><span><i class="bi bi-key"></i><b>Location</b><small>Valeur locative de marché</small></span></label>' +
          '</div>' : '') +
        (creation ? '<div class="av-accueil-k">Occupation du bien</div>' +
          '<select class="form-select" id="avAccStatut" aria-label="Occupation du bien"><option value="libre" selected>Libre</option><option value="occupe">Occupé (loué) — une décote d\'occupation s\'applique</option></select>' : '') +
        '<div class="av-accueil-k">Destinataire de l\'avis</div>' +
        '<label class="av-accueil-l" for="avAccNom">Nom du destinataire</label>' +
        '<input type="text" class="form-control" id="avAccNom" list="avAccClients" maxlength="120" autocomplete="off" placeholder="Nom et prénom, ou société" value="' + esc(nom) + '">' +
        '<datalist id="avAccClients">' + clients + '</datalist>' +
        '<div class="av-accueil-grille">' +
          '<div><label class="av-accueil-l" for="avAccType">Il s\'agit d\'un</label><select class="form-select" id="avAccType"><option value="particulier"' + (typeDest !== 'professionnel' ? ' selected' : '') + '>Particulier</option><option value="professionnel"' + (typeDest === 'professionnel' ? ' selected' : '') + '>Professionnel de l\'immobilier</option></select></div>' +
          '<div><label class="av-accueil-l" for="avAccTel">Téléphone</label><input type="tel" class="form-control" id="avAccTel" maxlength="30" value="' + esc(m.telephoneClient || connu.telephone || '') + '"></div>' +
        '</div>' +
        '<label class="av-accueil-l" for="avAccEmail">E-mail</label>' +
        '<input type="email" class="form-control" id="avAccEmail" maxlength="120" autocomplete="off" value="' + esc(m.emailClient || connu.email || '') + '">' +
        '<label class="av-accueil-sansdest"><input type="checkbox" id="avAccSans"> Pas de destinataire pour le moment</label>' +
        '<p class="av-accueil-note">Le même nom est reporté dans l\'étude de marché, pour que les deux documents concordent.</p>' +
        '<div class="av-accueil-erreur d-none" id="avAccErreur" role="alert"></div>' +
      '</form>' +
      '<div class="modal-footer"><button type="button" class="btn btn-light" data-bs-dismiss="modal">' + (creation ? 'Annuler' : 'Plus tard') + '</button>' +
        '<button type="submit" form="avAccueilForm" class="btn btn-primary" id="avAccValider">' + (creation ? '<i class="bi bi-file-earmark-plus me-1"></i>Créer l\'avis' : '<i class="bi bi-check2 me-1"></i>Enregistrer') + '</button></div>' +
      '</div></div></div>';
    var el = document.getElementById('avAccueilModal');
    var val = function (id) { var e = document.getElementById(id); return e ? String(e.value || '').trim() : ''; };
    // Un client déjà connu : ses coordonnées se remplissent seules.
    document.getElementById('avAccNom').addEventListener('change', function () {
      var c = clientConnu(this.value); if (!c) return;
      if (c.email && !val('avAccEmail')) document.getElementById('avAccEmail').value = c.email;
      if (c.telephone && !val('avAccTel')) document.getElementById('avAccTel').value = c.telephone;
      if (c.type) document.getElementById('avAccType').value = String(c.type).toLowerCase().indexOf('pro') >= 0 ? 'professionnel' : 'particulier';
    });
    document.getElementById('avAccSans').addEventListener('change', function () {
      ['avAccNom', 'avAccType', 'avAccTel', 'avAccEmail'].forEach(function (id) { document.getElementById(id).disabled = !!document.getElementById('avAccSans').checked; });
    });
    document.getElementById('avAccueilForm').addEventListener('submit', function (e) {
      e.preventDefault();
      var sans = document.getElementById('avAccSans').checked, nomSaisi = sans ? '' : val('avAccNom'), mail = sans ? '' : val('avAccEmail');
      var err = document.getElementById('avAccErreur');
      var refuser = function (t, id) { err.textContent = t; err.classList.remove('d-none'); var c = document.getElementById(id); if (c) c.focus(); };
      if (!sans && nomSaisi.length < 2) return refuser('Indiquez le nom du destinataire, ou cochez « Pas de destinataire pour le moment ».', 'avAccNom');
      if (mail && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(mail)) return refuser('Adresse e-mail invalide.', 'avAccEmail');
      var choix = { nature: creation ? ((document.querySelector('input[name="avAccNature"]:checked') || {}).value || 'vente') : null,
                    statut: creation ? (val('avAccStatut') || 'libre') : null,
                    client: nomSaisi, type: val('avAccType') || 'particulier', email: mail, telephone: sans ? '' : val('avAccTel'), sans: sans };
      var inst = bootstrap.Modal.getInstance(el); if (inst) inst.hide();
      if (creation) { if (choix.client) poserDestinataireEtude(choix.client); state._accueil = choix; open(choix.nature); }
      else { appliquerAccueil(choix); try { showSection(state.section); avisAutoSaveNow(); } catch (x) {} toast(choix.client ? 'Destinataire enregistré' : 'Avis sans destinataire'); }
    });
    el.addEventListener('hidden.bs.modal', function () { el.remove(); });
    el.addEventListener('shown.bs.modal', function () { var c = document.getElementById('avAccNom'); if (c && !c.value && !estMobile()) c.focus(); });
    if (typeof window.fidiStackModal === 'function') window.fidiStackModal(el);
    new bootstrap.Modal(el).show();
  }
  // Reporte le choix de l'accueil dans l'avis ouvert (et dans l'étude).
  function appliquerAccueil(a) {
    var d = state.data; if (!d || !a) return;
    d.metadata = d.metadata || {}; d.strategie = d.strategie || {};
    if (a.statut === 'libre' || a.statut === 'occupe') { d.bien = d.bien || {}; d.bien.statut = a.statut; }
    d.metadata.sansDestinataire = !!a.sans;
    if (a.sans) return;
    if (a.client) { d.metadata.client = a.client; poserDestinataireEtude(a.client); }
    var c = clientConnu(a.client) || {};
    if (a.email) d.metadata.emailClient = a.email; else if (!d.metadata.emailClient && c.email) d.metadata.emailClient = c.email;
    if (a.telephone) d.metadata.telephoneClient = a.telephone; else if (!d.metadata.telephoneClient && c.telephone) d.metadata.telephoneClient = c.telephone;
    if (!d.metadata.adresseClient && c.adresse) d.metadata.adresseClient = c.adresse;
    d.strategie.destinataireType = a.type === 'professionnel' ? 'professionnel' : 'particulier';
  }
  // Avis déjà existant : même destinataire que l'étude, dans les deux sens. Renvoie true s'il faut le demander.
  function synchroniserDestinataire(memeEtude) {
    var d = state.data; if (!d) return false;
    d.metadata = d.metadata || {};
    var avis = String(d.metadata.client || '').trim(), etude = memeEtude ? destinataireEtude() : '';
    if (!avis && etude) {
      d.metadata.client = etude;
      var c = clientConnu(etude) || {};
      if (!d.metadata.emailClient && c.email) d.metadata.emailClient = c.email;
      if (!d.metadata.telephoneClient && c.telephone) d.metadata.telephoneClient = c.telephone;
      if (!d.metadata.adresseClient && c.adresse) d.metadata.adresseClient = c.adresse;
      return false;
    }
    if (avis && memeEtude && !etude) poserDestinataireEtude(avis);
    return !avis && !d.metadata.sansDestinataire;
  }

  function open(refOuNature) {
    if (typeof bootstrap === 'undefined') { alert('Bootstrap non chargé.'); return; }
    if (!state.built) buildModal();

    var arg = refOuNature;
    var natureDemande = null;
    var refDemande = null;
    if (arg === 'vente' || arg === 'location') natureDemande = arg;
    else if (typeof arg === 'string' && arg) refDemande = arg;

    // Ouverture d'un avis mémorisé
    if (refDemande) {
      try { var raw = localStorage.getItem(AVIS_PREFIX + refDemande); if (raw) { state.data = ensureExpertBlock(JSON.parse(raw)); state.data.__saved = true; state.section = 'metadata'; } }
      catch (e) { toast('Erreur de chargement', true); }
      var lib = document.getElementById('avisLibModal');
      if (lib && bootstrap.Modal.getInstance(lib)) bootstrap.Modal.getInstance(lib).hide();
    }

    // Création d'un avis : écran d'accueil (ce qui est repris de l'étude, vente ou location, destinataire).
    // Il remplace l'ancienne question « tapez 1 ou 2 ». Un avis qui existe déjà pour cette étude s'ouvre directement.
    var accueil = state._accueil || null; state._accueil = null;
    if (!refDemande && !accueil && !avisExistePourEtude()) { accueilAvis(natureDemande || 'vente', 'creation'); return; }
    if (accueil && accueil.nature) natureDemande = accueil.nature;

    // Re-préremplissage si une étude est chargée et que le brouillon courant provient
    // d'une AUTRE étude (corrige type/surface/immeuble/destinataire périmés au réouverture).
    var freshKey = window.__fidiData ? etudeKeyOf(window.__fidiData, window.__fidiInputs) : '';

    // Venue depuis une AUTRE étude que celle de l'avis en mémoire : l'avis en mémoire est
    // enregistré puis fermé, pour que l'avis de l'étude affichée s'ouvre déjà pré-rempli
    // (rechargé s'il existe, créé depuis l'étude sinon). Sans cela, l'ancien avis restait
    // affiché et il fallait cliquer « Pré-remplir ».
    if (!refDemande && freshKey && state.data && state.data.__srcKey !== freshKey) {
      try { avisAutoSaveNow(); enregistrerEnLigne(); } catch (e) {}
      state.data = null;
    }

    // UN SEUL avis par étude : au 1er open (pas de brouillon, pas de ref explicite), on recharge
    // l'avis à la RÉFÉRENCE STABLE de l'étude (toutes les données saisies + comparables importés).
    // Migration : si pas encore d'avis « stable » mais un ancien avis numéroté existe pour cette
    // étude, on le récupère et on le ré-enregistre sous la ref stable (données préservées).
    if (!state.data && !refDemande && window.__fidiData) {
      var sref = stableRefForEtude(window.__fidiData, window.__fidiInputs);
      var loaded = null;
      if (sref) { try { var raw0 = localStorage.getItem(AVIS_PREFIX + sref); if (raw0) loaded = JSON.parse(raw0); } catch (e) {} }
      if (!loaded) {
        var old = findLatestAvisForEtude(freshKey, natureDemande);   // ancien avis numéroté de cette étude
        if (old) {
          loaded = old.data;
          if (sref) {
            loaded.metadata = loaded.metadata || {};
            loaded.metadata.ref = sref;
            // Ré-enregistre sous la ref stable et retire l'ancien numéroté (un seul enregistrement).
            try { localStorage.setItem(AVIS_PREFIX + sref, JSON.stringify(loaded)); localStorage.removeItem(AVIS_PREFIX + old.ref); localStorage.setItem('fidi:avis:last', sref); } catch (e) {}
          }
        }
      }
      if (loaded) {
        state.data = ensureExpertBlock(loaded);
        state.data.__saved = true;
        state.section = 'metadata';
        refDemande = state.data.metadata.ref;   // marque comme chargé → évite le prefill destructif
        toast('Avis rechargé : ' + refAff(state.data.metadata.ref, state.data.metadata.auteur));
      } else if (sref) {
        // Pas trouvé en local : l'avis existe peut-être dans le CLOUD (autre poste / stockage
        // effacé). On programme un repli cloud et on BLOQUE autosave + sauvegarde d'ici là,
        // pour qu'un avis vierge n'écrase pas la version cloud (même référence stable).
        state._pendingCloudRef = sref;
        state._cloudReloadPending = true;
      }
    }

    var stale = state.data && !state.data.__saved && freshKey && state.data.__srcKey !== freshKey;
    if (!state.data || (stale && !refDemande)) {
      state.data = window.__fidiData ? buildPrefillFromEtude(window.__fidiData, window.__fidiInputs) : buildPrefillFromEtude(null, null);
      state.data = ensureExpertBlock(state.data);
      state.section = 'metadata';
    }
    // Applique la nature demandée sur avis nouveau ou existant (change de type)
    if (natureDemande) {
      state.data.metadata = state.data.metadata || {};
      state.data.metadata.nature = natureDemande;
      applyDefaultsForNature(natureDemande);
    }
    // RESYNC ÉTUDE : à chaque ouverture (y compris avis sauvegardé rechargé), on réassigne les
    // champs à badge « étude » (localisation & risques, cadastre, droits à bâtir, zonage) depuis
    // l'étude de marché courante, pour qu'ils ne restent jamais vides/périmés.
    // Ne resynchronise la géo/cadastre de l'ÉTUDE courante que si l'avis lui appartient
    // (ou avis neuf prérempli). Sinon un avis rouvert depuis le cloud / une autre étude
    // se ferait écraser sa localisation/cadastre par l'étude chargée (données faussées).
    var _sameEtude = state.data && state.data.__srcKey && state.data.__srcKey === freshKey;
    if (window.__fidiData && (!refDemande || _sameEtude)) {
      try { injectEtudeGeoCadastre(state.data, window.__fidiData, window.__fidiInputs); } catch (e) {}
      // Avis déjà créé : les cellules encore vides sont complétées avec le travail fait dans l'étude (rien de saisi n'est remplacé).
      try {
        var _n = completerDepuisEtude(state.data, buildPrefillFromEtude(window.__fidiData, window.__fidiInputs));
        if (_n) { state._completees = _n; scheduleAvisAutoSave(); }
      } catch (e) {}
    }
    // Destinataire : celui de l'accueil, sinon concordance avec l'étude (dans les deux sens).
    var demanderDestinataire = false;
    try { if (accueil) appliquerAccueil(accueil); else demanderDestinataire = synchroniserDestinataire(!refDemande || _sameEtude); } catch (e) {}
    refreshSavedSelect();
    state._crmRefreshed = false; // ré-autorise un refresh CRM à chaque ouverture de modale
    // Refresh header (toggle vente/loc) : rebuild rapide de la modale si nature a changé
    if (natureDemande) buildModal();
    // Rendu protégé : un avis ancien aux données partielles s'ouvre quand même (dégradé)
    // au lieu d'échouer silencieusement (« l'avis ne s'ouvre pas »).
    try { showSection(state.section); }
    catch (e) { try { console.error('[avis] rendu partiel :', e); } catch (_) {} toast('Avis ouvert (données partielles)', true); }
    state.modal.show();
    if (state._completees) { var _nc = state._completees; state._completees = 0; setTimeout(function () { toast(_nc + ' cellule' + (_nc > 1 ? 's' : '') + ' vide' + (_nc > 1 ? 's' : '') + ' complétée' + (_nc > 1 ? 's' : '') + ' depuis l\'étude — vos saisies sont conservées'); }, 900); }
    // Ancien avis : le prix de cession qui reprenait par erreur l'estimation de l'étude a été retiré — on le dit.
    try { if (state.data.bien && state.data.bien._prixRetire) { delete state.data.bien._prixRetire; toast('Prix de cession retiré : il reprenait l\'estimation de l\'étude. Saisissez-le s\'il existe.'); } } catch (e) {}
    // Avis déjà créé mais sans destinataire : on le demande tout de suite (une fois ; « sans destinataire » est mémorisé).
    if (demanderDestinataire) setTimeout(function () { accueilAvis(natureCourante(), 'destinataire'); }, 350);
    try { if (typeof window.fidiRefreshAvisVersion === 'function') window.fidiRefreshAvisVersion(); } catch (e) {}
    // Repli cloud : si l'avis de cette étude n'était pas en local, on tente de le récupérer
    // dans Notion (évite d'afficher un avis vierge et d'écraser la version cloud).
    if (state._pendingCloudRef) { var _pr = state._pendingCloudRef; state._pendingCloudRef = null; cloudReloadByRef(_pr); }
    else verifierCopieEnLigne();
  }

  // À l'ouverture d'un avis présent sur ce poste : si la copie en ligne diffère et qu'elle est
  // plus récente (avis modifié depuis un autre poste), propose de la charger. Si c'est la copie
  // de ce poste qui n'a pas encore été envoyée, l'envoie.
  function verifierCopieEnLigne() {
    var AD = window.AvisDossiers;
    if (!AD || !state.data) return;
    var ref = (state.data.metadata && state.data.metadata.ref || '').trim();
    if (!ref || !localStorage.getItem(AVIS_PREFIX + ref)) return;
    _avisEnLigne = { etat: '' }; _avisLocalA = null; afficherEtatEnregistrement();
    var local = state.data;
    Promise.all([AD.resume(ref), AD.empreinte(local)]).then(function (res) {
      var r = res[0], h = res[1];
      if (state.data !== local) return;
      if (r.code === 404) { enregistrerEnLigne(); return; }           // jamais envoyé : on l'envoie
      if (!r.ok || !h || !r.empreinte) return;
      if (r.empreinte === h) { _avisEnLigne = { etat: 'ok', quand: new Date(r.maj) }; afficherEtatEnregistrement(); return; }
      var sync = AD.lireSync(ref);
      // Envoi resté en attente sur ce poste, ou copie en ligne non postérieure à notre dernier envoi :
      // c'est ce poste qui est en avance.
      if (sync.attente || (sync.enLigne && r.maj && r.maj <= sync.enLigne)) { enregistrerEnLigne(); return; }
      var quand = r.maj ? new Date(r.maj).toLocaleString('fr-FR') : '';
      if (!confirm('Une version plus récente de cet avis est enregistrée en ligne' + (quand ? ' (' + quand + ')' : '') +
        ', sans doute depuis un autre poste.\n\nOK : charger la version en ligne.\nAnnuler : garder celle de ce poste (elle remplacera la version en ligne au prochain enregistrement).')) {
        AD.ecrireSync(ref, { attente: true });
        return;
      }
      AD.lire(ref).then(function (j) {
        if (!j.ok || !j.data || state.data !== local) { toast('Chargement en ligne impossible', true); return; }
        avisPushHistory(ref); // la copie de ce poste reste dans l'historique local
        state.data = ensureExpertBlock(j.data);
        state.data.__saved = true;
        try { localStorage.setItem(AVIS_PREFIX + ref, JSON.stringify(state.data)); } catch (e) {}
        AD.ecrireSync(ref, { attente: false, enLigne: j.maj });
        try { showSection(state.section || 'metadata'); } catch (e) {}
        _avisEnLigne = { etat: 'ok', quand: new Date(j.maj) }; afficherEtatEnregistrement();
        toast('Version en ligne chargée');
      });
    });
  }

  // ── Accès pour la fenêtre « Mes avis & versions » (avis-dossiers.js) ────────────────────
  function lireLocal(ref) {
    try { var raw = localStorage.getItem(AVIS_PREFIX + ref); return raw ? JSON.parse(raw) : null; } catch (e) { return null; }
  }
  function supprimerLocal(ref) {
    try { localStorage.removeItem(AVIS_PREFIX + ref); localStorage.removeItem(histKey(ref)); } catch (e) {}
    refreshSavedSelect();
  }
  // Ouvre dans l'éditeur un avis fourni (version de travail d'un autre poste, ou version reprise).
  // opts.modifie : contenu différent de l'enregistrement courant → à enregistrer par l'utilisateur.
  // Avis rouvert (« Mes avis & versions », copie en ligne) alors que SON étude est à l'écran : mêmes reprises qu'à l'ouverture depuis l'étude —
  // champs suivis (cadastre, risques…) puis cellules vides complétées. Une autre étude à l'écran, ou aucune : rien n'est touché.
  function completerSiMemeEtude(data) {
    if (!data || !window.__fidiData) return 0;
    var cle = ''; try { cle = etudeKeyOf(window.__fidiData, window.__fidiInputs); } catch (e) {}
    if (!cle || !data.__srcKey || data.__srcKey !== cle) return 0;
    try { injectEtudeGeoCadastre(data, window.__fidiData, window.__fidiInputs); } catch (e) {}
    var n = 0; try { n = completerDepuisEtude(data, buildPrefillFromEtude(window.__fidiData, window.__fidiInputs)); } catch (e) {}
    return n;
  }
  function messageCompletees(n) { return n + ' cellule' + (n > 1 ? 's' : '') + ' vide' + (n > 1 ? 's' : '') + ' complétée' + (n > 1 ? 's' : '') + ' depuis l\'étude — vos saisies sont conservées'; }
  function chargerAvis(data, opts) {
    opts = opts || {};
    if (!data || !data.metadata) { toast('Avis illisible', true); return; }
    if (!state.built) buildModal();
    var ref = (data.metadata.ref || '').trim();
    try { var cur = (state.data && state.data.metadata && state.data.metadata.ref || '').trim(); if (cur && cur === ref) avisPushHistory(cur); } catch (e) {}
    state.data = ensureExpertBlock(JSON.parse(JSON.stringify(data)));
    state.data.__saved = true;
    state.section = 'metadata';
    var completees = opts.completer ? completerSiMemeEtude(state.data) : 0;
    if (ref) { try { localStorage.setItem(AVIS_PREFIX + ref, JSON.stringify(state.data)); localStorage.setItem('fidi:avis:last', ref); } catch (e) {} }
    refreshSavedSelect();
    // L'en-tête suit la nature (vente / location) de l'avis chargé, sans reconstruire la fenêtre.
    try {
      var nat = natureCourante();
      Array.prototype.forEach.call(document.querySelectorAll('#avisModal [data-avnature]'), function (b) {
        var on = b.dataset.avnature === nat;
        b.classList.toggle('btn-warning', on); b.classList.toggle('btn-outline-warning', !on);
      });
      renderTabs();
    } catch (e) {}
    try { showSection('metadata'); } catch (e) { toast('Avis ouvert (données partielles)', true); }
    state.modal.show();
    _avisLocalA = null; _avisEnLigne = { etat: '' }; afficherEtatEnregistrement();
    if (opts.modifie) {
      if (window.FidiGuard) { window.FidiGuard.setDirty(); window.FidiGuard.saveHandler = fidiAvisGuardSave; }
      if (window.AvisDossiers && ref) window.AvisDossiers.ecrireSync(ref, { attente: true });
    } else verifierCopieEnLigne();
    if (completees) { scheduleAvisAutoSave(); if (window.FidiGuard) { window.FidiGuard.setDirty(); window.FidiGuard.saveHandler = fidiAvisGuardSave; } }
    if (opts.message) toast(opts.message + (completees ? ' — ' + messageCompletees(completees) : ''));
  }

  // Récupère un avis dans le cloud par sa référence (repli quand le local est absent).
  function cloudReloadByRef(ref) {
    toast('Recherche de l\'avis en ligne…');
    // D'abord l'enregistrement en ligne du compte (complet), sinon l'ancienne copie Notion.
    var enLigne = window.AvisDossiers ? window.AvisDossiers.lire(ref) : Promise.resolve({ ok: false });
    enLigne.then(function (r) {
      if (r && r.ok && r.data) return r;
      return fetch('/api/notion-get?kind=avis&ref=' + encodeURIComponent(ref), { credentials: 'same-origin' })
        .then(function (x) { return x.ok ? x.json() : null; });
    })
      .then(function (j) {
        state._cloudReloadPending = false;
        if (j && j.data) {
          state.data = ensureExpertBlock(j.data);
          state.data.__saved = true;
          try { localStorage.setItem(AVIS_PREFIX + ref, JSON.stringify(state.data)); localStorage.setItem('fidi:avis:last', ref); } catch (e) {}
          if (window.__fidiData) { try { injectEtudeGeoCadastre(state.data, window.__fidiData, window.__fidiInputs); } catch (e) {} }
          var nc = completerSiMemeEtude(state.data);
          if (nc) { try { localStorage.setItem(AVIS_PREFIX + ref, JSON.stringify(state.data)); } catch (e) {} scheduleAvisAutoSave(); }
          refreshSavedSelect();
          try { showSection(state.section || 'metadata'); } catch (e) {}
          toast('☁️ Avis récupéré depuis le cloud : ' + ref + (nc ? ' — ' + messageCompletees(nc) : ''));
        }
        // sinon : pas dans le cloud → l'avis vierge reste (nouvel avis pour cette étude)
      })
      .catch(function () { state._cloudReloadPending = false; });
  }

  // Affiche la version/date de build dans l'en-tête de l'avis (parité avec l'étude).
  window.fidiRefreshAvisVersion = function () {
    var el = document.getElementById('avisVersionBadge');
    if (!el) return;
    var v = window.__fidiVersion;
    if (!v || !v.version) { el.textContent = ''; return; }
    var d = v.build_date ? new Date(v.build_date) : null;
    var ds = (d && !isNaN(d)) ? d.toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' }) : '';
    el.innerHTML = '<i class="bi bi-tag me-1"></i>v' + v.version + (ds ? ' · ' + ds : '');
    el.title = v.build_label || '';
  };

  // Dialogue léger : Vente ou Location ?
  // Applique les paramètres par défaut adaptés à la nature (Phase 5 directive Qwen)
  function applyDefaultsForNature(nat) {
    var d = state.data;
    // Suggestion automatique du taux de capi selon région + secteur (CP + état)
    var suggCapi = suggestTauxCapi(d.bien || {});
    if (nat === 'location') {
      // Valeurs par défaut avis LOCATIF
      d.calcul = d.calcul || {};
      d.calcul.tauxCapi = d.calcul.tauxCapi || suggCapi.taux;
      d.calcul.tauxCapiRationale = suggCapi.rationale;
      d.locatif = d.locatif || defaultData().locatif;
      // Bail vide par défaut, IRL cadre standard
      d.locatif.typeBail = d.locatif.typeBail || 'vide';
      d.locatif.dureeBail = d.locatif.dureeBail || 36;
      d.locatif.depotGarantie = d.locatif.depotGarantie || (num(d.locatif.loyerHC) || '');
      d.locatif.tauxCapitalisation = d.locatif.tauxCapitalisation || suggCapi.taux;
      d.locatif.tauxCapiRationale = suggCapi.rationale;
      d.locatif.tauxCapiRegion = suggCapi.regionLabel;
      d.locatif.tauxCapiTier = suggCapi.tierLabel;
      // Sépare DVF (ventes €/m²) et DHUP (loyers €/m²/mois) : les DVF n'ont pas leur place
      // dans « sources de loyers pratiqués ». On les déplace dans marche.sourcesDvf pour
      // le contrôle par capitalisation (méthode inverse), pas pour la comparaison locative.
      d.marche = d.marche || {};
      var srcs = Array.isArray(d.marche.sources) ? d.marche.sources : [];
      var dvfSrcs = srcs.filter(function (s) { return /^DVF/i.test(s.nom || ''); });
      var loyerSrcs = srcs.filter(function (s) { return !/^DVF/i.test(s.nom || ''); });
      d.marche.sources = loyerSrcs;
      d.marche.sourcesDvf = (d.marche.sourcesDvf && d.marche.sourcesDvf.length) ? d.marche.sourcesDvf : dvfSrcs;
      // GARDE-FOU : marche.moyenne* contient des PRIX VENTE €/m² issus de l'étude.
      // En location, ces valeurs (>200 €/m²) ne sont PAS des loyers €/m²/mois — les wipe
      // pour éviter que factRemplirLoyersDHUP/PDF section 5 les affiche comme loyer.
      if (num(d.marche.moyenneMoyen) >= 200) {
        d.marche.moyenneMoyenVente = d.marche.moyenneMoyen; // conservé pour capi
        d.marche.moyenneBasVente = d.marche.moyenneBas;
        d.marche.moyenneHautVente = d.marche.moyenneHaut;
        d.marche.moyenneMoyen = ''; d.marche.moyenneBas = ''; d.marche.moyenneHaut = '';
      }
      // Idem loyerM2Marche : si > 200 c'est du prix vente, pas un loyer
      if (num(d.locatif.loyerM2Marche) >= 200) d.locatif.loyerM2Marche = '';
      if (num(d.locatif.loyerHC) >= 50000) d.locatif.loyerHC = ''; // > 50k€/mois = vraisemblablement prix vente saisi par erreur
    } else {
      // Valeurs par défaut avis VENTE (déjà en place, on garantit)
      d.calcul = d.calcul || {};
      d.calcul.tauxCapi = d.calcul.tauxCapi || suggCapi.taux;
      d.calcul.tauxCapiRationale = suggCapi.rationale;
      d.calcul.decoteOccupation = d.calcul.decoteOccupation != null ? d.calcul.decoteOccupation : 10;
    }
  }

  window.AvisValeur = { open: open, openLibrary: openLibrary, listAvis: avisList, cloud: doCloud, cloudOpen: cloudOpen, cloudDelete: cloudDelete, histRestore: histRestore, partager: doPartager, facturer: doFacturer, _compute: compute, _prefill: buildPrefillFromEtude,
    // Pour les tests (tests/avis-synthese.test.mjs)
    _defaut: function () { return ensureExpertBlock(defaultData()); }, _donnees: function () { return state.data; }, _synthese: syntheseFinale, _contraintes: contraintesAvis, _contraintesTexte: contraintesTexte, _strategie: strategieCalc,
    _comparatif: comparatifAncienNeuf, _lecture: lectureComparables, _remarques: remarquesComparables,
    _veilleLiens: veilleLiens, _veilleVersComparable: veilleVersComparable,
    // Pour tests/avis-etude.test.mjs
    _completer: completerDepuisEtude, _completerSiMemeEtude: completerSiMemeEtude, _poserAuto: poserAuto, _abattement: abattementTerrain, _v2: buildV2Input,
    // Pour avis-dossiers.js (fenêtre « Mes avis & versions »)
    lireLocal: lireLocal, supprimerLocal: supprimerLocal, charger: chargerAvis, resume: resumeAvis,
    documentHTML: function (d) { var x = ensureExpertBlock(JSON.parse(JSON.stringify(d))); return buildAvisDocHTML(x, compute(x)); },
    imprimerDonnees: function (d) {
      var x = ensureExpertBlock(JSON.parse(JSON.stringify(d)));
      var ref = (x.metadata && x.metadata.ref) || 'avis';
      var go = function () { imprimerDocument(x, ['Avis_de_valeur', (x.metadata && x.metadata.client) || '', ref].filter(Boolean).join('_').replace(/[^a-zA-Z0-9]+/g, '_').slice(0, 90)); };
      // Même règle de crédit que l'impression de l'avis courant (ré-édition du même document : gratuite).
      var docV = avisDoc(x);
      if (window.Compte) window.Compte.consume(docV.kind, docV.ref, docV.cle).then(function (ok) { if (ok) go(); }); else go();
    } };
})();
