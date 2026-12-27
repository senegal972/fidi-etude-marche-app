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
// fichier : le PDF des cartes (Martinique : l'arrêté suivi de ses cartes, page de la DAC ; Guyane : l'annexe cartographique, catalogue GéoGuyane,
// l'arrêté étant à part dans fichier_arrete). Guadeloupe et Saint-Martin : fichiers = un PDF par commune, page de la préfecture.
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
    // Un PDF par commune, publié par la préfecture (arrêté suivi de ses cartes).
    fichiers: {
      "97101": { nom: "Les Abymes", url: "https://www.guadeloupe.gouv.fr/contenu/telechargement/1151/7208/file/Abymes.pdf" },
      "97102": { nom: "Anse-Bertrand", url: "https://www.guadeloupe.gouv.fr/contenu/telechargement/1152/7212/file/Anse-Bertrand.pdf" },
      "97103": { nom: "Baie-Mahault", url: "https://www.guadeloupe.gouv.fr/contenu/telechargement/1153/7216/file/Baie-Mahault.pdf" },
      "97104": { nom: "Baillif", url: "https://www.guadeloupe.gouv.fr/contenu/telechargement/1154/7220/file/Baillif.pdf" },
      "97105": { nom: "Basse-Terre", url: "https://www.guadeloupe.gouv.fr/contenu/telechargement/1155/7224/file/Basse-Terre.pdf" },
      "97106": { nom: "Bouillante", url: "https://www.guadeloupe.gouv.fr/contenu/telechargement/1156/7228/file/Bouillante.pdf" },
      "97107": { nom: "Capesterre-Belle-Eau", url: "https://www.guadeloupe.gouv.fr/contenu/telechargement/7376/55295/file/Capesterre-Belle-Eau%20zonage%20arch%C3%A9ologique%202015.pdf" },
      "97108": { nom: "Capesterre-de-Marie-Galante", url: "https://www.guadeloupe.gouv.fr/contenu/telechargement/7377/55299/file/Capesterre-de-Marie-Galante%20zonage%20arch%C3%A9ologique%202015.pdf" },
      "97110": { nom: "La Désirade", url: "https://www.guadeloupe.gouv.fr/contenu/telechargement/1159/7240/file/Desirade.pdf" },
      "97111": { nom: "Deshaies", url: "https://www.guadeloupe.gouv.fr/contenu/telechargement/1157/7232/file/Deshaies.pdf" },
      "97112": { nom: "Grand-Bourg", url: "https://www.guadeloupe.gouv.fr/contenu/telechargement/7379/55307/file/Grand-Bourg%20zonage%20arch%C3%A9ologique%202015.pdf" },
      "97113": { nom: "Le Gosier", url: "https://www.guadeloupe.gouv.fr/contenu/telechargement/1158/7236/file/Gosier.pdf" },
      "97114": { nom: "Goyave", url: "https://www.guadeloupe.gouv.fr/contenu/telechargement/7378/55303/file/Goyave%20zonage%20arch%C3%A9ologique%202015.pdf" },
      "97117": { nom: "Le Moule", url: "https://www.guadeloupe.gouv.fr/contenu/telechargement/1160/7244/file/Moule.pdf" },
      "97118": { nom: "Petit-Bourg", url: "https://www.guadeloupe.gouv.fr/contenu/telechargement/14577/96406/file/Petit-Bourg%20zonage%20arch%C3%A9ologique.pdf" },
      "97120": { nom: "Pointe-à-Pitre", url: "https://www.guadeloupe.gouv.fr/contenu/telechargement/14578/96410/file/Pointe-%C3%A0-Pitre%20zonage%20arch%C3%A9ologique.pdf" },
      "97124": { nom: "Saint-Claude", url: "https://www.guadeloupe.gouv.fr/contenu/telechargement/1162/7252/file/Saint-Claude.pdf" },
      "97125": { nom: "Saint-François", url: "https://www.guadeloupe.gouv.fr/contenu/telechargement/1163/7256/file/Saint-Fran%C3%A7ois.pdf" },
      "97126": { nom: "Saint-Louis", url: "https://www.guadeloupe.gouv.fr/contenu/telechargement/7375/55291/file/Saint-Louis%20zonage%20arch%C3%A9ologique%202015.pdf" },
      "97128": { nom: "Sainte-Anne", url: "https://www.guadeloupe.gouv.fr/contenu/telechargement/1166/7268/file/Sainte-Anne.pdf" },
      "97129": { nom: "Sainte-Rose", url: "https://www.guadeloupe.gouv.fr/contenu/telechargement/1167/7272/file/Sainte-Rose.pdf" },
      "97130": { nom: "Terre-de-Bas", url: "https://www.guadeloupe.gouv.fr/contenu/telechargement/1168/7276/file/Terre-de-Bas.pdf" },
      "97131": { nom: "Terre-de-Haut", url: "https://www.guadeloupe.gouv.fr/contenu/telechargement/1169/7280/file/Terre-de-Haut.pdf" },
      "97132": { nom: "Trois-Rivières", url: "https://www.guadeloupe.gouv.fr/contenu/telechargement/12168/82522/file/Trois_Rivieres%202017.pdf" },
    },
    documents: [{ titre: "Arrêté n° 2004-361 du 23 mars 2004 — communes sans zonage (PDF)", url: "https://www.guadeloupe.gouv.fr/contenu/telechargement/1150/7204/file/Guadeloupe_2004.pdf" }],
    regle_sans_zonage: "Commune sans zonage : arrêté n° 2004-361 du 23 mars 2004 — transmission de toute demande créant au moins 20 m² d'emprise au sol sur une unité foncière d'au moins 3 000 m².",
  },
  "978": {
    page: "https://www.guadeloupe.gouv.fr/Publications/Les-arretes-prefectoraux/Arretes-de-zonage-archeologique",
    autorite: "DAC Guadeloupe (Saint-Martin)",
    carte_note: "Carte numérique annoncée « couche non finalisée » par la DAC : indicative, l'arrêté fait foi.",
    arrete: "n° 2005-1719 du 6 octobre 2005",
    fichiers: { "978": { nom: "Saint-Martin", url: "https://www.guadeloupe.gouv.fr/contenu/telechargement/1165/7264/file/Saint-Martin.pdf" } },
    regle_zonage: "37 zones de forte sensibilité : toute demande créant de l'emprise au sol. Hors zones : emprise d'au moins 20 m² sur une unité foncière d'au moins 1 hectare.",
  },
  "973": {
    page: "https://www.culture.gouv.fr/regions/dac-guyane",
    autorite: "DAC Guyane",
    sans_arrete: "Aucun arrêté de zonage archéologique trouvé pour cette commune : droit commun (code du patrimoine, art. R.523-4). À confirmer auprès de la DAC Guyane.",
    communes: {
      "97309": { nom: "Rémire-Montjoly", arrete: "DAC-SA n° 2019-53 du 14 août 2019", regle: "8 zones, seuil de 1, 500 ou 1 000 m² selon la zone", carte: "numerique", fichier: "https://catalogue.geoguyane.fr/geonetwork/srv/api/records/6543d3bc-a4a0-411a-92d3-8b4f8c943908/attachments/2019-53_Arrete_ZPPA_Remire-Montjoly_Annexe1.pdf", fichier_arrete: "https://catalogue.geoguyane.fr/geonetwork/srv/api/records/6543d3bc-a4a0-411a-92d3-8b4f8c943908/attachments/2019-53_Arrete_ZPPA_Remire-Montjoly.pdf" },
      "97302": { nom: "Cayenne", arrete: "DAC-SA n° 2019-54 du 14 août 2019", regle: "8 zones, seuil d'emprise au sol de 1, 100 ou 1 000 m² selon la zone (centre historique, Montabo et Bourda : 100 m² ; anses Nadau et Châton, mont Lucas, monts Baduel, cordons littoraux : 1 000 m² ; îles du Salut et îlets de Rémire : 1 m²)", carte: "pdf", fichier: "https://catalogue.geoguyane.fr/geonetwork/srv/api/records/92d1061b-d443-46da-865c-e4a0ca35d652/attachments/2019-054_Arrete_ZPPA_Cayenne_Annexe1.pdf", fichier_arrete: "https://catalogue.geoguyane.fr/geonetwork/srv/api/records/92d1061b-d443-46da-865c-e4a0ca35d652/attachments/2019-054_Arrete_ZPPA_Cayenne.pdf" },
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
