
const ORDER = ['business', 'workers', 'industry', 'city', 'country', 'site_wifi', 'site_lead', 'contact', 'email', 'whatsapp', 'pay_ack'];
const REQUIRED = ORDER.filter((n) => n !== 'whatsapp');
const RANGES = { lt10: 'ch09_range_lt10', '10-49': 'ch09_range_10_49', '50-199': 'ch09_range_50_199', '200-999': 'ch09_range_200_999', gt1000: 'ch09_range_gt1000' };
const ALIASES = { PA: ['panama'], CO: ['colombia'], PE: ['peru'], MX: ['mexico'], BR: ['brasil', 'brazil'], US: ['united states', 'estados unidos', 'usa', 'us', 'eeuu', 'ee uu', 'ee. uu.', 'ee.uu.'] };
const EMAIL = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/;
const EASE_OUT = 'cubic-bezier(0.22, 1, 0.36, 1)';
const CORNER = [[-8, -8], [8, -8], [8, 8], [-8, 8]];
const LOCK = 'cubic-bezier(0.34, 1.56, 0.64, 1)';
const TRACK = 'cubic-bezier(0.2, 0.8, 0.2, 1)';
const JOINT_MS = 160;
const BONE_MS = 320;
const STAGGER_MS = 60;

const norm = (s) => String(s ?? '').trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

export function parseWorkers(raw) {
  const s = String(raw ?? '').trim();
  if (/^\d+$/.test(s)) return Number(s);
  if (/^\d{1,3}([.,\s]\d{3})+$/.test(s)) return Number(s.replace(/[.,\s]/g, ''));
  return NaN;
}

export const outOfRange = (n) => Number.isInteger(n) && n > 0 && n > 5000;

export function check(name, value) {
  const v = typeof value === 'string' ? value.trim() : value;
  switch (name) {
    case 'workers': {
      if (!v) return 'workers';
      const n = parseWorkers(v);
      return Number.isInteger(n) && n > 0 ? '' : 'workers_num';
    }
    case 'email': return !v ? 'email' : EMAIL.test(v) ? '' : 'email_format';
    case 'whatsapp': return !v || /^(\+|00)[1-9]\d{7,14}$/.test(v.replace(/[\s().-]/g, '')) ? '' : 'whatsapp';
    case 'pay_ack': return v ? '' : 'pay';
    default: return v ? '' : name;
  }
}

export function drawCheck(svg, delay = 0) {
  const bones = [...svg.querySelectorAll('.ch09-tick-bone')];
  const anims = [];
  let at = delay;
  svg.querySelectorAll('.ch09-tick-j').forEach((joint, i) => {
    anims.push(joint.animate([{ transform: 'scale(0.4)', opacity: 0 }, { transform: 'scale(1)', opacity: 1 }], { duration: JOINT_MS, delay: at, easing: LOCK, fill: 'backwards' }));
    if (!bones[i]) return;
    anims.push(bones[i].animate([{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], { duration: BONE_MS, delay: at + STAGGER_MS, easing: TRACK, fill: 'backwards' }));
    at += STAGGER_MS + BONE_MS - 80;
  });
  return anims;
}

export function init(el, { tier = 'full', strings = {} } = {}) {
  const form = el.querySelector('[data-form]');
  const card = el.querySelector('[data-card]');
  const done = el.querySelector('[data-done]');
  if (!form || !card || !done) return;
  const $ = (sel) => el.querySelector(sel);
  const t = (key, vars = {}) => (strings[key] || '').replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? '');
  const motion = () => tier !== 'still' && !matchMedia('(prefers-reduced-motion: reduce)').matches;
  const input = (name) => form.elements.namedItem(name);
  const group = (name) => el.querySelector(`[data-field="${name}"] [role="radiogroup"]`);
  const mark = (name) => group(name) || input(name);
  const focusOf = (name) => (group(name) ? group(name).querySelector('input') : input(name));
  const invalid = (name) => mark(name).getAttribute('aria-invalid') === 'true';
  const valueOf = (name) => {
    if (group(name)) return group(name).querySelector('input:checked')?.value || '';
    return input(name).type === 'checkbox' ? input(name).checked : input(name).value;
  };
  const touched = new Set();
  let tried = false;
  let payAnswer = '';

  form.noValidate = true;
  const summary = $('[data-summary]');
  const ticks = [...el.querySelectorAll('.ch09-ticks s')];
  const count = $('[data-count]');
  const note = $('[data-workers-note]');
  const hint = $('[data-workers-hint]');
  const payNote = $('[data-pay-note]');
  const prefillMsg = $('[data-prefill-msg]');
  const dot = $('.ch09-dot');

  function validate(name) {
    const key = check(name, valueOf(name));
    const box = $(`[data-err="${name}"]`);
    mark(name).setAttribute('aria-invalid', key ? 'true' : 'false');
    if (box) { box.textContent = key ? t(`ch09_err_${key}`) : ''; box.hidden = !key; }
    return key;
  }

  function meter() {
    const ok = REQUIRED.filter((n) => !check(n, valueOf(n))).length;
    ticks.forEach((s, i) => s.classList.toggle('is-on', i < ok));
    if (count) count.textContent = `${ok} / ${REQUIRED.length}`;
  }

  function sizeNote() {
    note.hidden = !outOfRange(parseWorkers(input('workers').value));
  }

  const tag = (name, on) => $(`[data-field="${name}"]`)?.classList.toggle('is-prefilled', on);

  function recount() {
    if (!tried) return;
    const n = ORDER.filter(invalid).length;
    const text = !n ? '' : n === 1 ? t('ch09_err_summary_one') : t('ch09_err_summary_many', { n });
    if (summary.textContent !== text) summary.textContent = text;
  }

  const payHint = () => { if (payAnswer === 'yes') payNote.hidden = input('pay_ack').checked; };

  form.addEventListener('input', (e) => {
    const { name } = e.target;
    if (!ORDER.includes(name)) return;
    touched.add(name);
    tag(name, false);
    if (name === 'workers') { hint.hidden = true; if (!outOfRange(parseWorkers(e.target.value))) note.hidden = true; }
    if (invalid(name)) validate(name);
    meter();
    recount();
  });
  form.addEventListener('change', (e) => {
    const { name } = e.target;
    if (!ORDER.includes(name)) return;
    touched.add(name);
    if (e.target.tagName === 'SELECT') tag(name, false);
    if (invalid(name) || ((e.target.type === 'checkbox' || e.target.type === 'radio') && tried)) validate(name);
    if (name === 'pay_ack') payHint();
    meter();
    recount();
  });
  form.addEventListener('focusout', (e) => {
    const { name } = e.target;
    if (!ORDER.includes(name) || !touched.has(name)) return;
    validate(name);
    if (name === 'workers') sizeNote();
    recount();
  });

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    tried = true;
    const bad = ORDER.filter((n) => validate(n));
    sizeNote();
    meter();
    if (bad.length) {
      summary.textContent = bad.length === 1 ? t('ch09_err_summary_one') : t('ch09_err_summary_many', { n: bad.length });
      focusOf(bad[0]).focus();
      return;
    }
    summary.textContent = '';
    if (form.dataset.api) send();
  });

  const ID_KEY = 'mirentor:wl-id';
  const submit = $('.ch09-submit');
  let sending = false;
  function entryId() {
    let id = '';
    try { id = sessionStorage.getItem(ID_KEY) || ''; } catch { /* storage blocked: a fresh id per try */ }
    if (!id) {
      id = crypto.randomUUID();
      try { sessionStorage.setItem(ID_KEY, id); } catch { /* storage blocked */ }
    }
    return id;
  }
  async function send() {
    if (sending) return;
    sending = true;
    const label = submit.textContent;
    submit.disabled = true;
    submit.textContent = t('ch09_submit_sending');
    const body = { id: entryId(), lang: document.documentElement.lang.slice(0, 2) };
    for (const name of ORDER) body[name] = name === 'pay_ack' ? (input(name).checked ? 'yes' : '') : String(valueOf(name)).trim();
    body.website = input('website')?.value || '';
    try { const ref = sessionStorage.getItem('mirentor:ref') || ''; if (/^[a-z0-9]{6}$/.test(ref)) body.ref = ref; } catch { /* storage blocked */ }
    const visit = window.mirentorVisita?.(); // where this visit came from (js/medicion.js); none when measuring is off
    if (visit) body.visit = visit;
    let ok = false;
    try {
      const r = await fetch(form.dataset.api, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      ok = r.ok;
    } catch { /* offline or blocked: same message as a server error */ }
    sending = false;
    submit.disabled = false;
    submit.textContent = label;
    if (!ok) { summary.textContent = t('ch09_err_send'); return; }
    try { sessionStorage.removeItem(ID_KEY); } catch { /* storage blocked */ }
    turnOn();
  }

  function turnOn() {
    const city = input('city').value.trim();
    $('[data-done-text]').textContent = t('ch09_done_text', { business: input('business').value.trim(), city });
    card.classList.add('is-rec');
    $('[data-status="idle"]').hidden = true;
    $('[data-status="rec"]').hidden = false;
    const show = () => {
      form.hidden = true;
      done.hidden = false;
      done.focus({ preventScroll: true });
      const head = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--header-h')) || 64;
      if (card.getBoundingClientRect().top < head) card.scrollIntoView({ block: 'start', behavior: motion() ? 'smooth' : 'auto' });
    };
    if (!motion()) { show(); return; }
    dot.animate([{ transform: 'scale(0.4)', opacity: 0 }, { transform: 'scale(1)', opacity: 1 }], { duration: 240, easing: EASE_OUT });
    dot.animate([{ opacity: 1 }, { opacity: 1, offset: 0.5 }, { opacity: 0.35, offset: 0.62 }, { opacity: 0.35, offset: 0.88 }, { opacity: 1 }], { duration: 1000, delay: 240, iterations: 3 });
    el.querySelectorAll('.ch09-corners i').forEach((c, i) => c.animate(
      [{ transform: 'none' }, { transform: `translate(${CORNER[i][0]}px, ${CORNER[i][1]}px)`, offset: 1 / 3, easing: EASE_OUT }, { transform: 'none' }],
      { duration: 360, easing: EASE_OUT },
    ));
    form.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 160, easing: EASE_OUT }).finished.then(() => {
      show();
      done.animate([{ opacity: 0, transform: 'translateY(12px)' }, { opacity: 1, transform: 'none' }], { duration: 360, easing: EASE_OUT });
      const tick = done.querySelector('.ch09-tick');
      if (tick) drawCheck(tick, 120); // the first joint locks while the result is still rising
    });
  }

  function reopen(focus) {
    card.classList.remove('is-rec');
    $('[data-status="idle"]').hidden = false;
    $('[data-status="rec"]').hidden = true;
    done.hidden = true;
    form.hidden = false;
    if (focus) input('business').focus();
  }
  $('[data-edit]').addEventListener('click', () => reopen(true));

  function countryCode(code, name) {
    const sel = input('country');
    const options = [...sel.options].map((o) => o.value);
    const c = String(code ?? '').toUpperCase();
    if (c && options.includes(c)) return c;
    const n = norm(name);
    if (!n) return '';
    for (const [k, list] of Object.entries(ALIASES)) if (list.includes(n)) return k;
    const hit = [...sel.options].find((o) => o.value && norm(o.textContent) === n);
    return hit ? hit.value : 'other';
  }
  function put(name, value) {
    input(name).value = value;
    tag(name, true);
    if (tried || input(name).getAttribute('aria-invalid') === 'true') validate(name);
  }
  window.addEventListener('mirentor:prefill', (e) => {
    const d = e.detail || {};
    if (form.hidden) reopen(false);
    let filled = 0;
    if (d.industry && [...input('industry').options].some((o) => o.value && o.value === d.industry)) { put('industry', d.industry); filled++; }
    const w = String(d.workers ?? '').trim();
    if (/^\d+$/.test(w)) { put('workers', w); hint.hidden = true; sizeNote(); filled++; }
    else if (RANGES[w]) { hint.textContent = t('ch09_prefill_workers', { range: t(RANGES[w]) }); hint.hidden = false; }
    if (d.city && String(d.city).trim()) { put('city', String(d.city).trim()); filled++; }
    const code = countryCode(d.countryCode, d.country);
    if (code) { put('country', code); filled++; }
    if (['yes', 'unsure', 'no'].includes(d.pay)) { payAnswer = d.pay; payNote.textContent = t(`ch09_prefill_pay_${d.pay}`); payNote.hidden = false; payHint(); }
    prefillMsg.textContent = filled ? t('ch09_prefill_msg') : '';
    meter();
    recount();
  });

  meter();
  sizeNote();
  el.dataset.ready = 'true';
}
