// The site's partner form, its visit measurement and Brazil, against a Sheets stand-in with tabs and grid limits.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createServer } from '../server.mjs';
import { openStore } from '../lib/store.mjs';
import { sheetsClient } from '../lib/sheets.mjs';
import { openEvents } from '../lib/events.mjs';
import { openPartners } from '../lib/partner.mjs';
import { createTabs } from '../lib/tabs.mjs';
import { fakeBook as book, fakeServiceAccount } from './fakes.mjs';

const ORIGIN = 'https://www.mirentor.com';
const SA = fakeServiceAccount();
const V = '0123456789abcdef';
const ID = '3f2b8c1e-9a4d-4e2b-8f6a-1c2d3e4f5a6b';
const lead = (over = {}) => ({ id: ID, lang: 'pt', business: 'Oficina do Zé', workers: '12', industry: 'workshop', city: 'Sao Paulo', country: 'BR',
  contact: 'José', email: 'ze@oficina.com.br', whatsapp: '+55 11 91234-5678', site_wifi: 'yes', site_lead: 'no', pay_ack: 'yes', website: '', ...over });
const partner = (over = {}) => ({ id: ID, lang: 'pt', name: 'Bia', company: 'Dados SA', email: 'bia@dados.com', sells: 'Áudio', where: 'Brasil', website: '', ...over });

async function start(t, { google = book(), alerts = null } = {}) {
  const store = openStore(mkdtempSync(path.join(tmpdir(), 'site-')));
  const sheets = sheetsClient({ sa: SA, sheetId: 'S', fetch: google.fetch });
  const events = openEvents(store.dir), partners = openPartners(store.dir);
  const tabs = createTabs({ sheets, partners, events, log: () => {} });
  const srv = createServer({ store, sheets, origins: [ORIGIN], events, partners, tabs, alerts, log: () => {} });
  await new Promise((r) => srv.listen(0, r)); t.after(() => srv.close());
  const url = `http://127.0.0.1:${srv.address().port}`;
  const post = (p, b, h = {}) => fetch(url + p, { method: 'POST', headers: { 'content-type': 'application/json', origin: ORIGIN, ...h }, body: typeof b === 'string' ? b : JSON.stringify(b) });
  return { google, store, events, partners, tabs, url, post };
}
const ev = (over = {}) => ({ v: V, e: 'view', p: '/pt/', g: 'pt', s: 'instagram.com', m: '', c: 'dez', ...over });

test('a Brazilian sign-up in Portuguese is accepted and lands with its city, country, language and source', async (t) => {
  const s = await start(t);
  const r = await s.post('/api/waitlist', lead({ visit: { v: V, s: 'instagram.com', m: '', c: 'dez', l: '/pt/' } }));
  assert.equal(r.status, 200);
  const row = s.google.tabs.Leads.rows[1];
  assert.equal(row[7], 'São Paulo'); assert.equal(row[8], 'Brazil'); assert.equal(row[13], 'Portuguese');
  assert.match(row[24], /Came from: instagram\.com, campaign dez, first page \/pt\/\./);
});

test('Portuguese spellings of the cities already listed are recognised, and made-up countries are refused', async (t) => {
  const s = await start(t);
  await s.post('/api/waitlist', lead({ city: 'Cidade do México', country: 'MX' }));
  assert.equal(s.google.tabs.Leads.rows[1][7], 'Mexico City');
  assert.equal((await s.post('/api/waitlist', lead({ id: ID.replace('3f', '4f'), country: 'constructor' }))).status, 400);
});

test('the partner form makes its tab, saves one row, and a retry never makes a second', async (t) => {
  const heard = []; const s = await start(t, { alerts: { onPartner: (p) => heard.push(p.company), onEntry() {} } });
  const r = await s.post('/api/partner', partner());
  assert.equal(r.status, 200); assert.equal((await r.json()).leadId, 'PT-3F2B8C1E');
  await s.post('/api/partner', partner());
  const rows = s.google.tabs['Site partners'].rows;
  assert.equal(rows[0][0], 'ID'); assert.equal(rows.length, 2);
  assert.deepEqual(rows[1].slice(2, 8), ['Dados SA', 'Bia', 'bia@dados.com', 'Áudio', 'Brasil', 'Portuguese']);
  assert.deepEqual(heard, ['Dados SA']);
});

test('partner form: Google down keeps it on disk and the next round writes it, also after a restart', async (t) => {
  const s = await start(t); s.google.down = true;
  assert.equal((await s.post('/api/partner', partner())).status, 202);
  assert.equal(openPartners(s.store.dir).pending().length, 1);
  s.google.down = false; await s.tabs.tick();
  assert.equal(s.google.tabs['Site partners'].rows[1][0], 'PT-3F2B8C1E');
  assert.equal(openPartners(s.store.dir).pending().length, 0);
});

test('partner form: missing fields, a filled trap field and another site are turned away', async (t) => {
  const s = await start(t);
  const r = await s.post('/api/partner', partner({ email: 'no', sells: '' }));
  assert.equal(r.status, 400); assert.deepEqual((await r.json()).errors, ['sells', 'email']);
  assert.equal((await s.post('/api/partner', partner({ website: 'x' }))).status, 200);
  assert.equal(s.partners.all().length, 0);
  assert.equal((await s.post('/api/partner', partner(), { origin: 'https://example.com' })).status, 403);
  const pre = await fetch(`${s.url}/api/partner`, { method: 'OPTIONS', headers: { origin: ORIGIN } });
  assert.equal(pre.status, 204); assert.equal(pre.headers.get('access-control-allow-origin'), ORIGIN);
});

test('events: a visit becomes one row; the address and the browser string are never kept', async (t) => {
  const s = await start(t);
  const h = { 'cf-ipcountry': 'BR', 'x-forwarded-for': '203.0.113.9', 'user-agent': 'Mozilla/5.0 (iPhone; secret-build-77)', 'content-type': 'text/plain' };
  for (const e of [ev(), ev({ e: 'calc' }), ev({ p: '/pt/blog/' }), ev({ e: 'form_signup' })]) assert.equal((await s.post('/api/event', e, h)).status, 204);
  await s.post('/api/waitlist', lead({ visit: { v: V, s: 'instagram.com', c: 'dez', l: '/pt/' } }));
  await s.tabs.tick();
  const [head, row] = s.google.tabs['Site visits'].rows, cell = (k) => row[head.indexOf(k)];
  assert.equal(cell('Country'), 'BR'); assert.equal(cell('Device'), 'phone'); assert.equal(cell('Source'), 'instagram.com');
  assert.equal(cell('Pages seen'), 2); assert.equal(cell('Calculator'), 'yes'); assert.equal(cell('Started a form'), 'sign up');
  assert.equal(cell('Sent a form'), 'WL-3F2B8C1E'); assert.equal(cell('Interest'), 'Lead');
  const disk = readFileSync(path.join(s.store.dir, 'events.jsonl'), 'utf8');
  assert.ok(!disk.includes('203.0.113.9') && !disk.includes('secret-build-77') && !disk.includes('oficina.com.br'));
});

test('events: bad ones are refused, and odd sources are blanked instead of kept', async (t) => {
  const s = await start(t);
  for (const bad of [ev({ v: 'x' }), ev({ e: 'steal' }), ev({ p: 'https://x' }), 'nope']) assert.equal((await s.post('/api/event', bad)).status, 400);
  assert.equal((await s.post('/api/event', ev({ s: 'ana@correo.com' }))).status, 204);
  assert.equal(s.events.all()[0].s, '');
  assert.equal((await s.post('/api/event', ev(), { origin: 'https://example.com' })).status, 403);
});

test('events older than 12 months go on start, a torn last line is skipped, and the tab grows past its rows', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'ev-')), file = path.join(dir, 'events.jsonl');
  const at = (d) => new Date(Date.now() - d * 864e5).toISOString();
  appendFileSync(file, `${JSON.stringify({ ...ev(), at: at(400) })}\n${JSON.stringify({ ...ev(), at: at(3) })}\n{"v":"01`);
  const events = openEvents(dir);
  assert.equal(events.all().length, 1);
  for (let i = 0; i < 1500; i++) events.add({ ...ev({ v: i.toString(16).padStart(16, '0') }), at: at(1) });
  const g = book(), tabs = createTabs({ sheets: sheetsClient({ sa: SA, sheetId: 'S', fetch: g.fetch }), partners: openPartners(dir), events, log: (m) => { throw new Error(m); } });
  await tabs.tick();
  assert.equal(g.tabs['Site visits'].rows.length, 1502);
  assert.equal(await tabs.syncVisits(), false); // nothing new: the sheet is left alone
});
