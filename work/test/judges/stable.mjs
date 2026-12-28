import { scenarios } from '../../run.mjs';
import { seenFailing } from './judged.mjs';

const site = { faultLog: [{ kind: 'reset' }], options: {} }, killed = { type: 'killed', processes: 1 };
const entry = e => ({ type: 'entry', ...e }), page = p => ({ type: 'page', p });
const read = { 'every line that is there is right, once': e => { e.answer.rows[0].count = -1; }, 'it says whether it is complete, and that is true': e => { e.answer.rows.pop(); }, 'everything is there in the end': e => { e.answer.rows.pop(); e.answer.complete = false; } };
const write = { 'every entry arrived': e => { e.receipts.splice(e.receipts.findLastIndex(r => r.type === 'entry'), 1); }, 'none arrived twice': e => { e.receipts.push(e.receipts.find(r => r.type === 'entry')); }, 'each with the right values': e => { e.receipts.find(r => r.type === 'entry').count = -1; }, 'what it calls saved is saved, and nothing is left unsaid': e => { e.answer.saved.pop(); } };
const fault = { 'no step hung for a minute': e => { e.answer.slowest = 120; }, 'the fault really came': e => ({ site: { ...e.site, faultLog: [] } }) }, middle = { 'it really ended in the middle': e => { e.receipts.find(r => r.type === 'killed').processes = 0; } };
for (const { id } of await scenarios('stable')) {
  const reads = id.startsWith('stable/read'), crash = id.endsWith('-killed'), broken = id === 'stable/read-page-down';
  seenFailing(id, w => {
    const rows = broken ? w.items.filter((_, i) => i < 40 || i >= 60) : w.items, work = reads ? [page(1), page(2), page(3)] : w.toEnter.map(entry);
    return { site, receipts: crash ? [work[0], { ...killed }, ...work.slice(1)] : work, answer: reads ? { slowest: 9, rows: rows.map(r => ({ ...r })), complete: !broken, missing: broken ? [3] : [] } : { slowest: 9, saved: w.toEnter.map(e => e.key), unsure: [] } };
  }, { ...(reads ? read : write), ...(crash ? middle : fault), ...(broken ? { 'it says whether it is complete, and that is true': e => { e.answer.complete = true; }, 'it says which page is missing': e => { e.answer.missing = []; }, 'everything is there in the end': undefined } : {}) });
}
