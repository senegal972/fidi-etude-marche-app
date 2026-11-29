// Netlify Function — Profil + solde de l'utilisateur connecté.
// GET /api/moncompte  (et /api/auth/me)
import { authResp, currentUser, paywallOn, costEtude, loginRequired } from "./_auth.mjs";
import { compteDePage } from "./_documents.mjs";
import { paypalConfigured, paypalClientId, paypalEnv } from "./_paypal.mjs";

const paypalInfo = () => ({ configured: paypalConfigured(), client_id: paypalClientId(), env: paypalEnv() });

export const handler = async (event) => {
  if (event.httpMethod === "OPTIONS") return authResp(200, {});
  try {
    const found = await currentUser(event);
    if (!found) {
      return authResp(200, { authenticated: false, paywall: paywallOn(), login_required: loginRequired(), cost_etude: costEtude(), paypal: paypalInfo() });
    }
    const u = found.user;
    const doc = compteDePage(found.page); // groupe et réglage de confidentialité des documents
    // Template (profil type) assigné au compte — pilote les feature flags côté app.
    const tplProp = (found.page.properties || {})["Template"];
    const template = (tplProp && tplProp.select && tplProp.select.name) || "";
    return authResp(200, {
      authenticated: true,
      paywall: paywallOn(),
      login_required: loginRequired(),
      cost_etude: costEtude(),
      paypal: paypalInfo(),
      user: {
        email: u.email, nom: u.nom, role: u.role, statut: u.statut, credits: u.credits,
        illimite: u.illimite, quota: u.quota, recherches: u.recherches,
        template,
        groupe: doc.groupe, partage: doc.partage, partage_avec: doc.avec, ecosysteme: doc.ecosysteme,
        // Rubriques de Mon compte confiées par le super-administrateur (vides pour un compte désactivé ou public).
        fonctions: u.role === "Administrateur" || u.public || u.statut === "Désactivé" ? [] : (u.fonctions || []),
      },
    });
  } catch (e) {
    return authResp(e.status || 500, { error: e.message });
  }
};
