# Suivi des sessions de travail

Ce dépôt est modifié depuis plusieurs outils (Claude Code sur le PC, Claude Cowork, conversation Claude). Ce fichier relie chaque lot de travail à la session qui l'a produit, pour le retrouver.

| Versions | Session | Outil | Contenu | Commits |
|---|---|---|---|---|
| 1.7.0 à 1.9.0 | **« Analyse de la facture PayPal »** | Claude Cowork et conversation | Écran de saisie en deux colonnes, marque blanche, écran « Nouvelle facture » sur le modèle PayPal, factures détaillées, plusieurs sociétés émettrices | `ce3fafd`, `91dc5ea`, `fc9c2ed` (PR 21 à 23 du dépôt `app`) |
| 1.10.0 | « ETUDE DE MARCHE GOUV » | Claude Code (PC) | Avis de valeur : enregistrement en ligne, versions conservées, fenêtre « Mes avis & versions », pré-remplissage, sauvegarde automatique de l'étude | `877398a` |
| 1.11.0 | Claude Cowork (branche `facturation-centrale`) | Claude Cowork | Facturation : service central pour les autres applications | `3177796` (PR 24 du dépôt `app`) |
| 1.12.0 | « ETUDE DE MARCHE GOUV » | Claude Code (PC) | Avis de valeur : décotes appliquées à la synthèse et à la stratégie, 5 ter réécrit, neuf / ancien, comparatif ancien / neuf | `97b8271` |
| 1.13.0 | « ETUDE DE MARCHE GOUV » | Claude Code (PC) | Version téléphone refaite (`mobile.css`) : barres sur une ligne, liste de rubriques, menu « Plus » | `0fd5252` |
| 1.14.0 | « ETUDE DE MARCHE GOUV » | Claude Code (PC) | Crédits : débit côté serveur après rendu (ex-1.6.3 reportée), péage désactivé | `6610789` |
| 1.15.0 | « ETUDE DE MARCHE GOUV » | Claude Code (PC) | Recherche d'annonces similaires refaite (résultats du moteur, périmètre 1 km, liens portails) | `c0bbe1a` |
| 1.16.0 | « ETUDE DE MARCHE GOUV » | Claude Code (PC) | Carte : fiche de chaque parcelle au clic (bulle, détail, ventes) | `dd4aaea` |
| 1.17.0 | Suite « PC éteint » du 2026-11-19 | Claude Code (cloud) | Paiement PayPal : diagnostic et corrections (page du client, commande sans adresse, capture vérifiée, messages) | `f839ca9` |
| 1.18.0 | Suite « PC éteint » du 2026-11-19 | Claude Code (cloud) | Fenêtre « Mon compte » refaite (`compte.css`, rubriques séparées, version téléphone) | `6b3524c` |
| 1.19.0 | Suite « PC éteint » du 2026-11-19 | Claude Code (cloud) | Règlement par virement (IBAN par société, page du client, facture) ; adresse retirée du pied de page public | `456282d` |
| 1.20.0 | Suite « PC éteint » du 2026-11-19 | Claude Code (cloud) | Avis : « Tout sauvegarder » et « Restaurer » (copie locale du stockage en ligne) | `9a154c5` |
| 1.21.0 | Suite « PC éteint » du 2026-11-19 | Claude Code (cloud) | Adresses e-mail sorties du code, passées en variables Netlify | `24cecca` (PR 25, fusionnée) |
| 1.22.0 | Suite « PC éteint » du 2026-11-19 | Claude Code (cloud) | Mon compte → Facturation repensée ; paiements enregistrés à la main (espèces, virement, chèque) avec justificatif ; annulation de facture sous session | `2cad12b` |
| 1.23.0 | Suite « PC éteint » du 2026-11-19 | Claude Code (cloud) | Icônes d'installation (iPhone, Android) ; inscription par lien d'invitation ; nouveau mot de passe depuis la fiche d'un compte | `11f809f` |
| 1.24.0 | Suite « PC éteint » du 2026-11-19 | Claude Code (cloud) | « Mot de passe oublié » par e-mail (lien d'une heure, usage unique) | `bd2dee8` |
| 1.25.0 | Suite « PC éteint » du 2026-11-19 | Claude Code (cloud) | Carte : fiche de parcelle vérifiée par de vrais clics, enrichie (adresse, servitudes, ventes DVF, risques) et sortie en module `carte-parcelle.js` | `1211b73` |
| 1.26.0 | Suite « PC éteint » du 2026-11-19 | Claude Code (cloud) | Bouton « Carte » de « Nouvelle étude » (choix de la parcelle, géolocalisation) ; correction du clic bloqué par le cercle du périmètre | voir `git log` |
| 1.27.0 | Suite « PC éteint » du 2026-11-21 | Claude Code (cloud) | Périmètre 500 m par défaut ; fiche contact à plusieurs adresses e-mail et choix des destinataires au renvoi d'une facture ; session exigée sur `crm-clients` et `factures-client` | `d99448b` |
| 1.28.0 | Suite « PC éteint » du 2026-11-22 | Claude Code (cloud) | Fiche de parcelle : bouton Fermer, iPhone ; test du paiement en ligne (PayPal refusait l'identification du site : `pay-create` en 502) | `4aa158a` |
| 1.29.0 | Suite du 2026-11-22 | Claude Code (cloud) | PayPal rétabli (nouvelle application Live, variables Netlify) ; page du client : un bouton pour document + facture, nouvel onglet, état « Payée » | `49f9df9` |
| 1.30.0 | Suite du 2026-11-22 | Claude Code (cloud) | Dossier du client en un seul PDF (`/api/dossier` : facture + document), copie durable du document, e-mail de paiement vers la page du client | `9d3bf2e` |
| 1.31.0 | Suite du 2026-11-22 | Claude Code (cloud) | Document remis avec la facture : rapport A4 / avis mis en page (rendu serveur) au lieu d'une capture d'écran | `e4d185b` |
| 1.32.0 | Suite du 2026-11-22 | Claude Code (cloud) | Mon compte → « Mes sociétés » (multi-sociétés, société par défaut, RIB pour le virement), ouverte à tous les comptes | `0f4ad7a` |
| 1.33.0 | Suite du 2026-11-22 | Claude Code (cloud) | Un logo par société émettrice (fiche de la société, report sur ses factures) | `716d323` |
| 1.34.0 | Suite du 2026-11-22 | Claude Code (cloud) | Mentions propres à chaque société émettrice ; carte de choix de la parcelle en grand écran | `7907c64` |
| 1.34.1 | Suite du 2026-11-22 | Claude Code (cloud) | Correction : fiche de parcelle inopérante avec le zonage actif quand la carte de choix avait été ouverte avant | `b11d46f` |
| 1.35.0 | Suite du 2026-11-23 | Claude Code (cloud) | Changement de son propre mot de passe (Mon compte → Identité) | `e752de2` |
| 1.35.1 | Suite du 2026-11-23 | Claude Code (cloud) | Session liée au mot de passe (sessions des autres appareils coupées après un changement) ; un jeton d'un autre usage n'ouvre plus de session | `c4406fc` |
| 1.36.0 | Suite du 2026-11-23 | Claude Code (cloud) | Avoir sur une facture payée (numérotation propre, document, facture annulée, pièces non supprimables) | `4bf9891` |
| 1.37.0 | Suite du 2026-11-23 | Claude Code (cloud) | Acompte déjà versé déduit sur la facture de solde (nature de remise, libellé dédié) | `33fcffa` |
| 1.38.0 | Suite du 2026-11-23 | Claude Code (cloud) | Avis de valeur : écran d'accueil (repris de l'étude, nature, destinataire), concordance du destinataire avec l'étude, message temporaire qui bloquait les clics | `21e9389` |
| 1.39.0 | Suite du 2026-11-23 | Claude Code (cloud) | Avis : règles du PLU, zonage des risques au point et référence de l'étude repris depuis l'étude | `057b425` |
| 1.40.0 | Suite du 2026-11-23 | Claude Code (cloud) | Avis : avancement (onglets marqués, jauge, liste de ce qui reste à compléter) | `0b3061c` |
| 1.41.0 | Suite du 2026-11-23 | Claude Code (cloud) | Avis, document final : prix de cession plus pré-rempli, bien libre par défaut (occupation à l'accueil), écart valeur / stratégie signalé, étude citée | `7524909` |
| 1.42.0 | Suite du 2026-11-23 | Claude Code (cloud) | Position imprécise écartée (carte de choix, « Ma position ») ; titre de la barre du haut sur deux lignes | 4c5baf5 |
| 1.43.0 | 2026-11-26 | Claude Code (cloud) | E-mail de bienvenue automatique à la création d'un compte ; zone de réglage (mot d'accueil, liens, pièces jointes) | 1d10ed3 |
| 1.44.0 | 2026-11-26 | Claude Code (cloud) | Vérification d'entreprise sans SIREN : établissements installés autour du bien (Sirene) | e2b1df5 |
| 1.45.0 | 2026-11-26 | Claude Code (cloud) | Copie des e-mails de bienvenue à l'administrateur ; installation sur ordinateur dans l'e-mail | fcb1d72 |
| 1.46.0 | 2026-11-27 | Claude Code (cloud) | Identité de la société qui agit (e-mails, documents, page client), produit / fabricant Optimmo Dom, bienvenue en lettre d'information, double fenêtre de détail corrigée | ca6dc07 |
| 1.47.0 | 2026-11-27 | Claude Code (cloud) | Bandeau de l'étude (fiche « Pour qui ? », tuiles d'actions), rubrique « Profils & modules », quota d'essais à 2 | 3800f39 |
| 1.48.0 | 2026-11-27 | Claude Code (cloud) | Potentiel constructible : emprise reprise des règles de la zone, voirie interne décochable, espaces verts, stationnement | 68d1741 |
| 1.49.0 | 2026-11-27 | Claude Code (cloud) | « Valoriser le bien » : fiche descriptive, annexes pondérées, atouts ; largeur minimale de voie lue dans le PLU | 24ce418 |
| 1.50.0 | 2026-11-28 | Claude Code (cloud) | Confidentialité des documents : propriétaire, partage au sein du groupe, écran « Mes documents » | 0654c12 |
| 1.51.0 | 2026-11-28 | Claude Code (cloud) | Carnet de clients, historique des factures d'un client et annulation cloisonnés selon les règles des documents | f4aa5b5 |
| 1.52.0 | 2026-11-28 | Claude Code (cloud) | Attribution des factures à un compte (une à une, ou toutes les anciennes d'un coup) | fa6840d |
| 1.53.0 | 2026-11-28 | Claude Code (cloud) | Fiche descriptive du bien dans le rapport A4 ; fiche et valorisation enregistrées avec l'étude | 19ddfba |
| 1.54.0 | 2026-11-28 | Claude Code (cloud) | Fiche descriptive du bien reprise dans l'avis de valeur (descriptive, sans montant) | b1e11bc |
| 1.55.0 | 2026-11-28 | Claude Code (cloud) | Deux écosystèmes de comptes : cercle interne (visible de l'administrateur) / clients publics (données inaccessibles à l'administrateur) | c91fe37 |
| 1.56.0 | 2026-11-28 | Claude Code (cloud) | Assistance : signalement guidé (nature, partie concernée, gravité, captures), e-mail, liste administrateur | b5480fd |
| 1.57.0 | 2026-11-28 | Claude Code (cloud) | Statistiques d'usage (administrateur) : volumes, rythme, secteurs, types, groupes ; agrégats seuls pour les clients publics | `5d8a699` |
| 1.58.0 | 2026-11-28 | Claude Code (cloud) | Présentation & tarifs repensée : deux grilles + formule globale, aide « Lequel choisir ? », calcul de marge, prix lus sur la grille du compte | `9e1124e` |
| 1.59.0 | 2026-11-28 | Claude Code (cloud) | Références affichées aux initiales de l'auteur (clé inchangée) ; document d'un autre compte à l'identité de son auteur, mention d'édition | `f679dc6` |
| 1.59.1 | 2026-11-29 | Claude Code (cloud) | Référence d'étude : jour de création conservé à la réouverture et à la réimpression | `76581c5` |
| 1.60.0 | 2026-11-29 | Claude Code (cloud) | Référence d'étude fixe, sans destinataire ; l'administrateur peut changer l'auteur d'un dossier | `a63f771` |
| 1.60.1 | 2026-11-29 | Claude Code (cloud) | Initiales : fiches saisies « Nom Prénom », capitales = nom | `1a5e10f` |
| 1.60.2 | 2026-11-29 | Claude Code (cloud) | Mes documents : destinataire en bulle de couleur à côté de la référence | `4e6bf52` |
| 1.61.0 | 2026-11-29 | Claude Code (cloud) | Changer l'auteur d'un avis de valeur en ligne (avis + versions déplacés) | `0bb5cdd` |
| 1.61.1 | 2026-11-29 | Claude Code (cloud) | Avis transmis : copie locale de l'ancien auteur retirée, remise en ligne refusée | `aeaa15c` |
| 1.62.0 | 2026-11-29 | Claude Code (cloud) | Profils & modules : tous modifiables et supprimables sauf le complet ; comptes rattachés au profil complet | `7b439c6` |
| 1.62.1 | 2026-11-29 | Claude Code (cloud) | Étude rouverte : « Bien étudié » retrouve l'adresse ou la référence cadastrale | `5f2dc0e` |
| 1.63.0 | 2026-11-29 | Claude Code (cloud) | Fonctions confiées : gestion des comptes et facturation délégables par le super-administrateur, limites côté serveur | `646f1ee` |
| 1.63.1 | 2026-11-30 | Claude Code (cloud) | Étude rouverte puis relancée : même référence et même auteur (même commune) | `f674cc9` |
| 1.64.0 | 2026-11-30 | Claude Code (cloud) | Versions d'une étude : copie gardée avant chaque relance, tuile « Versions », reprise d'une copie | `87e5f0e` |
| 1.64.1 | 2026-11-30 | Claude Code (cloud) | Correction : redirection de /api/etude-versions placée avant la règle générale | `4458b22` |
| 1.64.2 | 2026-12-11 | Claude Code (cloud) | Fiche de compte vue par un délégué : bloc d'encaissement masqué | `45caa00` |
| 1.65.0 | 2026-12-11 | Claude Code (cloud) | Zonages réglementaires outre-mer : forêt publique, 50 pas, archéologie, zone agricole (971, 972, 973, 978) | `3ac14ca` |
| 1.66.0 | 2026-12-15 | Claude Code (cloud) | Carte interactive des aléas (PPRN Martinique, calques comme la carte de l'étude) ; zonages contrôlés sur toutes les parcelles du terrain | `a2be36f` |
| 1.67.0 | 2026-12-15 | Claude Code (cloud) | Potentiel constructible : zones du PPRN et zones A / N retirées, terrain restant, bouton d'implantation, références cadastrales et parcelles voisines ; carte des aléas hors Martinique (Géorisques) | `0d94b66` |
| 1.67.1 | 2026-12-16 | Claude Code (cloud) | Potentiel constructible : zones orange du PPRN retirées d'office (demande de l'utilisateur) | 2609832 |
| 1.68.0 | 2026-12-16 | Claude Code (cloud) | Estimation vénale : impact des contraintes avant / après ; valeur du terrain sur le total des parcelles ; tuile du bien analysé alignée | 2163617 |
| 1.69.0 | 2026-12-16 | Claude Code (cloud) | Avis de valeur : décote de contraintes du terrain reprise de l'étude (calcul, 5 ter, 7 ter, document) | 228c70a |
| 1.70.0 | 2026-12-16 | Claude Code (cloud) | Avis de valeur : reprise complète de l'étude (parcelles, potentiel, risques, carte PPRN, cellules vides complétées), bouton d'annonce à coche, « Valeur vénale retenue » et « Fourchette multi-méthodes » repensées, abattement de contenance partagé | 144ebdd |
| 1.71.0 | 2026-12-17 | Claude Code (cloud) | Étude : société qui signe les documents affichée dans le bandeau, lien vers Mes sociétés ; tableaux du potentiel constructible sur téléphone | 7245654 |
| 1.72.0 | 2026-12-17 | Claude Code (cloud) | Avis rouvert depuis « Mes avis & versions » ou récupéré en ligne : complété depuis l'étude affichée (même étude, avis du compte) | `e66305e` |
| 1.73.0 | 2026-12-17 | Claude Code (cloud) | Documents imprimés : carte des aléas telle qu'affichée à l'écran (vue, calques, contours, légende) dans le rapport A4, le récapitulatif et l'avis | `68616c9` |
| 1.74.0 | 2026-12-17 | Claude Code (cloud) | Estimation vénale : bouton « Faire une offre d'achat » (chaîne de la valeur, charges, marge, lettre d'offre), gardée avec l'étude | `9bad7d5` |
| 1.74.1 | 2026-12-17 | Claude Code (cloud) | Offre d'achat : montant en lettres, toutes les parcelles dans le titre, justification sans marge fantôme (arrondi vers le bas), prêt calculé depuis l'apport | `ea758af` |
| 1.75.0 | 2026-12-27 | Claude Code (cloud) | Archéologie (Martinique) : cartes PDF de la DAC ouvertes depuis la rubrique des zonages, les cinq communes listées | `d1ac933` |
| 1.76.0 | 2026-12-27 | Claude Code (cloud) | Archéologie : cartes PDF de Guadeloupe (24 communes), Saint-Martin et Guyane (2 communes) ouvertes depuis la rubrique des zonages | `278e2a6` |
| 1.77.0 | 2026-12-31 | Claude Code (cloud) | Permis et autorisations d'urbanisme délivrés sur la parcelle (base nationale Sitadel), affichés dans l'étude et le rapport | `6a626d7` |
| 1.77.1 | 2027-01-02 | Claude Code (cloud) | Avis de valeur : permis délivrés sur la parcelle repris de l'étude (rubrique Localisation et risques, et document) | `8bd8d45` |
| 1.77.2 | 2027-01-02 | Claude Code (cloud) | Avis de valeur : le champ des permis s'agrandit selon son texte | `40958b4` |
| 1.77.3 | 2027-01-02 | Claude Code (cloud) | Avis de valeur : champs Zones de risque et Zonages réglementaires à hauteur ajustée | (ce commit) |

## État des branches au 2026-11-16

- `app/main` : la production (`fidi-etude-marche-app.netlify.app`). Un push y déploie.
- `avis-refonte` : travail sur l'avis de valeur, suit la production.
- `credits-en-attente`, `credits-report`, `main` (local) : anciennes bases du débit des crédits, publié en 1.14.0. Ne plus en partir.

## Demandes ouvertes (message du 2026-11-15)

1. ~~Synthèse multi-méthodes (5 ter)~~ : fait en 1.12.0.
2. ~~Stratégie de prix (7 ter), comparatif ancien / neuf~~ : fait en 1.12.0.
3. ~~Recherche d'annonces similaires~~ : refaite en 1.15.0. À vérifier connecté en production (clé Brave).
4. ~~Débit des crédits~~ : publié en 1.14.0, péage désactivé. Avant `PAYWALL_ENABLED=true` : vérifications de `docs/CONCEPTION-DEBIT-PDF.md`.
5. ~~Carte : bulle détaillée au clic sur une parcelle~~ : fait en 1.16.0.

## Réutilisation de la carte interactive

Demandée le 2026-11-20, faite en 1.26.0 : la carte à fiche de parcelle sert maintenant aussi au choix de la parcelle dans « Nouvelle étude de marché » (bouton « Carte »). Le module `carte-parcelle.js` reste réutilisable dans une autre application (REA, Fiche découverte…) si l'utilisateur le demande.
