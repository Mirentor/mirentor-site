// server.mjs: the waitlist endpoint. POST /api/waitlist checks the entry, keeps it on disk, then writes it to the
// lead log and reads it back. Google missing or down: the entry waits on disk (202) and the retry loop syncs it.
import http from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { parseEntry, REF } from './lib/entry.mjs';
import { openStore } from './lib/store.mjs';
import { sheetsClient } from './lib/sheets.mjs';
import { syncOne, syncPending } from './lib/sync.mjs';
import { openEvents, parseEvent } from './lib/events.mjs';
import { openPartners, parsePartner } from './lib/partner.mjs';
import { createTabs } from './lib/tabs.mjs';
import { createDesk } from './lib/desk.mjs';
import { createSales } from './lib/sales.mjs';
import { startTeam } from './lib/team/api.mjs';
import { createAlerts, slackApi } from './lib/alerts.mjs';

const MAX_BODY = 16 * 1024;
const WINDOW_MS = 10 * 60 * 1000;
const SYNC_TIMEOUT_MS = 8000;
const MAX_VISIT = 1024;
const EVENT_LIMIT = 150;
const PAGE = /^\/[a-z0-9/-]{0,60}$/;
const HOW = new Set(['interact', 'timer']);

const withTimeout = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error('timeout')), ms).unref())]);

// Cloudflare, in front of Render, sets the visitor country; XX (unknown) and T1 (Tor) count as no answer.
const countryOf = (req) => {
  const cc = String(req.headers['cf-ipcountry'] || '').toUpperCase();
  return /^[A-Z]{2}$/.test(cc) && cc !== 'XX' && cc !== 'T1' ? cc : null;
};
const sameToken = (given, want) => {
  const a = Buffer.from(String(given)), b = Buffer.from(String(want));
  return a.length === b.length && timingSafeEqual(a, b);
};

export function createServer({ store, sheets, origins, limit = 10, visitLimit = 30, desk = null, sales = null, adminToken = '', team = null, alerts = null, events = null, partners = null, tabs = null, log = console.error }) {
  const hits = new Map();
  const visitHits = new Map();
  const eventHits = new Map();
  const partnerHits = new Map();

  function limited(ip, map = hits, max = limit) {
    const now = Date.now();
    const recent = (map.get(ip) || []).filter((t) => now - t < WINDOW_MS);
    recent.push(now);
    map.set(ip, recent);
    return recent.length > max;
  }
  const ipOf = (req) => String(req.headers['x-forwarded-for'] || req.socket.remoteAddress).split(',')[0].trim();

  async function sync(entry) {
    if (!sheets) return false;
    try { await withTimeout(syncOne(store, sheets, entry), SYNC_TIMEOUT_MS); return true; } catch (err) {
      console.error(`sync ${entry.leadId}: ${err.message}`);
      return false;
    }
  }

  const answer = async (req, res) => {
    const origin = req.headers.origin || '';
    const allowed = origins.includes(origin);
    const send = (status, body) => {
      const h = { 'content-type': 'application/json', 'cache-control': 'no-store' };
      if (allowed) Object.assign(h, { 'access-control-allow-origin': origin, vary: 'Origin' });
      res.writeHead(status, h).end(body === undefined ? undefined : JSON.stringify(body));
    };
    const { pathname } = new URL(req.url, 'http://x');

    if (req.method === 'GET' && pathname === '/healthz') return send(200, { ok: true, sheets: !!sheets, pending: store.pending().length, dataDir: store.dir, desk: !!desk, sales: !!sales, team: !!team });
    if (desk && (await desk(req, res, pathname))) return;
    // The sales team's board lives inside the portal, at /ventas/equipo, so it is asked before the portal is.
    if (team && (await team(req, res, pathname))) return;
    if (sales && (await sales(req, res, pathname))) return;
    // The site's home asks where the visitor is to pick its default language. Nothing is stored.
    if (pathname === '/api/geo') {
      if (!allowed) return send(403, { ok: false });
      if (req.method !== 'GET') return send(405, { ok: false });
      return send(200, { ok: true, country: countryOf(req) });
    }
    // A visit from a link we emailed (?c=<code>): the home sends a beacon once the visitor scrolls, taps or types
    // (how "interact") or stays 5 s on a visible page (how "timer"). Kept: the code, time, country, page, how and
    // browser. Not kept: the address. Only links that carry a code are counted; other visitors send nothing.
    if (pathname === '/api/visit') {
      if (!allowed) return send(403, { ok: false });
      if (req.method !== 'POST') return send(405, { ok: false });
      if (limited(ipOf(req), visitHits, visitLimit)) return send(429, { ok: false });
      let raw = '';
      for await (const chunk of req) {
        raw += chunk;
        if (raw.length > MAX_VISIT) return send(413, { ok: false });
      }
      let b;
      try { b = JSON.parse(raw); } catch { return send(400, { ok: false }); }
      if (!b || !REF.test(b.c) || !PAGE.test(b.page) || !HOW.has(b.how)) return send(400, { ok: false });
      const rec = { c: b.c, at: new Date().toISOString(), country: countryOf(req), page: b.page, how: b.how, ua: String(req.headers['user-agent'] || '').slice(0, 300) };
      store.visit(rec);
      console.log(`visit c=${rec.c} country=${rec.country} page=${rec.page} how=${rec.how}`);
      return send(204);
    }
    // The site's own measurement (js/medicion.js): pages, source and what was used, by a random id per tab.
    // lib/events.mjs says what is kept. The address is only used to count requests, in memory.
    if (pathname === '/api/event' && events) {
      if (!allowed) return send(403, { ok: false });
      if (req.method !== 'POST') return send(405, { ok: false });
      if (limited(ipOf(req), eventHits, EVENT_LIMIT)) return send(429, { ok: false });
      let raw = '';
      for await (const chunk of req) {
        raw += chunk;
        if (raw.length > MAX_VISIT) return send(413, { ok: false });
      }
      let b;
      try { b = JSON.parse(raw); } catch { return send(400, { ok: false }); }
      const rec = parseEvent(b, { country: countryOf(req), ua: req.headers['user-agent'] });
      if (!rec) return send(400, { ok: false });
      events.add(rec);
      return send(204);
    }
    // The visit list for our own report (tools/clicks.mjs), behind a bearer token. No token configured: off.
    if (pathname === '/api/visits' && adminToken) {
      const auth = String(req.headers.authorization || '');
      if (!auth.startsWith('Bearer ') || !sameToken(auth.slice(7), adminToken)) return send(401, { ok: false });
      if (req.method !== 'GET') return send(405, { ok: false });
      return send(200, { ok: true, visits: store.visits() });
    }
    // Speed-to-lead alerts: their config (mode, reps, routes, Slack token) and the alert list, behind the same token.
    if ((pathname === '/api/alerts' || pathname === '/api/alerts/config') && alerts && adminToken) {
      const auth = String(req.headers.authorization || '');
      if (!auth.startsWith('Bearer ') || !sameToken(auth.slice(7), adminToken)) return send(401, { ok: false });
      if (pathname === '/api/alerts') return req.method === 'GET' ? send(200, { ok: true, alerts: alerts.list() }) : send(405, { ok: false });
      if (req.method === 'GET') return send(200, { ok: true, config: alerts.publicConfig() });
      if (req.method !== 'PUT') return send(405, { ok: false });
      let raw = '';
      for await (const chunk of req) {
        raw += chunk;
        if (raw.length > MAX_BODY) return send(413, { ok: false });
      }
      try { return send(200, { ok: true, config: alerts.configure(JSON.parse(raw)) }); } catch (err) { return send(400, { ok: false, error: err.message }); }
    }
    const partnerPost = pathname === '/api/partner' && !!partners;
    if (pathname !== '/api/waitlist' && !partnerPost) return send(404, { ok: false });
    if (!allowed) return send(403, { ok: false });
    if (req.method === 'OPTIONS') {
      res.writeHead(204, { 'access-control-allow-origin': origin, 'access-control-allow-methods': 'POST', 'access-control-allow-headers': 'content-type', 'access-control-max-age': '600', vary: 'Origin' }).end();
      return;
    }
    if (req.method !== 'POST') return send(405, { ok: false });
    if (partnerPost ? limited(ipOf(req), partnerHits) : limited(ipOf(req))) return send(429, { ok: false });

    let raw = '';
    for await (const chunk of req) {
      raw += chunk;
      if (raw.length > MAX_BODY) return send(413, { ok: false });
    }
    let body;
    try { body = JSON.parse(raw); } catch { return send(400, { ok: false, errors: ['body'] }); }

    if (partnerPost) {
      const p = parsePartner(body);
      if (!p.ok) return send(400, { ok: false, errors: p.errors });
      if (p.spam) return send(200, { ok: true });
      const first = !partners.get(p.entry.id);
      const saved = partners.put(p.entry);
      if (first && events) events.lead(saved.visit, saved.leadId);
      if (first && alerts?.onPartner) alerts.onPartner(saved);
      let inSheet = saved.row != null;
      if (!inSheet && tabs) {
        try { await withTimeout(tabs.syncPartner(saved), SYNC_TIMEOUT_MS); inSheet = true; } catch (err) { log(`partner ${saved.leadId}: ${err.message}`); }
      }
      return send(inSheet ? 200 : 202, { ok: true, leadId: saved.leadId, synced: inSheet });
    }

    const r = parseEntry(body);
    if (!r.ok) return send(400, { ok: false, errors: r.errors });
    if (r.spam) return send(200, { ok: true });

    const isNew = !store.get(r.entry.id);
    const kept = store.put(r.entry);
    // The rep's alert goes out on its own; the visitor's answer never waits on Slack.
    if (isNew && events) events.lead(kept.visit, kept.leadId);
    if (isNew && alerts) alerts.onEntry(kept);
    const synced = kept.row != null || (await sync(kept));
    return send(synced ? 200 : 202, { ok: true, leadId: kept.leadId, synced });
  };

  // Nothing a request does may end the process: an error in any route is answered with a 500 and the service goes on.
  return http.createServer((req, res) => {
    answer(req, res).catch((err) => {
      log(`waitlist: ${req.method} ${String(req.url).split('?')[0]} failed: ${(err && err.stack) || err}`);
      if (!res.headersSent) res.writeHead(500, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end('{"ok":false}');
      else res.end();
    });
  });
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const store = openStore(process.env.DATA_DIR || './data');
  const sa = process.env.GOOGLE_SA_JSON ? JSON.parse(process.env.GOOGLE_SA_JSON) : null;
  const sheets = sa && process.env.SHEET_ID ? sheetsClient({ sa, sheetId: process.env.SHEET_ID }) : null;
  const origins = (process.env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
  const port = Number(process.env.PORT || 10000);
  const desk = createDesk({ dir: store.dir, password: process.env.DESK_PASSWORD, pushToken: process.env.DESK_PUSH_TOKEN, host: process.env.DESK_HOST });
  // Sales portal: on with a Google client ID and a session secret. SALES_DEV_LOGIN=1 is for a local run only.
  const sales = createSales({
    clientId: process.env.SALES_GOOGLE_CLIENT_ID, secret: process.env.SALES_SESSION_SECRET, host: process.env.SALES_HOST,
    pushToken: process.env.DESK_PUSH_TOKEN, allow: process.env.SALES_ALLOW, guests: process.env.SALES_GUESTS, root: process.env.SALES_ROOT || `${store.dir}/sales`,
    devLogin: process.env.SALES_DEV_LOGIN === '1' && !process.env.RENDER,
  });
  const adminToken = process.env.VISITS_TOKEN || process.env.DESK_PUSH_TOKEN || '';
  // The sales team's board is off until TEAM_ENABLED=1, and needs the portal: people come in through its Google sign-in.
  // If it cannot start, the waitlist, the desk and the portal start without it.
  const team = startTeam(process.env, store.dir, { sales });
  // Speed-to-lead alerts read their config from the data disk; until PUT /api/alerts/config sets one they are off.
  const alerts = createAlerts({ dir: store.dir, api: slackApi() });
  setInterval(() => alerts.tick(), 60_000).unref();
  // The partner form and the site's own measurement: on disk first, then the "Site partners" and "Site visits" tabs.
  const events = openEvents(store.dir);
  const partners = openPartners(store.dir);
  const tabs = sheets ? createTabs({ sheets, partners, events }) : null;
  setInterval(() => events.prune(), 24 * 60 * 60 * 1000).unref();
  if (tabs) { tabs.tick(); setInterval(() => tabs.tick(), 5 * 60_000).unref(); }
  createServer({ store, sheets, origins, desk, sales, adminToken, team, alerts, events, partners, tabs }).listen(port, () => console.log(`waitlist on ${port}, sheets ${sheets ? 'on' : 'off'}, desk ${desk ? 'on' : 'off'}, sales ${sales ? 'on' : 'off'}, team ${team ? 'on' : 'off'}, alerts ${alerts.publicConfig().mode}, ${store.pending().length} pending`));
  if (sheets) { syncPending(store, sheets); setInterval(() => syncPending(store, sheets), 60_000); }
}
