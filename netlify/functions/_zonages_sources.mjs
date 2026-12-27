// Catalogue des sources du contrôle des zonages réglementaires (archéologie, 50 pas géométriques, forêt publique, zone agricole).
// DONNÉES SEULEMENT : aucune logique ici (elle est dans _zonages.mjs). Origine : expertise de l'application « Implantation &
// Faisabilité » (dépôt REA, apps/implantation-faisabilite/donnees/sources.json), revérifiée par appels réels le 11 décembre 2026.
// À reprendre quand ce catalogue d'origine évolue : couches et adresses des plateformes régionales changent.

export const VERIFIE_LE = "2026-12-11";

// Territoires couverts. projection : EPSG des plateformes régionales ; zone : fuseau UTM correspondant.
export const TERRITOIRES = {
  "972": { nom: "Martinique", projection: 5490, zone: 20 },
  "971": { nom: "Guadeloupe", projection: 5490, zone: 20 },
  "973": { nom: "Guyane", projection: 2972, zone: 22 },
  "978": { nom: "Saint-Martin", projection: 5490, zone: 20 },
};

export const SERVICES = {
  ign: { nom: "Géoplateforme IGN", url: "https://data.geopf.fr/wfs/ows", type: "wfs2" },
  karugeo: { nom: "Karugeo (Guadeloupe)", url: "https://datacarto.karugeo.fr/wfs", type: "wfs11" },
  geoguyane: { nom: "GéoGuyane", url: "https://datacarto.geoguyane.fr/wfs", type: "wfs11" },
  karugeo_zppa: { nom: "Karugeo — DAC Guadeloupe", url: "https://catalogue.karugeo.fr/api/data/6e330e02-07d5-4ded-8981-3d3374e23ded?srs=EPSG:4326", type: "fichier" },
};

// Couches par zonage. territoires : où la couche s'applique.
export const COUCHES = {
  foret_ign: { zonage: "foret", service: "ign", couche: "ONF.FORETS_PUBLIQUES:ONF_FORETS_PUBLIQUES", territoires: ["972", "971", "973", "978"], champs: { nom: "llib_frt", domaniale: "cdom_frt" } },
  foret_karugeo: { zonage: "foret", service: "karugeo", couche: "forets_regimeforestier", territoires: ["971"], champs: { nom: "lib_frt" } },
  foret_guyane: { zonage: "foret", service: "geoguyane", couche: "dfp_onf", territoires: ["973"], champs: { nom: "nom" } },
  pas_karugeo: { zonage: "pas", service: "karugeo", couche: "cinquantepasgeometriques", territoires: ["971"], champs: { type: "type_de_zone_01", gestion: "gestion", code: "code_zone" } },
  littoral_ign: { zonage: "pas", service: "ign", couche: "BDTOPO_V3:limite_terre_mer", territoires: ["972", "971", "973", "978"], champs: {} },
  zppa_karugeo: { zonage: "archeo", service: "karugeo_zppa", couche: "", territoires: ["971", "978"], champs: { objet: "prot_objet" } },
  zppa_remire: { zonage: "archeo", service: "geoguyane", couche: "l_zppa2019_s_97302", territoires: ["973"], champs: { nom: "nom", commune: "commune", seuil: "seuil_m2" } },
  agri_plu: { zonage: "agricole", service: "ign", couche: "wfs_du:zone_urba", territoires: ["972", "971", "973"], champs: { type: "typezone", libelle: "libelle", libelong: "libelong" } },
  agri_rpg: { zonage: "agricole", service: "ign", couche: "RPG.LATEST:parcelles_graphiques", territoires: ["972", "971", "973", "978"], champs: { culture: "code_cultu", surface: "surf_parc" } },
  agri_guyane: { zonage: "agricole", service: "geoguyane", couche: "l_zones_a_vocation_agricoles", territoires: ["973"], champs: { commune: "commune", zone: "zoneurba" } },
};

export const LARGEUR_50_PAS_M = 81.2; // bande calculée depuis la limite terre-mer, quand il n'existe pas de délimitation officielle en ligne
export const MARGE_RECHERCHE_M = 150;

// Archéologie : arrêtés préfectoraux par commune (code INSEE). carte : "numerique" (couche interrogeable) ou "pdf" (à lire).
// fichier : le PDF publié par la DAC — l'arrêté suivi de ses cartes.
export const ARCHEO = {
  "972": {
    page: "https://www.culture.gouv.fr/regions/dac-martinique/disciplines-et-secteurs/archeologie/protection-et-conservation/zonages-archeologiques",
    autorite: "DAC Martinique",
    sans_arrete: "Aucun arrêté de zonage archéologique publié par la DAC pour cette commune : droit commun (code du patrimoine, art. R.523-4). À confirmer auprès de la DAC.",
    communes: {
      "97225": { nom: "Saint-Pierre", arrete: "n° 08-01981 du 20 juin 2008", regle: "18 zones ; toutes les demandes situées dans les zones, sans seuil", carte: "pdf", fichier: "https://www.culture.gouv.fr/mc/content/download/99676/file/Arrete%20zonage%20Saint-Pierre.pdf?inLanguage=fre-FR&version=1" },
      "97231": { nom: "Les Trois-Îlets", arrete: "n° 2014183-0008 du 2 juillet 2014", regle: "zone A : toutes demandes ; zone B : terrain de plus de 3 000 m²", carte: "pdf", fichier: "https://www.culture.gouv.fr/mc/content/download/99677/file/Arr%C3%AAt%C3%A9%20zonage%20Trois-Ilets.pdf?inLanguage=fre-FR&version=1" },
      "97209": { nom: "Fort-de-France", arrete: "n° 2015-97209-ZPPA du 16 décembre 2015", regle: "zone A : toutes demandes ; zone B : plus de 1 000 m²", carte: "pdf", fichier: "https://www.culture.gouv.fr/mc/content/download/131870/file/Arr%C3%AAt%C3%A9%20ZPPA%20FortdeFrance.pdf?inLanguage=fre-FR&version=4" },
      "97234": { nom: "Bellefontaine", arrete: "n° 2016-97234-ZPPA du 8 septembre 2016", regle: "16 zones ; tous projets, quelles que soient la surface et la profondeur", carte: "pdf", fichier: "https://www.culture.gouv.fr/mc/content/download/148163/file/Arrete%20zonage%20Bellefontaine.pdf?inLanguage=fre-FR&version=1" },
      "97202": { nom: "Les Anses-d'Arlet", arrete: "n° 2017-97202-ZPPA du 12 juillet 2017", regle: "zones ; tous projets, quelles que soient la surface et la profondeur", carte: "pdf", fichier: "https://www.culture.gouv.fr/mc/content/download/167358/file/Arr%C3%AAt%C3%A9%20n%C2%B0%202017-97202%20ZPPA%20Anses%20d%27Arlet.pdf?inLanguage=fre-FR&version=2" },
    },
  },
  "971": {
    page: "https://www.guadeloupe.gouv.fr/Publications/Les-arretes-prefectoraux/Arretes-de-zonage-archeologique",
    autorite: "DAC Guadeloupe",
    carte_note: "Carte numérique annoncée « couche non finalisée » par la DAC : indicative, les arrêtés font foi.",
    // 24 communes avec zonage : en zone sensible, tous projets ; hors zone, assise foncière de plus de 10 000 m².
    avec_zonage: ["97101", "97102", "97103", "97104", "97105", "97106", "97107", "97108", "97111", "97110", "97113", "97114", "97112", "97117", "97118", "97120", "97124", "97125", "97126", "97128", "97129", "97130", "97131", "97132"],
    regle_zonage: "En zone de forte sensibilité : tous projets. Hors zone : assise foncière de plus de 10 000 m². Arrêté communal de zonage (numéro et date dans les arrêtés publiés par la préfecture).",
    // Communes sans zonage : arrêté général.
    regle_sans_zonage: "Commune sans zonage : arrêté n° 2004-361 du 23 mars 2004 — transmission de toute demande créant au moins 20 m² d'emprise au sol sur une unité foncière d'au moins 3 000 m².",
  },
  "978": {
    page: "https://www.guadeloupe.gouv.fr/Publications/Les-arretes-prefectoraux/Arretes-de-zonage-archeologique",
    autorite: "DAC Guadeloupe (Saint-Martin)",
    carte_note: "Carte numérique annoncée « couche non finalisée » par la DAC : indicative, l'arrêté fait foi.",
    arrete: "n° 2005-1719 du 6 octobre 2005",
    regle_zonage: "37 zones de forte sensibilité : toute demande créant de l'emprise au sol. Hors zones : emprise d'au moins 20 m² sur une unité foncière d'au moins 1 hectare.",
  },
  "973": {
    page: "https://www.culture.gouv.fr/regions/dac-guyane",
    autorite: "DAC Guyane",
    sans_arrete: "Aucun arrêté de zonage archéologique trouvé pour cette commune : droit commun (code du patrimoine, art. R.523-4). À confirmer auprès de la DAC Guyane.",
    communes: {
      "97309": { nom: "Rémire-Montjoly", arrete: "DAC-SA n° 2019-53 du 14 août 2019", regle: "8 zones, seuil de 1, 500 ou 1 000 m² selon la zone", carte: "numerique" },
      "97302": { nom: "Cayenne", arrete: "DAC-SA n° 2019-54 du 14 août 2019", regle: "8 zones, seuil d'emprise au sol de 1, 100 ou 1 000 m² selon la zone (centre historique, Montabo et Bourda : 100 m² ; anses Nadau et Châton, mont Lucas, monts Baduel, cordons littoraux : 1 000 m² ; îles du Salut et îlets de Rémire : 1 m²)", carte: "pdf" },
    },
  },
};

// Règles affichées, niveau de contrainte et réserves.
export const REGLES = {
  foret: { titre: "Forêt publique (ONF)", niveau: "bloquant", regle: "Forêt gérée par l'ONF, relevant du régime forestier (domaine de l'État si elle est domaniale) : aucune emprise sans accord de l'État et de l'ONF." },
  pas: { titre: "50 pas géométriques", niveau: "conditions", regle: "Bande des 50 pas géométriques, domaine public de l'État : vérifier la délimitation officielle auprès de la DEAL (et de l'Agence des 50 pas en Martinique et en Guadeloupe)." },
  archeo: { titre: "Archéologie (ZPPA)", niveau: "conditions", regle: "Zone de présomption de prescription archéologique : le dossier d'urbanisme est transmis au préfet (DAC, service de l'archéologie), qui peut prescrire un diagnostic avant travaux." },
  agricole: { titre: "Zone agricole", niveau: "conditions", regle: "Zone agricole du PLU : constructions limitées aux besoins de l'exploitation, changement de destination soumis à l'avis de la CDPENAF. Parcelle déclarée : terrain exploité, vérifier le bail rural et le droit de préemption de la SAFER." },
};

export const RESERVES = [
  "Contrôle indicatif : il ne remplace ni le certificat d'urbanisme ni l'instruction du permis.",
  "50 pas géométriques calculés : bande indicative de 81,20 m depuis la limite terre-mer de l'IGN, à confirmer auprès de la DEAL.",
  "Archéologie : les arrêtés préfectoraux font foi ; un arrêté récent peut ne pas figurer ici.",
  "« Absent » veut dire que la source a répondu et n'a rien sur le terrain ; « non relevé » veut dire que la source n'a pas pu être lue.",
];
