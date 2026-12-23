// events.mjs: the site's own visit measurement (js/medicion.js on the site). One JSON line per event in events.jsonl.
// Kept: a random id that lives as long as the visitor's tab, time, country (Cloudflare), phone or computer, page,
// language, source, campaign and what was used. Never kept: the address, the full browser string, a name or an e-mail.
// A visitor is anonymous until they send a form; then the lead's id is added to that visit.
// Events older than 12 months are dropped when the service starts and once a day.
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const VID = /^[0-9a-f]{16}$/;
const PAGE = /^\/[a-z0-9/-]{0,100}$/;
const WORD = /^[a-z0-9 ._-]{1,60}$/;
export const EVENTS = new Set(['view', 'calc', 'fit', 'cta_signup', 'cta_partner', 'form_signup', 'form_partner']);
const KEEP_MS = 365 * 24 * 60 * 60 * 1000;
const MAX_VISITS = 5000;

const word = (v) => { const s = String(v ?? '').toLowerCase().trim(); return WORD.test(s) ? s : ''; };

/** Where a form's visitor came from, as the page sends it; null when it was not measured or is not well formed. */
export function parseVisit(v) {
  if (!v || typeof v !== 'object' || !VID.test(v.v)) return null;
  return { v: v.v, source: word(v.s), medium: word(v.m), campaign: word(v.c), landing: PAGE.test(v.l) ? v.l : '' };
}

/** The same, as a sentence for the lead's Notes cell. */
export function cameFrom(visit) {
  if (!visit) return '';
  const parts = [visit.source, visit.campaign && `campaign ${visit.campaign}`, visit.landing && `first page ${visit.landing}`].filter(Boolean);
  return parts.length ? ` Came from: ${parts.join(', ')}.` : '';
}

export function parseEvent(b, { country = null, ua = '', now = new Date() } = {}) {
  if (!b || typeof b !== 'object' || !VID.test(b.v) || !EVENTS.has(b.e) || !PAGE.test(b.p)) return null;
  return {
    v: b.v, e: b.e, p: b.p, g: ['es', 'en', 'pt'].includes(b.g) ? b.g : '', s: word(b.s), m: word(b.m), c: word(b.c),
    at: now.toISOString(), cc: country, d: /mobi|android|iphone|ipad/i.test(ua) ? 'phone' : 'computer',
  };
}

export function openEvents(dir, { now = Date.now } = {}) {
  mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'events.jsonl');
  let list = [];
  if (existsSync(file)) {
    for (const line of readFileSync(file, 'utf8').split('\n')) {
      if (!line) continue;
      try { list.push(JSON.parse(line)); } catch { /* a half-written last line after a crash */ }
    }
  }
  let changed = 0; // goes up with every event, so the sheet is rewritten only when there is something new
  function prune() {
    const from = new Date(now() - KEEP_MS).toISOString();
    const kept = list.filter((e) => e.at >= from);
    if (kept.length === list.length) return 0;
    const gone = list.length - kept.length;
    list = kept;
    writeFileSync(`${file}.tmp`, kept.map((e) => `${JSON.stringify(e)}\n`).join(''));
    renameSync(`${file}.tmp`, file);
    changed += 1;
    return gone;
  }
  prune();
  const add = (e) => { appendFileSync(file, `${JSON.stringify(e)}\n`); list.push(e); changed += 1; };
  return {
    add, prune,
    /** A form was sent: the lead's id joins its visit. */
    lead(visit, leadId) { if (visit) add({ v: visit.v, e: 'lead', lead: leadId, s: visit.source, m: visit.medium, c: visit.campaign, p: '', at: new Date(now()).toISOString() }); },
    version: () => changed,
    all: () => [...list],
    visits: () => toVisits(list),
  };
}

/** Events joined into visits, the newest first. */
export function toVisits(events) {
  const by = new Map();
  for (const e of events) {
    let v = by.get(e.v);
    if (!v) by.set(e.v, v = { id: e.v, start: e.at, end: e.at, country: '', device: '', lang: '', source: '', medium: '', campaign: '', pages: [], used: new Set(), leads: [] });
    if (e.at < v.start) v.start = e.at;
    if (e.at > v.end) v.end = e.at;
    v.country ||= e.cc || ''; v.device ||= e.d || ''; v.source ||= e.s || ''; v.medium ||= e.m || ''; v.campaign ||= e.c || '';
    if (e.g) v.lang = e.g;
    if (e.e === 'view') v.pages.push(e.p);
    else if (e.e === 'lead') { if (!v.leads.includes(e.lead)) v.leads.push(e.lead); } else v.used.add(e.e);
  }
  return [...by.values()].sort((a, b) => (a.start < b.start ? 1 : -1));
}

export const VISIT_HEADER = ['Date (UTC)', 'Time (UTC)', 'Country', 'Language', 'Device', 'Source', 'Medium', 'Campaign', 'First page', 'Pages seen', 'Pages', 'Minutes', 'Calculator', 'Fit check', 'Clicked sign up', 'Started a form', 'Sent a form', 'Interest', 'Visit'];

/** Interest: Lead (sent a form), High (started one or pressed sign up), Medium (used the calculator or the fit check), Low. */
export function visitRow(v) {
  const has = (k) => v.used.has(k);
  const yes = (b) => (b ? 'yes' : '');
  const started = has('form_signup') || has('form_partner');
  const clicked = has('cta_signup') || has('cta_partner');
  const interest = v.leads.length ? 'Lead' : started || clicked ? 'High' : has('calc') || has('fit') ? 'Medium' : 'Low';
  const mins = Math.round((Date.parse(v.end) - Date.parse(v.start)) / 6000) / 10;
  return [
    v.start.slice(0, 10), v.start.slice(11, 16), v.country, v.lang, v.device, v.source, v.medium, v.campaign, v.pages[0] || '',
    v.pages.length, [...new Set(v.pages)].join(' ').slice(0, 2000), mins, yes(has('calc')), yes(has('fit')), yes(clicked),
    [has('form_signup') && 'sign up', has('form_partner') && 'partner'].filter(Boolean).join(', '), v.leads.join(' '), interest, v.id,
  ];
}
export const visitRows = (visits) => visits.slice(0, MAX_VISITS).map(visitRow);
