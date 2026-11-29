// Versions d'une étude : la copie de ce qui était à l'écran est gardée avant qu'une relance n'en remplace le contenu (/api/etude-versions).
// Tuile « Versions » du bandeau de l'étude (#btnVersionsEtude), visible quand l'étude affichée en a ; on y revoit une copie, et
// « Sauvegarder » la remet alors à la place de la version actuelle — qui est elle-même gardée avant d'être remplacée.
(function () {
  'use strict';
  var API = '/api/etude-versions';
  var etat = { ref: '', versions: [] };
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function appel(methode, params, corps) {
    var url = API + (params ? '?' + Object.keys(params).map(function (k) { return k + '=' + encodeURIComponent(params[k]); }).join('&') : '');
    var o = { method: methode, credentials: 'same-origin', headers: { 'Accept': 'application/json' } };
    if (corps) { o.headers['Content-Type'] = 'application/json'; o.body = JSON.stringify(corps); }
    return fetch(url, o).then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { j = j || {}; j.ok = r.ok; j.code = r.status; return j; }); })
      .catch(function () { return { ok: false, code: 0, error: 'Connexion impossible.' }; });
  }
  function quand(ts) { var d = new Date(Number(ts)); return isNaN(d) ? '' : d.toLocaleDateString('fr-FR') + ' à ' + d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }); }
  function euros(n) { return n == null ? '' : Number(n).toLocaleString('fr-FR') + ' €'; }

  function tuile() {
    var b = document.getElementById('btnVersionsEtude'); if (!b) return;
    var n = etat.versions.length;
    b.classList.toggle('d-none', !n);
    var s = b.querySelector('small'); if (s) s.textContent = n > 1 ? n + ' copies gardées' : '1 copie gardée';
  }
  // Lit les copies de l'étude (ref vide : aucune étude suivie, la tuile disparaît).
  function actualiser(ref) {
    etat.ref = ref || ''; etat.versions = []; tuile(); bandeau('');
    if (!ref) return Promise.resolve([]);
    return appel('GET', { ref: ref }).then(function (r) { if (etat.ref !== ref) return []; etat.versions = (r.ok && r.versions) || []; tuile(); return etat.versions; });
  }
  // Dépose une copie { data, inputs }. Jamais bloquant pour l'écran : un échec est seulement signalé.
  function garder(ref, copie, motif) {
    if (!ref || !copie || !copie.data) return Promise.resolve({ ok: false });
    var envoi; try { envoi = JSON.parse(JSON.stringify({ data: copie.data, inputs: copie.inputs || {} })); } catch (e) { return Promise.resolve({ ok: false }); }
    return appel('POST', null, { action: 'garder', ref: ref, data: envoi, motif: motif || 'relance' }).then(function (r) {
      if (r.ok) { if (etat.ref === ref || !etat.ref) actualiser(ref); }
      else if (r.code !== 404) bandeau('La version précédente n\'a pas pu être gardée (' + (r.error || 'erreur') + ').', true);
      return r;
    });
  }
  // Avant qu'une copie revue ne soit enregistrée à la place de la version actuelle : celle-ci est gardée à son tour.
  function garderActuelle(ref) {
    return fetch('/api/notion-get?kind=etude&ref=' + encodeURIComponent(ref), { credentials: 'same-origin' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) { var s = j && j.data; if (!s) return { ok: false }; return garder(ref, { data: s.data || s, inputs: s.inputs || {} }, 'reprise'); })
      .catch(function () { return { ok: false }; });
  }

  function bandeau(texte, erreur) {
    var z = document.getElementById('evBandeau'); if (!z) return;
    z.textContent = texte || ''; z.classList.toggle('d-none', !texte); z.classList.toggle('ev-erreur', !!erreur);
  }

  function ligne(v) {
    var detail = [v.adresse, v.type, v.surface ? v.surface + ' m²' : '', euros(v.estimation)].filter(Boolean).join(' · ');
    return '<li class="ev-ligne"><div class="ev-texte"><b>' + esc(quand(v.ts)) + '</b>' +
      '<span>' + esc(v.motif === 'reprise' ? 'Gardée avant la reprise d\'une copie' : 'Gardée avant une relance') + (v.par ? ' · ' + esc(v.par) : '') + '</span>' +
      (detail ? '<span>' + esc(detail) + '</span>' : '') + '</div>' +
      '<div class="ev-actions"><button type="button" class="btn btn-sm btn-primary" data-ev="voir" data-id="' + esc(v.id) + '">Voir</button>' +
      '<button type="button" class="btn btn-sm btn-outline-danger" data-ev="supprimer" data-id="' + esc(v.id) + '" aria-label="Supprimer cette copie" title="Supprimer cette copie"><i class="bi bi-trash"></i></button></div></li>';
  }
  function corps() {
    return '<p class="ev-aide">Avant chaque relance d\'une étude rouverte, ce qui était à l\'écran est gardé ici (dix copies au plus). « Voir » affiche une copie ; ' +
      '« Sauvegarder » la remet ensuite à la place de la version actuelle, qui est gardée à son tour.</p>' +
      '<div id="evMessage" class="ev-message d-none" role="status"></div>' +
      (etat.versions.length ? '<ul class="ev-liste">' + etat.versions.map(ligne).join('') + '</ul>' : '<p class="ev-vide">Aucune copie pour cette étude.</p>');
  }
  function fermer() { var el = document.getElementById('evModal'); var m = el && window.bootstrap && bootstrap.Modal.getInstance(el); if (m) m.hide(); }
  function message(t) { var z = document.getElementById('evMessage'); if (z) { z.textContent = t; z.classList.toggle('d-none', !t); } }

  function clic(e) {
    var b = e.target.closest('[data-ev]'); if (!b) return;
    var id = b.getAttribute('data-id'), ref = etat.ref;
    if (b.getAttribute('data-ev') === 'supprimer') {
      if (!window.confirm('Supprimer cette copie ? Elle ne pourra pas être retrouvée.')) return;
      b.disabled = true;
      appel('POST', null, { action: 'supprimer', ref: ref, id: id }).then(function (r) {
        if (!r.ok) { b.disabled = false; message(r.error || 'Suppression impossible.'); return; }
        actualiser(ref).then(function () { var z = document.getElementById('evCorps'); if (z) z.innerHTML = corps(); });
      });
      return;
    }
    b.disabled = true;
    appel('GET', { ref: ref, id: id }).then(function (r) {
      if (!r.ok || !r.data) { b.disabled = false; message(r.error || 'Cette copie n\'a pas pu être lue.'); return; }
      var v = etat.versions.filter(function (x) { return x.id === id; })[0] || { ts: id };
      var er = window.__fidiEtudeRouverte || {}, moi = ''; try { moi = window.Compte.state.user.email || ''; } catch (e2) {}
      fermer();
      // Même chemin qu'une réouverture, avec le contenu de la copie ; l'auteur reste celui de l'étude.
      window.reopenEtude(ref, { data: r.data, proprietaire: er.auteurEmail || moi, proprietaire_nom: er.auteur || '' }).then(function () {
        if (window.__fidiData) window.__fidiData.__versionAncienne = id;
        etat.ref = ref; appel('GET', { ref: ref }).then(function (l) { etat.versions = (l.ok && l.versions) || etat.versions; tuile(); });
        bandeau('Copie du ' + quand(v.ts) + ' affichée. « Sauvegarder » la remet à la place de la version actuelle ; sinon rouvrez l\'étude depuis vos documents.');
      });
    });
  }

  function ouvrir() {
    if (!window.bootstrap || !etat.ref) return;
    var vieux = document.getElementById('evModal'); if (vieux) vieux.remove();
    var el = document.createElement('div');
    el.className = 'modal fade'; el.id = 'evModal'; el.tabIndex = -1; el.setAttribute('aria-labelledby', 'evTitre');
    el.innerHTML = '<div class="modal-dialog modal-dialog-scrollable"><div class="modal-content"><div class="modal-header"><h5 class="modal-title" id="evTitre"><i class="bi bi-clock-history me-2"></i>Versions de l\'étude</h5>' +
      '<button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Fermer"></button></div><div class="modal-body" id="evCorps">' + corps() + '</div></div></div>';
    document.body.appendChild(el);
    el.addEventListener('click', clic);
    el.addEventListener('hidden.bs.modal', function () { el.remove(); });
    new bootstrap.Modal(el).show();
  }

  window.FidiEtudeVersions = { actualiser: actualiser, garder: garder, garderActuelle: garderActuelle, ouvrir: ouvrir };
})();
