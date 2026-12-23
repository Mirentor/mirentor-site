// Partner pages: reveal, the map, the form.
import { initReveal } from './reveal.js';
import { pickTier, readEnv } from './tier.js';
const tier = pickTier(readEnv());
document.documentElement.classList.add(tier);
initReveal();
const map = document.querySelector('.ch07');
if (map) import('./chapters/ch07.js').then((m) => m.init(map, { tier, lang: document.documentElement.lang })).catch((err) => { map.dataset.moduleError = String(err.message || err); });
const form = document.querySelector('[data-partner-form]');
if (form) {
  const msg = form.querySelector('[data-msg]');
  const button = form.querySelector('[type="submit"]');
  const say = (text, bad) => { msg.textContent = text; msg.classList.toggle('is-err', !!bad); };
  // One id per filled form, so a second try after a lost answer never makes a second row.
  let id = crypto.randomUUID();
  let sending = false;
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (sending) return;
    if (!form.checkValidity()) {
      const bad = form.querySelector(':invalid');
      say(bad.validity.typeMismatch ? msg.dataset.mail : msg.dataset.req, true);
      bad.focus();
      return;
    }
    const body = { id, lang: document.documentElement.lang.slice(0, 2) };
    for (const [k, v] of new FormData(form)) body[k] = String(v).trim();
    const visit = window.mirentorVisita?.();
    if (visit) body.visit = visit;
    sending = true;
    button.disabled = true;
    say(msg.dataset.send);
    let status = 0;
    try { status = (await fetch(form.dataset.api, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).status; } catch { /* offline or blocked */ }
    sending = false;
    button.disabled = false;
    if (status === 200 || status === 202) { form.reset(); id = crypto.randomUUID(); say(msg.dataset.done); } else say(status === 400 ? msg.dataset.mail : msg.dataset.err, true);
  });
}
