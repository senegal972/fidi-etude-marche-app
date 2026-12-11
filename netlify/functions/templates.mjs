// Netlify Function — Templates (profils types) & feature flags par client.
// GET  /api/templates            → modules + templates (système + custom Notion si configuré)
// POST /api/templates {action}   → admin : save (upsert custom), delete
//
// Persistance custom : base Notion optionnelle NOTION_DB_TEMPLATES (propriétés :
//   Nom (title), Slug (rich_text), Flags (rich_text = JSON), Systeme (checkbox)).
// Sans cette base : seuls les templates SYSTÈME sont servis (déjà exploitables).
//
// ⬇️ COUCHE D'ABSTRACTION DONNÉES : tout l'I/O template est ici. Le jour de la
// migration Supabase, remplacer ce corps par supabase.from('templates')… sans
// toucher au frontend (qui ne consomme que la forme JSON ci-dessous).

import { DB, hasToken, queryDatabase, createPage, updatePage, archivePage, ensureProperty, P, readText, readSelect, readCheckbox } from "./_notion.mjs";
import { authResp, currentUser } from "./_auth.mjs";

// Modules de l'application (source unique de vérité, alignée sur le frontend).
export const MODULES = [
  // Marché
  { key: "synthese", label: "Synthèse du marché (texte)", groupe: "Marché" },
  { key: "score", label: "Score et indicateurs clés", groupe: "Marché" },
  { key: "graphiques", label: "Graphiques des prix et des ventes", groupe: "Marché" },
  { key: "dvf", label: "Transactions DVF (comparables, ventes à proximité)", groupe: "Marché" },
  { key: "estimation_venale", label: "Estimation vénale (bornes)", groupe: "Marché" },
  { key: "loyers_marche", label: "Loyers de marché et rendement locatif", groupe: "Marché" },
  { key: "delais_vente", label: "Délais de vente", groupe: "Marché" },
  // Localisation et terrain
  { key: "cadastre", label: "Cadastre / parcelle", groupe: "Localisation et terrain" },
  { key: "urbanisme", label: "Zonage PLU (Géoportail de l'urbanisme)", groupe: "Localisation et terrain" },
  { key: "regles_plu", label: "Règles de constructibilité de la zone", groupe: "Localisation et terrain" },
  { key: "potentiel_foncier", label: "Potentiel de constructibilité (surface de plancher, décote, promoteur)", groupe: "Localisation et terrain" },
  { key: "implantation", label: "Schéma d'implantation", groupe: "Localisation et terrain" },
  { key: "enrichir", label: "Enrichissement local (Géorisques, ONF, données régionales)", groupe: "Localisation et terrain" },
  { key: "pprn", label: "Localisation et détail des aléas au point indiqué (PPR)", groupe: "Localisation et terrain" },
  { key: "zonages", label: "Zonages réglementaires outre-mer (archéologie, 50 pas, forêt publique, zone agricole)", groupe: "Localisation et terrain" },
  // Contexte
  { key: "georisques", label: "Risques (Géorisques)", groupe: "Contexte" },
  { key: "dpe", label: "DPE / ADEME", groupe: "Contexte" },
  { key: "batiment", label: "Caractéristiques du bâti", groupe: "Contexte" },
  { key: "territoire", label: "Territoire (population, revenus)", groupe: "Contexte" },
  { key: "contexte_local", label: "Contexte local (fiscalité, vacance, sécurité)", groupe: "Contexte" },
  // Vérifications complémentaires
  { key: "entreprise", label: "Vérifications légales d'entreprise", groupe: "Vérifications complémentaires" },
  { key: "finance", label: "Santé financière (Pappers)", groupe: "Vérifications complémentaires" },
  { key: "permis", label: "Permis et logements neufs", groupe: "Vérifications complémentaires" },
  // Documents
  { key: "avis_valeur", label: "Avis de valeur", groupe: "Documents" },
  { key: "export_pdf", label: "Export PDF / récapitulatif", groupe: "Documents" },
  { key: "note", label: "Note / mémo de l'étude", groupe: "Documents" },
];
const KEYS = MODULES.map((m) => m.key);
const allFlags = (v) => Object.fromEntries(KEYS.map((k) => [k, v]));
const withOn = (base, on) => ({ ...base, ...Object.fromEntries(on.map((k) => [k, true])) });

// Profils d'origine. « complet » est le profil de repli : ni modifiable ni supprimable. Les autres se modifient (une ligne de la base
// portant le même slug les remplace) et se suppriment (ligne marquée « __supprime ») : voir profilsEffectifs().
const SYSTEM = [
  { slug: "complet", name: "Complet (Agent immobilier)", is_system: true, flags: allFlags(true) },
  { slug: "banque", name: "Banque", is_system: true,
    flags: withOn(allFlags(false), ["synthese", "score", "graphiques", "estimation_venale", "dvf", "georisques", "pprn", "dpe", "batiment", "territoire", "export_pdf", "avis_valeur", "enrichir", "note"]) },
  { slug: "promoteur", name: "Bureau d'études / Promoteur", is_system: true,
    flags: withOn(allFlags(false), ["synthese", "urbanisme", "cadastre", "regles_plu", "potentiel_foncier", "implantation", "enrichir", "dvf", "estimation_venale", "georisques", "pprn", "zonages", "permis", "export_pdf", "note"]) },
];

// Base Notion « Templates » (créée sous « FIDI — Études de marché & Avis de valeur »).
// Surchargeable via NOTION_DB_TEMPLATES.
const DB_TPL = process.env.NOTION_DB_TEMPLATES || "b1e2d5cc40844a5386794de62131c82b";

function tplFromPage(pg) {
  const p = pg.properties || {};
  let flags = {};
  try { flags = JSON.parse(readText(p["Flags"]) || "{}"); } catch { flags = {}; }
  // Normalise : toutes les clés connues présentes (défaut true si absent).
  const norm = allFlags(true);
  for (const k of KEYS) if (typeof flags[k] === "boolean") norm[k] = flags[k];
  return { id: pg.id, slug: readText(p["Slug"]) || "", name: readText(p["Nom"]) || "", is_system: false, flags: norm, supprime: flags.__supprime === true };
}

async function customTemplates() {
  if (!DB_TPL) return [];
  const out = [];
  let cursor;
  do {
    const r = await queryDatabase(DB_TPL, { page_size: 100, start_cursor: cursor });
    out.push(...(r.results || []).map(tplFromPage));
    cursor = r.has_more ? r.next_cursor : null;
  } while (cursor);
  return out.filter((t) => t.slug);
}

export const PROFIL_REPLI = "complet";
// Liste réellement en vigueur (pure, testée) : profils d'origine, remplacés ou retirés par la base, puis profils personnalisés.
export function profilsEffectifs(custom) {
  const lignes = custom || [], parSlug = Object.fromEntries(lignes.map((t) => [t.slug, t]));
  const origine = SYSTEM.map((s) => {
    const l = s.slug === PROFIL_REPLI ? null : parSlug[s.slug];
    if (!l) return { ...s, fixe: s.slug === PROFIL_REPLI };
    return l.supprime ? null : { id: l.id, slug: s.slug, name: l.name || s.name, is_system: true, modifie: true, flags: l.flags };
  }).filter(Boolean);
  const autres = lignes.filter((t) => !t.supprime && !SYSTEM.some((s) => s.slug === t.slug)).map(({ supprime, ...t }) => t);
  return [...origine, ...autres];
}

// ── Enforcement serveur : flags effectifs d'un compte + garde par module ──────
// Résout les flags du template assigné au compte (système ou custom).
export async function flagsForSlug(slug) {
  if (!slug) return null;
  if (slug === PROFIL_REPLI) return SYSTEM[0].flags;
  // Profil supprimé ou inconnu : null = tous les modules (le profil complet).
  try { const t = profilsEffectifs(await customTemplates()).find((x) => x.slug === slug); return t ? t.flags : null; }
  catch { const sys = SYSTEM.find((s) => s.slug === slug); return sys ? sys.flags : null; }
}
// À appeler en tête d'une fonction servant des données d'un module gated.
// Lève une erreur { status:403 } si le module est désactivé pour le compte.
// Admin / non authentifié / sans template → laissé passer (le paywall gère l'accès global).
export async function assertModule(event, key) {
  const me = await currentUser(event);
  if (!me || me.user.role === "Administrateur") return;
  const tpl = (me.page.properties || {})["Template"];
  const slug = (tpl && tpl.select && tpl.select.name) || "";
  if (!slug) return;
  const flags = await flagsForSlug(slug);
  if (flags && flags[key] === false) {
    const e = new Error("Module « " + key + " » non inclus dans votre profil d'accès.");
    e.status = 403;
    throw e;
  }
}

export const handler = async (event) => {
  if (event.httpMethod === "OPTIONS") return authResp(200, {});
  if (!process.env.JWT_SECRET) return authResp(503, { error: "Auth non configurée." });

  const me = await currentUser(event);
  if (!me) return authResp(401, { error: "Connexion requise.", need_auth: true });
  const isAdmin = me.user.role === "Administrateur";

  try {
    if (event.httpMethod === "GET") {
      const custom = hasToken() ? await customTemplates() : [];
      return authResp(200, { ok: true, modules: MODULES, templates: profilsEffectifs(custom), custom_store: !!DB_TPL, repli: PROFIL_REPLI });
    }

    if (event.httpMethod === "POST") {
      if (!isAdmin) return authResp(403, { error: "Réservé aux administrateurs." });
      if (!hasToken()) return authResp(503, { error: "Notion non configuré." });
      if (!DB_TPL) return authResp(503, { error: "Templates custom non configurés : définir NOTION_DB_TEMPLATES (base Notion : Nom, Slug, Flags, Systeme)." });
      let b; try { b = JSON.parse(event.body || "{}"); } catch { return authResp(400, { error: "JSON invalide" }); }
      const action = String(b.action || "save").toLowerCase();

      const lignes = await customTemplates();
      if (action === "delete") {
        const cible = String(b.slug || "").trim().toLowerCase() || (lignes.find((t) => t.id === b.id) || {}).slug || "";
        if (!cible && !b.id) return authResp(400, { error: "Profil non précisé." });
        if (cible === PROFIL_REPLI) return authResp(400, { error: "Le profil complet ne se supprime pas : c'est celui que reçoivent les comptes d'un profil supprimé." });
        const ligne = lignes.find((t) => (cible ? t.slug === cible : t.id === b.id)) || null;
        if (SYSTEM.some((s) => s.slug === cible)) {
          // Profil d'origine : une ligne marquée le retire de la liste (il n'existe pas en base tant qu'il n'a pas été modifié).
          await ensureProperty(DB_TPL, "Slug", { rich_text: {} });
          await ensureProperty(DB_TPL, "Flags", { rich_text: {} });
          const props = { "Nom": P.title(SYSTEM.find((s) => s.slug === cible).name), "Slug": P.text(cible), "Flags": P.text(JSON.stringify({ __supprime: true })) };
          if (ligne) await updatePage(ligne.id, props); else await createPage(DB_TPL, props);
        } else if (ligne) await archivePage(ligne.id);
        else if (b.id) await archivePage(b.id);
        // Les comptes qui portaient ce profil passent au profil complet.
        let rattaches = 0, echecs = 0;
        if (cible) {
          let cursor;
          do {
            const r = await queryDatabase(DB.users, { filter: { property: "Template", select: { equals: cible } }, page_size: 100, start_cursor: cursor });
            for (const pg of r.results || []) {
              try { await updatePage(pg.id, { "Template": P.select(PROFIL_REPLI) }); rattaches++; } catch { echecs++; }
            }
            cursor = r.has_more ? r.next_cursor : null;
          } while (cursor);
        }
        return authResp(200, { ok: true, deleted: cible || b.id, rattaches, echecs });
      }
      // save (upsert)
      const slug = String(b.slug || "").trim().toLowerCase().replace(/[^a-z0-9_-]+/g, "-").slice(0, 40);
      const name = String(b.name || "").trim().slice(0, 100);
      if (!slug || !name) return authResp(400, { error: "name + slug requis" });
      if (slug === PROFIL_REPLI) return authResp(400, { error: "Le profil complet ne se modifie pas : il donne accès à tous les modules." });
      const flags = {};
      for (const k of KEYS) flags[k] = !!(b.flags && b.flags[k]);
      await ensureProperty(DB_TPL, "Slug", { rich_text: {} });
      await ensureProperty(DB_TPL, "Flags", { rich_text: {} });
      await ensureProperty(DB_TPL, "Systeme", { checkbox: {} });
      const props = {
        "Nom": P.title(name),
        "Slug": P.text(slug),
        "Flags": P.text(JSON.stringify(flags)),
        "Systeme": P.checkbox(false),
      };
      // Une seule ligne par slug : modifier un profil d'origine écrit (ou réécrit) la ligne qui le remplace.
      const existante = b.id || (lignes.find((t) => t.slug === slug) || {}).id;
      if (existante) { await updatePage(existante, props); return authResp(200, { ok: true, id: existante, slug }); }
      const pg = await createPage(DB_TPL, props);
      return authResp(200, { ok: true, id: pg.id, slug });
    }

    return authResp(405, { error: "Méthode non supportée" });
  } catch (e) {
    return authResp(e.status || 500, { error: e.message });
  }
};
