// Test-only fakes: a Google Sheets API stand-in that keeps the Leads tab in memory.
import { generateKeyPairSync } from 'node:crypto';

export function fakeServiceAccount() {
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  return { client_email: 'waitlist@test.iam.gserviceaccount.com', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }) };
}

/** rows[0] is the header; rows[i] is sheet row i + 1. */
export function fakeGoogle({ rows = [['Lead ID'], ['PA-0001', 'Acme']], down = false, tamper = false } = {}) {
  const calls = [];
  const res = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  const fetch = async (url, init = {}) => {
    const u = new URL(url);
    calls.push({ method: init.method || 'GET', path: decodeURIComponent(u.pathname), body: init.body });
    if (down) return res(503, { error: 'down' });
    if (u.host === 'oauth2.googleapis.com') return res(200, { access_token: 'tok', expires_in: 3600 });
    if ((init.headers?.authorization || '') !== 'Bearer tok') return res(401, {});
    const path = decodeURIComponent(u.pathname);
    if (path.endsWith('/values/Leads!A:A')) return res(200, { values: rows.map((r) => [r[0] ?? '']) });
    const one = path.match(/\/values\/Leads!A(\d+):Y\1$/);
    if (one) return res(200, { values: [rows[one[1] - 1] ?? []] });
    if (path.endsWith('/values:batchUpdate')) {
      for (const d of JSON.parse(init.body).data) {
        const [, col, r] = d.range.match(/^Leads!([A-Z])(\d+)/);
        const row = (rows[r - 1] ||= []);
        d.values[0].forEach((v, i) => { row[col.charCodeAt(0) - 65 + i] = tamper && i === 1 ? 'X' : v; });
      }
      return res(200, {});
    }
    return res(404, {});
  };
  return { fetch, calls, rows };
}

/** A whole spreadsheet: named tabs with their own row limits, tabs that can be made, cleared and grown. */
export function fakeBook() {
  const tabs = { Leads: { id: 1, max: 1000, rows: [['Lead ID']] } };
  const st = { tabs, down: false };
  const res = (s, b = {}) => new Response(JSON.stringify(b), { status: s });
  st.fetch = async (url, init = {}) => {
    const u = new URL(url), p = decodeURIComponent(u.pathname), m = init.method || 'GET', b = m !== 'GET' && !u.host.startsWith('oauth2') ? JSON.parse(init.body) : null;
    if (st.down) return res(503);
    if (u.host.startsWith('oauth2')) return res(200, { access_token: 'tok', expires_in: 3600 });
    if (p.endsWith('/S') && m === 'GET') return res(200, { sheets: Object.entries(tabs).map(([title, t]) => ({ properties: { title, sheetId: t.id, gridProperties: { rowCount: t.max } } })) });
    if (p.endsWith('/S:batchUpdate')) {
      for (const r of b.requests) {
        if (r.addSheet) { const q = r.addSheet.properties; if (tabs[q.title]) return res(400); tabs[q.title] = { id: Math.random(), max: q.gridProperties.rowCount, rows: [] }; }
        if (r.appendDimension) Object.values(tabs).find((t) => t.id === r.appendDimension.sheetId).max += r.appendDimension.length;
      }
      return res(200);
    }
    const put = (range, values) => {
      const [, tab, col, row] = range.match(/^'?([^'!]+)'?!([A-Z])(\d+)/), t = tabs[tab];
      if (!t || +row + values.length - 1 > t.max) return false;
      values.forEach((vals, i) => { const r = (t.rows[row - 1 + i] ||= []); vals.forEach((v, j) => { r[col.charCodeAt(0) - 65 + j] = v; }); });
      return true;
    };
    if (p.endsWith('/values:batchUpdate')) return b.data.every((d) => put(d.range, d.values)) ? res(200) : res(400);
    const range = p.split('/values/')[1], clear = range.endsWith(':clear');
    const [, tab, a1] = range.replace(/:clear$/, '').match(/^'?([^'!]+)'?!(.+)$/);
    if (!tabs[tab]) return res(400);
    if (clear) { const [, a, z] = a1.match(/^A(\d+):Z(\d+)$/); for (let i = a - 1; i < z; i++) if (tabs[tab].rows[i]) tabs[tab].rows[i] = []; return res(200); }
    if (m === 'PUT') return put(range, b.values) ? res(200) : res(400);
    if (a1 === 'A:A') { const v = tabs[tab].rows.map((r) => (r?.[0] ? [r[0]] : [])); while (v.length && !v.at(-1).length) v.pop(); return res(200, { values: v }); }
    return res(200, { values: [tabs[tab].rows[a1.match(/\d+/)[0] - 1] || []] });
  };
  return st;
}
