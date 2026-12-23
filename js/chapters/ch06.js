
const STEPS = ['industry', 'workers', 'pay', 'city'];
const COUNTRY_CODE = { panama: 'PA', medellin: 'CO', cdmx: 'MX', sf: 'US', chicago: 'US', saopaulo: 'BR' };
const VERDICT = STEPS.length;
const ADVANCE_MS = 280;
const ENTER_MS = 240;
const EASE_OUT = 'cubic-bezier(0.22, 1, 0.36, 1)';
const LOCK = 'cubic-bezier(0.34, 1.56, 0.64, 1)';
const TRACK = 'cubic-bezier(0.2, 0.8, 0.2, 1)';
const JOINT_MS = 160;
const BONE_MS = 320;
const SWEEP_MS = 700;
const LET_GO_MS = 120; // the card's corners step out before they lock back, as the hero's viewfinder does
const CORNER_OUT = [[-12, -12], [12, -12], [12, 12], [-12, 12]]; // top left, top right, bottom right, bottom left
const pad = (n) => String(n).padStart(2, '0');
const typeMs = (value) => Math.min(300, 40 + [...value].length * 14);

export function verdict({ industry, workers, pay }) {
  if (pay === 'no') return { level: 'notyet', reason: 'pay', checks: [] };
  if (industry === 'office') return { level: 'notyet', reason: 'office', checks: [] };
  const checks = [];
  if (workers === 'gt1000') checks.push('size-large');
  if (pay === 'unsure') checks.push('pay');
  return checks.length ? { level: 'possible', reason: 'possible', checks } : { level: 'strong', reason: 'strong', checks };
}

export function init(el, { tier = 'full', strings = {} } = {}) {
  const body = el.querySelector('[data-fit]');
  if (!body) return;
  const $ = (s, r = body) => r.querySelector(s);
  const $$ = (s, r = body) => [...r.querySelectorAll(s)];
  const motion = tier !== 'still';
  const stage = $('.fit-stage');
  const panes = $$('.fit-q');
  const verdictEl = $('[data-verdict]');
  const rows = Object.fromEntries($$('[data-row]').map((r) => [r.dataset.row, r]));
  const joints = $$('.fit-rail i');
  const bone = $('.fit-bone');
  const card = $('.fit-card');
  const corners = $$('.fit-corners i');
  const scan = $('.fit-scan');
  const count = $('[data-count]');
  const back = $('[data-back]');
  const next = $('[data-next]');
  const error = $('[data-error]');
  const other = $('[data-other]');
  const cityIn = $('#ch06-city');
  const countryIn = $('#ch06-country');
  const join = $('[data-join]');
  const change = $('[data-change]');
  const cityLine = $('[data-cityline]');
  const answers = { industry: '', workers: '', pay: '', city: '' };
  let step = 0;
  let viaPointer = false;
  let timer = 0;
  let ring = null; // the next joint's lock, waiting for the bone to land

  const keyOf = (input) => input.closest('.fit-q')?.dataset.key;
  const keyEl = (key, value) => $(`.fit-q[data-key="${key}"] input[value="${value}"]`)?.closest('.fit-seg-key');
  const text = (node) => (node ? node.textContent.trim() : '');

  function place() {
    if (answers.city === 'other') return { city: cityIn.value.trim(), country: countryIn.value.trim() };
    const k = keyEl('city', answers.city);
    return { city: text(k && $('.fit-seg-txt', k)), country: text(k && $('.fit-seg-sub', k)) };
  }

  function answerText(key) {
    const value = answers[key];
    if (!value) return '';
    if (key === 'city') {
      const { city, country } = place();
      return [city, country].filter(Boolean).join(', ') || text($('.fit-seg-txt', keyEl('city', 'other')));
    }
    return text($('.fit-seg-txt', keyEl(key, value)));
  }

  function type(node, value, animate) {
    for (const a of node.getAnimations?.() || []) a.cancel();
    node.textContent = value;
    if (!animate || !value || !node.animate) return;
    const n = [...value].length;
    node.animate([{ clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0 0 0 0)' }], { duration: typeMs(value), easing: `steps(${n}, end)` });
  }

  const fillRow = (key, animate) => rows[key] && type($('.fit-v', rows[key]), answerText(key), animate);

  const reach = (at) => Math.min(at, STEPS.length - 1) / (STEPS.length - 1);

  function lock(node, delay = 0) {
    if (!node?.animate) return null;
    for (const a of node.getAnimations()) a.cancel();
    return node.animate([{ transform: 'scale(0.4)', opacity: 0 }, { transform: 'scale(1)', opacity: 1 }], { duration: JOINT_MS, delay, easing: LOCK, fill: 'backwards' });
  }

  function marks() {
    STEPS.forEach((k, i) => {
      joints[i]?.classList.toggle('is-set', !!answers[k]);
      rows[k]?.classList.toggle('is-set', !!answers[k]);
    });
  }

  function travel(from, to) {
    const moving = bone.getAnimations();
    const a = moving.length ? new DOMMatrixReadOnly(getComputedStyle(bone).transform).a : reach(from);
    for (const x of moving) x.cancel();
    const b = reach(to);
    if (Math.abs(a - b) > 0.001) bone.animate([{ transform: `scaleX(${a})` }, { transform: `scaleX(${b})` }], { duration: BONE_MS, easing: TRACK });
    ring?.cancel();
    ring = joints[to] && !joints[to].classList.contains('is-set') ? lock(joints[to], Math.abs(a - b) > 0.001 ? BONE_MS - 80 : 0) : null;
  }

  function sweep() {
    const h = verdictEl.offsetHeight;
    verdictEl.animate([{ clipPath: 'inset(0 0 100% 0)' }, { clipPath: 'inset(0 0 0% 0)' }], { duration: SWEEP_MS, easing: TRACK });
    scan.animate([{ transform: 'translateY(0)' }, { transform: `translateY(${h}px)` }], { duration: SWEEP_MS, easing: TRACK });
    scan.animate([{ opacity: 1 }, { opacity: 1, offset: (SWEEP_MS - 100) / (SWEEP_MS + 60) }, { opacity: 0 }], { duration: SWEEP_MS + 60 });
  }

  function frame(delay) {
    corners.forEach((c, i) => {
      const out = `translate(${CORNER_OUT[i][0]}px, ${CORNER_OUT[i][1]}px)`;
      const measured = i % 2 === 0; // top left and bottom right measure the card while it fills
      for (const a of c.getAnimations()) a.cancel();
      c.animate([
        { transform: measured ? 'none' : out, opacity: measured ? 1 : 0, easing: EASE_OUT },
        { transform: out, opacity: 1, offset: LET_GO_MS / (LET_GO_MS + JOINT_MS), easing: LOCK },
        { transform: 'none', opacity: 1 },
      ], { duration: LET_GO_MS + JOINT_MS, delay, fill: 'backwards' });
    });
  }

  function setError(kind) {
    error.textContent = kind ? strings[kind === 'city' ? 'ch06_err_city' : 'ch06_err_choose'] || '' : '';
  }

  function render() {
    body.dataset.step = String(step);
    panes.forEach((p, i) => p.classList.toggle('is-on', i === step));
    verdictEl.hidden = step !== VERDICT;
    marks();
    joints.forEach((j, i) => j.classList.toggle('is-now', i === step));
    bone.style.transform = `scaleX(${reach(step)})`;
    card.classList.toggle('is-complete', step === VERDICT);
    if (step !== VERDICT) for (const c of corners) for (const a of c.getAnimations()) a.cancel();
    count.textContent = `${pad(Math.min(step + 1, STEPS.length))} / ${pad(STEPS.length)}`;
    STEPS.forEach((k, i) => rows[k]?.classList.toggle('is-now', i === step));
    back.hidden = step === 0;
    for (const s of $$('[data-label]', next)) s.hidden = s.dataset.label !== (step === STEPS.length - 1 ? 'see' : 'next');
  }

  function go(to, { animate = false, dir = 1, focus = true } = {}) {
    clearTimeout(timer);
    const from = step;
    step = to;
    setError('');
    render();
    const pane = to === VERDICT ? verdictEl : panes[to];
    if (animate && motion) {
      if (to === VERDICT) sweep();
      else pane.animate([{ opacity: 0, transform: `translateX(${12 * dir}px)` }, { opacity: 1, transform: 'none' }], { duration: ENTER_MS, easing: EASE_OUT });
      travel(from, to);
    } else {
      for (const a of bone.getAnimations()) a.cancel(); // a keyboard step lands at once, even mid-draw
      ring?.cancel();
    }
    if (!focus) return;
    (to === VERDICT ? verdictEl : $('input:checked', pane) || $('input', pane))?.focus({ preventScroll: true });
    const header = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--header-h')) || 64;
    const top = stage.getBoundingClientRect().top - header - 16;
    if (top < 0) window.scrollBy({ top, behavior: animate && motion ? 'smooth' : 'auto' });
  }

  function showVerdict(animate) {
    const v = verdict(answers);
    verdictEl.dataset.level = v.level;
    for (const n of $$('[data-v]', verdictEl)) n.hidden = n.dataset.v !== v.level;
    for (const n of $$('[data-reason]', verdictEl)) n.hidden = n.dataset.reason !== v.reason;
    for (const n of $$('[data-check]', verdictEl)) n.hidden = !v.checks.includes(n.dataset.check);
    for (const n of $$('[data-next-line]', verdictEl)) n.hidden = n.dataset.nextLine !== v.level;
    change.hidden = v.reason !== 'pay';
    const { city } = place();
    const [before, after = ''] = (strings[answers.city === 'other' ? 'ch06_city_other' : 'ch06_city_named'] || '').split('{city}');
    const b = document.createElement('b');
    b.textContent = city;
    cityLine.replaceChildren(before, b, after);
    cityLine.hidden = !city || !before && !after;
    rows.result.dataset.level = v.level;
    const result = text($(`[data-v="${v.level}"]`, verdictEl));
    type($('.fit-v', rows.result), result, animate && motion);
    go(VERDICT, { animate, dir: 1 });
    if (animate && motion) frame(typeMs(result)); // the corners lock once the result is typed in
  }

  function advance(animate) {
    if (step >= VERDICT) return;
    const key = STEPS[step];
    if (!answers[key]) {
      setError('choose');
      ($('input:checked', panes[step]) || $('input', panes[step]))?.focus();
      return;
    }
    if (key === 'city' && answers.city === 'other' && !cityIn.value.trim()) {
      setError('city');
      cityIn.focus();
      return;
    }
    if (step < STEPS.length - 1) go(step + 1, { animate, dir: 1 });
    else showVerdict(animate);
  }

  function reset(animate) {
    for (const input of $$('input[type="radio"]')) input.checked = false;
    cityIn.value = '';
    countryIn.value = '';
    for (const k of STEPS) answers[k] = '';
    for (const r of Object.values(rows)) { type($('.fit-v', r), '', false); delete r.dataset.level; }
    other.hidden = true;
    go(0, { animate, dir: -1 });
  }

  body.addEventListener('pointerdown', () => { viaPointer = true; }, true);
  body.addEventListener('keydown', (e) => {
    viaPointer = false;
    if (e.key !== 'Enter' || e.isComposing || step >= VERDICT) return;
    if (e.target instanceof HTMLInputElement) { e.preventDefault(); advance(false); }
  }, true);

  body.addEventListener('change', (e) => {
    const input = e.target;
    if (!(input instanceof HTMLInputElement) || input.type !== 'radio') return;
    const key = keyOf(input);
    if (!key) return;
    answers[key] = input.value;
    setError('');
    if (key === 'city') other.hidden = input.value !== 'other';
    fillRow(key, viaPointer && motion);
    marks();
    if (viaPointer && motion) { lock(joints[STEPS.indexOf(key)]); lock($('.fit-row-j', rows[key])); }
    clearTimeout(timer);
    if (!viaPointer) return;
    if (key === 'city' && input.value === 'other') { cityIn.focus({ preventScroll: true }); return; }
    const at = step;
    timer = setTimeout(() => { if (step === at) advance(true); }, ADVANCE_MS);
  });

  for (const input of [cityIn, countryIn]) input.addEventListener('input', () => { setError(''); fillRow('city', false); });

  back.addEventListener('click', (e) => { if (step > 0) go(step - 1, { animate: e.detail > 0, dir: -1 }); });
  next.addEventListener('click', (e) => advance(e.detail > 0));
  change.addEventListener('click', (e) => go(STEPS.indexOf('pay'), { animate: e.detail > 0, dir: -1 }));
  $('[data-restart]').addEventListener('click', (e) => reset(e.detail > 0));

  join.addEventListener('click', (e) => {
    e.preventDefault();
    const { city, country } = place();
    const detail = {
      industry: answers.industry, workers: answers.workers, pay: answers.pay, city, country,
      cityId: answers.city, countryCode: COUNTRY_CODE[answers.city] || '', verdict: verdict(answers).level,
    };
    window.dispatchEvent(new CustomEvent('mirentor:prefill', { detail }));
    const target = document.getElementById('registro');
    if (!target) return;
    target.scrollIntoView({ behavior: motion && e.detail > 0 ? 'smooth' : 'auto', block: 'start' });
    if (!target.contains(document.activeElement)) {
      if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
      target.focus({ preventScroll: true });
    }
  });

  for (const input of $$('input[type="radio"]:checked')) { const k = keyOf(input); if (k) answers[k] = input.value; }
  other.hidden = answers.city !== 'other';
  STEPS.forEach((k) => fillRow(k, false));
  body.classList.add('is-stepped');
  const open = STEPS.findIndex((k) => !answers[k]);
  go(open === -1 ? STEPS.length - 1 : open, { focus: false });
}
