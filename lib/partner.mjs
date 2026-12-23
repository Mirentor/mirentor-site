// partner.mjs: the partner pages' form (/socios/, /partners/, /parceiros/). Kept on disk first, like a sign-up
// (partners.jsonl), then written to the "Site partners" tab of the lead log.
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { LANGUAGE, langOf } from './entry.mjs';
import { cameFrom, parseVisit } from './events.mjs';

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/;
const text = (v, max = 200) => String(v ?? '').trim().replace(/\s+/g, ' ').slice(0, max);

export function parsePartner(body, now = new Date()) {
  const b = body && typeof body === 'object' ? body : {};
  if (text(b.website)) return { ok: true, spam: true };
  const entry = {
    id: text(b.id).toLowerCase(), lang: langOf(b.lang), name: text(b.name), company: text(b.company),
    email: text(b.email).toLowerCase(), sells: text(b.sells, 1000), where: text(b.where, 500), visit: parseVisit(b.visit),
  };
  const errors = [];
  if (!ID.test(entry.id)) errors.push('id');
  for (const k of ['name', 'company', 'sells', 'where']) if (!entry[k]) errors.push(k);
  if (!EMAIL.test(entry.email)) errors.push('email');
  if (errors.length) return { ok: false, errors };
  entry.leadId = `PT-${entry.id.replace(/-/g, '').slice(0, 8).toUpperCase()}`;
  entry.submittedAt = now.toISOString();
  return { ok: true, entry };
}

export const PARTNER_HEADER = ['ID', 'Received (UTC)', 'Company', 'Name', 'E-mail', 'What they sell today', 'Countries', 'Language', 'Notes', 'Owner', 'Status'];
/** Columns A to I. Owner and Status are the team's to fill in, so they are never written. */
export const partnerRow = (e) => [e.leadId, e.submittedAt.slice(0, 16).replace('T', ' '), e.company, e.name, e.email, e.sells, e.where, LANGUAGE[e.lang], `Partner form.${cameFrom(e.visit)}`];

export function openPartners(dir) {
  mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'partners.jsonl');
  const byId = new Map();
  if (existsSync(file)) {
    for (const line of readFileSync(file, 'utf8').split('\n')) {
      if (!line) continue;
      const rec = JSON.parse(line);
      if (rec.type === 'entry' && !byId.has(rec.entry.id)) byId.set(rec.entry.id, { ...rec.entry, row: null });
      if (rec.type === 'synced' && byId.has(rec.id)) byId.get(rec.id).row = rec.row;
    }
  }
  const write = (rec) => appendFileSync(file, `${JSON.stringify(rec)}\n`);
  return {
    get: (id) => byId.get(id) || null,
    put(entry) {
      if (byId.has(entry.id)) return byId.get(entry.id);
      write({ type: 'entry', entry });
      byId.set(entry.id, { ...entry, row: null });
      return byId.get(entry.id);
    },
    markSynced(id, row) { write({ type: 'synced', id, row, at: new Date().toISOString() }); byId.get(id).row = row; },
    pending: () => [...byId.values()].filter((e) => e.row == null),
    all: () => [...byId.values()],
  };
}
