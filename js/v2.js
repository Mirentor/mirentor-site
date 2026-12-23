// Calculator. Three inputs; flat $5 per approved hour.
const root = document.querySelector('[data-v2="calc"]');
if (root) {
  const BIZ = [5, 5], TEAM = [0, 0]; // flat $5 per approved hour; the worker's share comes out of it
  const still = () => document.documentElement.classList.contains('still');
  const pt = document.documentElement.lang.startsWith('pt'); // Brazil reads $ as reais, so Portuguese says US$ and 1.000
  const usd = (n) => (pt ? 'US$\u00a0' + Math.round(n).toLocaleString('pt-BR') : '$' + Math.round(n).toLocaleString('en-US'));
  const inputs = { n: root.querySelector('#calc-n'), h: root.querySelector('#calc-h'), d: root.querySelector('#calc-d') };
  const out = Object.fromEntries([...root.querySelectorAll('[data-calc]')].map((el) => [el.dataset.calc, el]));
  const shown = {};
  const read = (el) => {
    const min = +el.min, max = +el.max, v = parseFloat(el.value);
    return Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : min;
  };
  const fill = (range) => { range.style.setProperty('--p', ((+range.value - +range.min) / (+range.max - +range.min)) * 100 + '%'); };
  function totals() {
    const n = read(inputs.n), h = read(inputs.h), d = read(inputs.d);
    const day = n * h, week = day * d;
    const hours = { day, week, month: (week * 52) / 12, quarter: week * 13, year: week * 52 };
    const t = {};
    for (const k in hours) { t[`${k}-lo`] = hours[k] * BIZ[0]; t[`${k}-hi`] = hours[k] * BIZ[1]; }
    t['team-lo'] = hours.month * TEAM[0]; t['team-hi'] = hours.month * TEAM[1];
    const pp = (h * d * 52) / 12;
    t['pp-lo'] = pp * TEAM[0]; t['pp-hi'] = pp * TEAM[1];
    return { t, n, h, d };
  }
  let raf = 0;
  function render(animate) {
    const { t, n, h, d } = totals();
    for (const el of document.querySelectorAll('[data-urg]')) { const v = t[el.dataset.urg]; if (v != null) el.textContent = usd(v); }
    if (out.sum) out.sum.textContent = `${n} × ${h} h × ${d} d`;
    const from = { ...shown }, t0 = performance.now(), ms = animate && !still() ? 320 : 0;
    cancelAnimationFrame(raf);
    const frame = (now) => {
      const p = ms ? Math.min(1, (now - t0) / ms) : 1, e = 1 - Math.pow(1 - p, 3);
      for (const k in t) {
        if (!out[k]) continue;
        shown[k] = (from[k] ?? t[k]) + (t[k] - (from[k] ?? t[k])) * e;
        out[k].textContent = usd(shown[k]);
      }
      if (p < 1) raf = requestAnimationFrame(frame);
    };
    frame(t0);
  }
  for (const el of Object.values(inputs)) {
    const range = root.querySelector(`[data-for="${el.id}"]`);
    const sync = () => { if (range) { range.value = Math.min(+range.max, read(el)); fill(range); } };
    el.addEventListener('input', () => { sync(); render(true); });
    el.addEventListener('change', () => { el.value = read(el); sync(); render(true); });
    range?.addEventListener('input', () => { el.value = range.value; fill(range); render(true); });
    for (const b of el.parentElement.querySelectorAll('[data-step]')) {
      b.addEventListener('click', () => { el.value = Math.min(+el.max, Math.max(+el.min, read(el) + parseFloat(b.dataset.step))); sync(); render(true); });
    }
    sync();
  }
  render(false);
}

// Sticky reminder: shows the weekly amount once the visitor has seen the calculator; hides near the form and the hero.
const bar = document.querySelector('[data-v2="bar"]');
if (bar && !sessionStorage.getItem('v2-bar-x')) {
  const calc = document.getElementById('calculadora'), form = document.getElementById('registro'), hero = document.querySelector('.hero');
  const seen = { calc: false, form: false, hero: true };
  const update = () => {
    const show = seen.calc && !seen.form && !seen.hero;
    bar.hidden = false;
    bar.classList.toggle('is-on', show);
    bar.inert = !show;
  };
  let passed = false;
  new IntersectionObserver((es) => {
    for (const e of es) {
      if (e.target === calc && !e.isIntersecting && e.boundingClientRect.top < 0) passed = true;
      if (e.target === form) seen.form = e.isIntersecting;
      if (e.target === hero) seen.hero = e.isIntersecting;
    }
    seen.calc = passed;
    update();
  }, { threshold: 0 }).observe(calc);
  const io2 = new IntersectionObserver((es) => { for (const e of es) { if (e.target === form) seen.form = e.isIntersecting; if (e.target === hero) seen.hero = e.isIntersecting; } update(); });
  if (form) io2.observe(form);
  if (hero) io2.observe(hero);
  bar.querySelector('.v2-bar-x').addEventListener('click', () => { sessionStorage.setItem('v2-bar-x', '1'); bar.classList.remove('is-on'); bar.inert = true; });
}
