// First-party measurement, no cookies. A random id in sessionStorage joins the pages of one visit and goes away with
// the tab. Sent to the waitlist service's POST /api/event: page, language, source, campaign and what was used
// (calculator, fit check, sign-up button, a form started). Nothing is sent for bots or when the browser asks not to
// be tracked. Ad pixels (medicion.config.js) stay off until an id is set, and then load only after consent.
(function () {
  var cfg = window.MIRENTOR_MEDICION || {}, nav = navigator, doc = document;
  var bot = /bot|crawl|spider|slurp|lighthouse|headless|preview/i.test(nav.userAgent);
  var optOut = nav.globalPrivacyControl === true || nav.doNotTrack === '1' || window.doNotTrack === '1';
  var KEY = 'mirentor:visita', visit = null;
  var clean = function (v) { v = String(v || '').toLowerCase().slice(0, 60); return /^[a-z0-9 ._-]+$/.test(v) ? v : ''; };
  var here = function () { return location.pathname.replace(/index\.html$/, '').slice(0, 100); };

  if (cfg.api && !bot && !optOut) {
    try { visit = JSON.parse(sessionStorage.getItem(KEY) || 'null'); } catch (e) {}
    if (!visit || !/^[0-9a-f]{16}$/.test(visit.v)) {
      var q = new URLSearchParams(location.search), host = '';
      try { host = doc.referrer ? new URL(doc.referrer).hostname.replace(/^www\./, '') : ''; } catch (e) {}
      if (host === location.hostname.replace(/^www\./, '')) host = '';
      visit = {
        v: Array.prototype.map.call(crypto.getRandomValues(new Uint8Array(8)), function (b) { return (b + 256).toString(16).slice(1); }).join(''),
        s: clean(q.get('utm_source')) || clean(host) || (/[?&]c=/.test(location.search) || sessionStorageHas('mirentor:ref') ? 'correo' : 'directo'),
        m: clean(q.get('utm_medium')), c: clean(q.get('utm_campaign')), l: here(),
      };
      try { sessionStorage.setItem(KEY, JSON.stringify(visit)); } catch (e) {}
    }
  }
  function sessionStorageHas(k) { try { return !!sessionStorage.getItem(k); } catch (e) { return false; } }

  /** What the forms attach: where this visit came from. Null when it is not measured. */
  window.mirentorVisita = function () { return visit ? { v: visit.v, s: visit.s, m: visit.m, c: visit.c, l: visit.l } : null; };

  var once = {};
  function send(e) {
    if (!visit || (e !== 'view' && once[e])) return;
    once[e] = true;
    var body = JSON.stringify({ v: visit.v, e: e, p: here(), g: doc.documentElement.lang.slice(0, 2), s: visit.s, m: visit.m, c: visit.c });
    try { if (!nav.sendBeacon || !nav.sendBeacon(cfg.api, body)) fetch(cfg.api, { method: 'POST', body: body, keepalive: true }).catch(function () {}); } catch (x) {}
  }
  if (visit) {
    // Counted once the page is on screen for a second: a visitor lang-auto sends to another language is counted there.
    var t, seen = function () { clearTimeout(t); if (!once.view && doc.visibilityState === 'visible') t = setTimeout(function () { send('view'); }, 1000); };
    doc.addEventListener('visibilitychange', seen); seen();
    doc.addEventListener('input', function (ev) {
      var el = ev.target;
      if (!ev.isTrusted || !el.closest) return;
      if (el.closest('[data-v2="calc"]')) send('calc');
      else if (el.closest('[data-fit]')) send('fit');
      else if (el.closest('[data-form]')) send('form_signup');
      else if (el.closest('[data-partner-form]')) send('form_partner');
    }, true);
    doc.addEventListener('click', function (ev) {
      var el = ev.target.closest && ev.target.closest('a[href], [data-step]');
      if (!el) return;
      if (el.matches('[data-step]')) { if (el.closest('[data-v2="calc"]')) send('calc'); return; }
      var h = el.getAttribute('href');
      if (/#registro$/.test(h)) send(h === '#registro' && doc.querySelector('[data-partner-form]') ? 'cta_partner' : 'cta_signup');
    }, true);
  }

  // ---- ad pixels: nothing below runs until an id is set ----
  var ads = !bot && !optOut && (cfg.metaPixelId || cfg.googleTagId);
  if (!ads) return;
  var CK = 'mirentor:anuncios', choice = null;
  try { choice = localStorage.getItem(CK); } catch (e) {}
  if (choice === 'si') return load();
  if (choice === 'no') return;
  var T = {
    es: ['Usamos cookies de Meta y Google solo para mostrarte anuncios de Mirentor. ¿Las aceptas?', 'Aceptar', 'No, gracias', 'Aviso de cookies'],
    en: ['We use Meta and Google cookies only to show you Mirentor ads. Do you accept them?', 'Accept', 'No, thanks', 'Cookie notice'],
    pt: ['Usamos cookies da Meta e do Google só para mostrar anúncios da Mirentor a você. Você aceita?', 'Aceitar', 'Não, obrigado', 'Aviso de cookies'],
  }[doc.documentElement.lang.slice(0, 2)];
  var box = doc.createElement('div');
  box.setAttribute('role', 'region'); box.setAttribute('aria-label', T[3]);
  box.style.cssText = 'position:fixed;left:16px;right:16px;bottom:16px;z-index:90;max-width:560px;padding:16px;background:#1b1d20;color:#f3f1ec;border:1px solid #555;font:15px/1.45 sans-serif;display:flex;flex-wrap:wrap;gap:12px;align-items:center';
  var p = doc.createElement('p'); p.textContent = T[0]; p.style.cssText = 'margin:0;flex:1 1 280px'; box.appendChild(p);
  [['si', T[1]], ['no', T[2]]].forEach(function (b) {
    var el = doc.createElement('button'); el.type = 'button'; el.textContent = b[1];
    el.style.cssText = 'min-height:44px;padding:0 16px;font:inherit;cursor:pointer;background:transparent;color:inherit;border:1px solid #f3f1ec';
    el.addEventListener('click', function () { try { localStorage.setItem(CK, b[0]); } catch (e) {} box.remove(); if (b[0] === 'si') load(); });
    box.appendChild(el);
  });
  doc.body.appendChild(box);

  function add(src) { var s = doc.createElement('script'); s.async = true; s.src = src; doc.head.appendChild(s); }
  function load() {
    if (cfg.metaPixelId) {
      var f = window.fbq = function () { f.callMethod ? f.callMethod.apply(f, arguments) : f.queue.push(arguments); };
      window._fbq = f; f.push = f; f.loaded = true; f.version = '2.0'; f.queue = [];
      add('https://connect.facebook.net/en_US/fbevents.js');
      f('init', String(cfg.metaPixelId)); f('track', 'PageView');
    }
    if (cfg.googleTagId) {
      window.dataLayer = window.dataLayer || [];
      window.gtag = function () { window.dataLayer.push(arguments); };
      add('https://www.googletagmanager.com/gtag/js?id=' + encodeURIComponent(cfg.googleTagId));
      window.gtag('js', new Date()); window.gtag('config', String(cfg.googleTagId));
    }
  }
})();
