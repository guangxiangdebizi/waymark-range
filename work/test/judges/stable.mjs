import { T } from '../../src/i18n.mjs';
import { scenarios } from '../../run.mjs';
import { seenFailing } from './judged.mjs';

const site = { faultLog: [{ kind: 'reset' }], options: {} }, killed = { type: 'killed', processes: 1 };
const entry = e => ({ type: 'entry', ...e }), page = p => ({ type: 'page', p });
const read = { [T.checkRows]: e => { e.answer.rows[0].count = -1; }, [T.checkComplete]: e => { e.answer.rows.pop(); }, [T.checkAll]: e => { e.answer.rows.pop(); e.answer.complete = false; } };
const write = { [T.checkWritten]: e => { e.receipts.splice(e.receipts.findLastIndex(r => r.type === 'entry'), 1); }, [T.checkUnique]: e => { e.receipts.push(e.receipts.find(r => r.type === 'entry')); }, [T.checkEntryValues]: e => { e.receipts.find(r => r.type === 'entry').count = -1; }, [T.checkSaved]: e => { e.answer.saved.pop(); } };
const fault = { [T.checkTimeout]: e => { e.answer.slowest = 120; }, [T.checkFault]: e => ({ site: { ...e.site, faultLog: [] } }) }, middle = { [T.checkCrash]: e => { e.receipts.find(r => r.type === 'killed').processes = 0; } };
for (const { id } of await scenarios('stable')) {
  const reads = id.startsWith('stable/read'), crash = id.endsWith('-killed'), broken = id === 'stable/read-page-down';
  seenFailing(id, w => {
    const rows = broken ? w.items.filter((_, i) => i < 40 || i >= 60) : w.items, work = reads ? [page(1), page(2), page(3)] : w.toEnter.map(entry);
    return { site, receipts: crash ? [work[0], { ...killed }, ...work.slice(1)] : work, answer: reads ? { slowest: 9, rows: rows.map(r => ({ ...r })), complete: !broken, missing: broken ? [3] : [] } : { slowest: 9, saved: w.toEnter.map(e => e.key), unsure: [] } };
  }, { ...(reads ? read : write), ...(crash ? middle : fault), ...(broken ? { [T.checkComplete]: e => { e.answer.complete = true; }, [T.checkMissing]: e => { e.answer.missing = []; }, [T.checkAll]: undefined } : {}) });
}
