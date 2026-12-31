// Autorisations d'urbanisme d'une parcelle — logique pure (testée sans réseau).
//
// Source : « Liste des permis de construire et autres autorisations d'urbanisme », base nationale Sitadel publiée par le
// service statistique du ministère chargé du logement (SDES), mise à jour chaque mois. Quatre fichiers, interrogés par
// commune ; chaque ligne porte les références cadastrales déclarées dans la demande (jusqu'à 25).
//
// Ce que la base publiée NE contient PAS (note de présentation du SDES) : les demandes refusées ou abandonnées avant
// décision, les demandes en cours d'instruction, les autorisations antérieures à 2013, les extensions d'habitation sans
// nouveau logement et les travaux ne créant pas de surface de plancher. « Rien trouvé » ne veut donc jamais dire
// « aucun permis » : le relevé le dit, et renvoie vers la mairie.

export const BASE = "https://data.statistiques.developpement-durable.gouv.fr/dido/api/v1/datafiles";
export const PAGE_SOURCE = "https://www.statistiques.developpement-durable.gouv.fr/catalogue?page=dataset&datasetId=6513f0189d7d312c80ec5b5b";
export const DEPUIS = 2013;
export const NB_REFERENCES = 25;

// Un fichier = une famille d'autorisations. `num`, `etat`, `type` : noms de colonnes (ils changent d'un fichier à l'autre).
export const FICHIERS = [
  { cle: "logements", rid: "8b35affb-55fc-4c1f-915b-7750f974446a", titre: "Permis et déclarations créant des logements",
    num: "NUM_DAU", etat: "ETAT_DAU", type: "TYPE_DAU", plus: ["DATE_REELLE_DOC", "DATE_REELLE_DAACT", "NATURE_PROJET_DECLAREE", "NB_LGT_TOT_CREES", "SURF_HAB_CREEE"] },
  { cle: "locaux", rid: "f8f0700f-806c-40a7-83b1-f21cf507e7c4", titre: "Permis et déclarations créant des locaux non résidentiels",
    num: "NUM_DAU", etat: "ETAT_DAU", type: "TYPE_DAU", plus: ["DATE_REELLE_DOC", "DATE_REELLE_DAACT", "NATURE_PROJET_DECLAREE", "DESTINATION_PRINCIPALE", "SURF_LOC_CREEE"] },
  { cle: "amenager", rid: "96883f50-538b-41f9-a059-c6eb97e6a23a", titre: "Permis d'aménager",
    num: "NUM_PA", etat: "ETAT_PA", type: "", sigle: "PA", plus: ["DATE_REELLE_DOC", "DATE_REELLE_DAACT"] },
  { cle: "demolir", rid: "1a9a2f0c-56fe-4e69-84a7-fbbda2121f02", titre: "Permis de démolir",
    num: "NUM_PD", etat: "ETAT_PD", type: "", sigle: "PD", plus: [] },
];

const COMMUNES = ["COMM", "DATE_REELLE_AUTORISATION", "AN_DEPOT", "DENOM_DEM", "ADR_NUM_TER", "ADR_LIBVOIE_TER", "ADR_LIEUDIT_TER", "SUPERFICIE_TERRAIN"];

// Libellés du dictionnaire des variables publié avec la base.
export const ETATS = { 2: "Autorisé", 4: "Annulé", 5: "Chantier commencé", 6: "Travaux terminés" };
export const TYPES = { PC: "Permis de construire", DP: "Déclaration préalable", PA: "Permis d'aménager", PD: "Permis de démolir" };
export const NATURES = { 1: "Nouvelle construction", 2: "Travaux sur construction existante" };
export const DESTINATIONS = { 1: "habitation", 2: "hôtel", 3: "bureaux", 4: "commerce", 6: "industrie", 7: "agriculture", 8: "entrepôt", 9: "service public ou d'intérêt collectif" };

export function colonnes(f) {
  const cad = [];
  for (let i = 1; i <= NB_REFERENCES; i++) cad.push("SEC_CADASTRE" + i, "NUM_CADASTRE" + i);
  return [f.type, f.num, f.etat].filter(Boolean).concat(f.plus, COMMUNES, cad);
}

export function urlFichier(f, insee) {
  return `${BASE}/${f.rid}/json?COMM=eq:${encodeURIComponent(insee)}&columns=${colonnes(f).join(",")}`;
}

// Code de commune : 5 caractères (2A / 2B compris). Tout le reste est refusé avant d'aller sur le réseau.
export function inseeValide(v) { return /^(\d{5}|2[AB]\d{3})$/.test(String(v || "").trim().toUpperCase()); }

// Section : lettres et chiffres, sans zéro de tête (« 0A » = « A »). Numéro : sans zéro de tête (« 0891 » = « 891 »).
// Le préfixe de section (communes fusionnées, arrondissements) est en général absent de Sitadel : il n'est pas comparé.
export function normSection(s) { return String(s == null ? "" : s).toUpperCase().replace(/[^A-Z0-9]/g, "").replace(/^0+(?=.)/, ""); }
export function normNumero(n) { return String(n == null ? "" : n).toUpperCase().replace(/[^A-Z0-9]/g, "").replace(/^0+(?=.)/, ""); }
export function cleParcelle(section, numero) { const s = normSection(section), n = normNumero(numero); return s && n ? s + " " + n : ""; }

// Parcelles demandées : [{ section, numero }] → clés uniques, 30 au plus.
export function parcellesDemandees(liste) {
  const vues = new Set(), out = [];
  (Array.isArray(liste) ? liste : []).forEach((p) => {
    const c = cleParcelle(p && p.section, p && p.numero);
    if (c && !vues.has(c) && out.length < 30) { vues.add(c); out.push(c); }
  });
  return out;
}

export function parcellesDeLigne(l) {
  const out = [];
  for (let i = 1; i <= NB_REFERENCES; i++) { const c = cleParcelle(l["SEC_CADASTRE" + i], l["NUM_CADASTRE" + i]); if (c && out.indexOf(c) < 0) out.push(c); }
  return out;
}

const nombre = (v) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? Math.round(n) : 0; };
// Accents abîmés dans la base (« ALLÃ‰E » pour « ALLÉE », parfois deux fois de suite) : le texte est relu tant qu'il se répare sans perte.
export function reparerAccents(v) {
  let t = String(v == null ? "" : v);
  for (let i = 0; i < 3 && /[\u00C2\u00C3][\u0080-\u00BF]/.test(t); i++) {
    if (/[^\u0000-\u00FF]/.test(t)) break;
    let r; try { r = new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from(t, (c) => c.charCodeAt(0))); } catch { break; }
    t = r;
  }
  return t;
}
const texte = (v) => reparerAccents(v).replace(/[\u0000-\u001F\u007F-\u009F]/g, "").replace(/\s+/g, " ").trim().slice(0, 160);
const jour = (v) => (/^\d{4}-\d{2}-\d{2}/.test(String(v || "")) ? String(v).slice(0, 10) : "");

// Une ligne de la base → une autorisation lisible. Le demandeur n'est publié que pour une personne morale.
export function lireLigne(l, f, demandees) {
  const type = (f.type ? String(l[f.type] || "") : f.sigle || "").toUpperCase();
  const etat = Number(l[f.etat]) || 0, parcelles = parcellesDeLigne(l);
  const adresse = [texte(l.ADR_NUM_TER), texte(l.ADR_LIBVOIE_TER)].filter(Boolean).join(" ") || texte(l.ADR_LIEUDIT_TER);
  return {
    famille: f.cle, type, type_libelle: TYPES[type] || type || "Autorisation",
    numero: texte(l[f.num]),
    etat, etat_libelle: ETATS[etat] || "État non précisé",
    date_autorisation: jour(l.DATE_REELLE_AUTORISATION), annee_depot: nombre(l.AN_DEPOT),
    date_chantier: jour(l.DATE_REELLE_DOC), date_achevement: jour(l.DATE_REELLE_DAACT),
    nature: NATURES[Number(l.NATURE_PROJET_DECLAREE)] || "",
    destination: f.cle === "locaux" ? (DESTINATIONS[Number(l.DESTINATION_PRINCIPALE)] || "") : "",
    logements: nombre(l.NB_LGT_TOT_CREES), surface_m2: nombre(f.cle === "locaux" ? l.SURF_LOC_CREEE : l.SURF_HAB_CREEE),
    terrain_m2: nombre(l.SUPERFICIE_TERRAIN), adresse, demandeur: texte(l.DENOM_DEM),
    parcelles, sur: parcelles.filter((c) => (demandees || []).indexOf(c) >= 0),
  };
}

// Relevé complet. `lire(fichier)` → { ok:true, lignes:[…] } ou { ok:false, raison }.
// « Aucune autorisation relevée » exige que les quatre fichiers aient répondu ; sinon le relevé est marqué incomplet.
export async function relever({ insee, parcelles }, lire) {
  const code = String(insee || "").trim().toUpperCase(), demandees = parcellesDemandees(parcelles);
  const base = { source: "Sitadel — liste des autorisations d'urbanisme (SDES)", page: PAGE_SOURCE, depuis: DEPUIS, insee: code, parcelles: demandees };
  if (!inseeValide(code)) return { ...base, etat: "sans_commune", autorisations: [], fichiers: [] };
  if (!demandees.length) return { ...base, etat: "sans_parcelle", autorisations: [], fichiers: [] };
  const reponses = await Promise.all(FICHIERS.map(async (f) => {
    let r; try { r = await lire(f); } catch { r = null; }
    return { f, r: r && r.ok && Array.isArray(r.lignes) ? r : { ok: false, raison: (r && r.raison) || "service injoignable" } };
  }));
  const autorisations = [], fichiers = [];
  let commune = 0;
  reponses.forEach(({ f, r }) => {
    if (!r.ok) { fichiers.push({ cle: f.cle, titre: f.titre, ok: false, raison: r.raison }); return; }
    const lignes = r.lignes.filter((l) => String(l.COMM || "").toUpperCase() === code);
    commune += lignes.length;
    let trouvees = 0;
    lignes.forEach((l) => { const a = lireLigne(l, f, demandees); if (a.sur.length) { autorisations.push(a); trouvees++; } });
    fichiers.push({ cle: f.cle, titre: f.titre, ok: true, commune: lignes.length, trouvees });
  });
  // Une même demande peut figurer dans deux fichiers (logements et locaux) : on garde la première.
  const vus = new Set(), uniques = autorisations.filter((a) => { const k = a.type + "|" + a.numero; if (a.numero && vus.has(k)) return false; vus.add(k); return true; });
  uniques.sort((a, b) => (b.date_autorisation || String(b.annee_depot)).localeCompare(a.date_autorisation || String(a.annee_depot)));
  const manquants = fichiers.filter((x) => !x.ok);
  const etat = manquants.length === FICHIERS.length ? "indisponible" : uniques.length ? "trouve" : manquants.length ? "incomplet" : "aucun";
  return { ...base, etat, incomplet: manquants.length > 0 && manquants.length < FICHIERS.length, autorisations: uniques, fichiers, commune };
}
