// Bandeau de l'étude après analyse : « Pour qui est cette étude ? » (client ou essai, contact compact) et tableau des actions.
// Le nom reste dans #inputDestinataire (lu par la référence, le rapport, l'avis, la sauvegarde). L'e-mail et le téléphone servent à
// pré-remplir la facture et l'avis ; « Mémoriser » range le contact dans la liste commune « fidi:clients » (étude, avis, facture).
// Rien n'est envoyé au serveur depuis ce module.
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var CLE = 'fidi:clients';
  function clients() { try { var a = JSON.parse(localStorage.getItem(CLE) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; } }
  function tous() { return typeof window.etudeAllClients === 'function' ? window.etudeAllClients() : clients(); }
  var norme = function (s) { return String(s || '').trim().toLowerCase().replace(/\s+/g, ' '); };
  function nature() { var t = $('etudeNatureTest'); return t && t.checked ? 'test' : 'client'; }
  function dire(texte, erreur) { var e = $('eaEtat'); if (!e) return; e.textContent = texte || ''; e.style.color = erreur ? '#a12020' : ''; }

  // Contact courant, lu par la facture (facture.js) : { nature, nom, email, telephone }.
  window.fidiEtudeContact = function () {
    return { nature: nature(), nom: nature() === 'test' ? '' : (($('inputDestinataire') || {}).value || '').trim(),
      email: (($('etudeContactEmail') || {}).value || '').trim(), telephone: (($('etudeContactTel') || {}).value || '').trim() };
  };

  function appliquerNature() {
    var test = nature() === 'test', champs = $('eaChamps'), note = $('eaNoteTest'), dest = $('inputDestinataire');
    if (champs) champs.classList.toggle('d-none', test);
    if (note) note.classList.toggle('d-none', !test);
    if (dest) {
      if (test) { if (dest.value) dest.dataset.eaAvant = dest.value; dest.value = ''; }
      else if (!dest.value && dest.dataset.eaAvant) { dest.value = dest.dataset.eaAvant; }
      dest.dispatchEvent(new Event('input', { bubbles: true }));
    }
    dire('');
  }
  // Un nom déjà mémorisé ramène son e-mail et son téléphone (sans écraser une saisie).
  function completer() {
    var dest = $('inputDestinataire'); if (!dest) return;
    var n = norme(dest.value); if (!n) return;
    var c = tous().filter(function (x) { return norme(x.nom) === n || norme(x.label) === n; })[0];
    if (!c) return;
    var em = $('etudeContactEmail'), tel = $('etudeContactTel');
    if (em && !em.value && c.email) em.value = c.email;
    if (tel && !tel.value && c.telephone) tel.value = c.telephone;
  }
  function memoriser() {
    var c = window.fidiEtudeContact();
    if (!c.nom) { dire('Indiquez d\'abord le nom du contact.', true); var d = $('inputDestinataire'); if (d) d.focus(); return; }
    if (c.email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(c.email)) { dire('Adresse e-mail invalide.', true); return; }
    var liste = clients(), n = norme(c.nom);
    var i = -1; liste.forEach(function (x, k) { if (norme(x.nom) === n || norme(x.label) === n) i = k; });
    if (i >= 0) { if (c.email) liste[i].email = c.email; if (c.telephone) liste[i].telephone = c.telephone; }
    else liste.push({ id: 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), label: c.nom.slice(0, 80), nom: c.nom, email: c.email, telephone: c.telephone, source: 'local' });
    try { localStorage.setItem(CLE, JSON.stringify(liste)); } catch (e) { dire('Ce navigateur refuse d\'enregistrer le contact.', true); return; }
    if (typeof window.etudeRefreshDatalist === 'function') window.etudeRefreshDatalist();
    dire(i >= 0 ? 'Contact mis à jour.' : 'Contact mémorisé : il vous sera proposé dans vos prochaines études, avis et factures.');
  }
  // Société qui signe les documents de l'étude (rapport, récapitulatif, e-mails) : société par défaut du compte,
  // ou celle de l'auteur quand l'étude affichée est celle d'un autre compte. Pur : testé sans navigateur.
  function signature(marque, opt) {
    opt = opt || {};
    var l = (marque && marque.emetteurs) || [], co = (marque && marque.coordonnees) || {};
    var e = l.filter(function (x) { return x.id === marque.emetteurDefaut; })[0] || l[0];
    var declaree = !!(e && e.raisonSociale);
    var nom = declaree ? e.raisonSociale : (co.raisonSociale || (marque && marque.enseigne) || '');
    var r = { nom: nom, declaree: declaree, nombre: l.length, autre: !!opt.auteur, action: '', detail: '' };
    if (opt.auteur) { r.detail = 'société de l\'auteur de l\'étude, ' + opt.auteur; return r; }
    if (!declaree) { r.detail = 'aucune société déclarée dans votre compte'; r.action = 'Déclarer ma société'; return r; }
    r.detail = l.length > 1 ? 'société par défaut de votre compte, parmi ' + l.length : 'société de votre compte';
    r.action = l.length > 1 ? 'Changer de société' : 'Modifier';
    return r;
  }
  var ech = function (t) { return String(t == null ? '' : t).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  function afficherSignature() {
    var p = $('eaSigne'); if (!p || !window.Marque) return;
    var d = window.__fidiData || {}, moi = '';
    try { moi = String(window.Compte.state.user.email || '').toLowerCase(); } catch (e) {}
    var autre = d.__auteurEmail && moi && String(d.__auteurEmail).toLowerCase() !== moi;
    // Étude d'un autre compte : sa charte est chargée par reopenEtude ; tant qu'elle ne l'est pas, Marque.document() rend la mienne.
    var s = signature(autre ? window.Marque.document() : window.Marque.get(), { auteur: autre ? (d.__auteur || 'un autre compte') : '' });
    if (!s.nom) { p.classList.add('d-none'); return; }
    p.innerHTML = '<i class="bi bi-pen"></i> Documents signés par <b>' + ech(s.nom) + '</b> <span class="ea-signe-detail">(' + ech(s.detail) + ')</span>' +
      (s.action ? ' <button type="button" class="ea-signe-lien" id="eaSigneLien">' + ech(s.action) + '</button>' : '');
    p.classList.remove('d-none');
    var b = $('eaSigneLien');
    if (b) b.addEventListener('click', function () { if (window.Compte) { window.Compte.open(); setTimeout(function () { window.Compte.rubrique('tabSocietes'); }, 250); } });
  }
  window.FidiEtudeActions = { signature: signature, afficherSignature: afficherSignature };
  function demarrer() {
    if (!$('etudeActions')) return;
    document.addEventListener('marque:change', afficherSignature);
    document.addEventListener('fidi:compte', afficherSignature);
    var panneau = $('results-panel');
    if (panneau && window.MutationObserver) new MutationObserver(afficherSignature).observe(panneau, { attributes: true, attributeFilter: ['class', 'style'] });
    var titre = $('res-titre');   // le titre change à chaque étude affichée ou rouverte
    if (titre && window.MutationObserver) new MutationObserver(afficherSignature).observe(titre, { childList: true, characterData: true, subtree: true });
    afficherSignature();
    ['etudeNatureClient', 'etudeNatureTest'].forEach(function (id) { var r = $(id); if (r) r.addEventListener('change', appliquerNature); });
    var dest = $('inputDestinataire');
    if (dest) { dest.addEventListener('change', completer); dest.addEventListener('blur', completer); dest.addEventListener('input', function () { dire(''); }); }
    var m = $('etudeContactMemo'); if (m) m.addEventListener('click', memoriser);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', demarrer); else demarrer();
})();
