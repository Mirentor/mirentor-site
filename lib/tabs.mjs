// tabs.mjs: the two tabs the site adds to the lead log, "Site partners" (one row per partner form) and "Site visits"
// (one row per visit, rewritten whole). Each tab is made, with its headings, the first time it is needed.
import { PARTNER_HEADER, partnerRow } from './partner.mjs';
import { VISIT_HEADER, visitRows } from './events.mjs';

export const PARTNERS = 'Site partners';
export const VISITS = 'Site visits';

export function createTabs({ sheets, partners, events, log = console.error }) {
  let chain = Promise.resolve();
  const serial = (fn) => { const run = chain.then(fn, fn); chain = run.catch(() => {}); return run; };
  const ready = new Set();
  let written = -1;
  async function ensure(title, header) {
    if (ready.has(title)) return;
    await sheets.ensureTab(title, header);
    ready.add(title);
  }

  /** One partner form in the tab exactly once, read back before it counts as saved. */
  const syncPartner = (entry) => serial(async () => {
    if (entry.row != null) return entry.row;
    await ensure(PARTNERS, PARTNER_HEADER);
    const ids = await sheets.columnOf(PARTNERS);
    let row = ids.indexOf(entry.leadId) + 1;
    if (!row) {
      const cells = partnerRow(entry);
      row = Math.max(ids.length, 1) + 1;
      await sheets.putRows(PARTNERS, row, [cells]);
      const back = (await sheets.columnOf(PARTNERS))[row - 1];
      if (back !== cells[0]) throw new Error(`read-back mismatch on ${PARTNERS} row ${row}`);
    }
    partners.markSynced(entry.id, row);
    return row;
  });

  const syncVisits = () => serial(async () => {
    const v = events.version();
    if (v === written) return false;
    await ensure(VISITS, VISIT_HEADER);
    const rows = visitRows(events.visits());
    await sheets.putRows(VISITS, 2, rows, { clearBelow: true });
    written = v;
    return true;
  });

  async function tick() {
    for (const e of partners.pending()) {
      try { await syncPartner(e); } catch (err) { log(`partner ${e.leadId}: ${err.message}`); break; }
    }
    try { await syncVisits(); } catch (err) { log(`site visits: ${err.message}`); }
  }
  return { syncPartner, syncVisits, tick };
}
