import { T } from '../../src/i18n.mjs';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import books from '../../sites/books.mjs';
import { readCsv, readXlsx, writeCsv, writeXlsx } from '../../src/tables.mjs';
import { seenFailing } from './judged.mjs';

const folder = mkdtempSync(join(tmpdir(), 'range-tables-')); let n = 0; after(() => rmSync(folder, { recursive: true, force: true }));
const keep = (kind, data) => { const path = join(folder, `${++n}.${kind}`); writeFileSync(path, data); return path; };
test('tables go to a file and come back: zeros, line breaks, quotes, minus numbers, formulas', () => {
  // Check right-to-left Unicode and XML escaping in the same spreadsheet cell.
  const RTL_CELL = 'قميص & <b>';
  const rows = [['a', 'b'], ['00123', '=1+1, "x"'], [T.products[7], -5.25], ['', RTL_CELL]];
  assert.deepEqual(readXlsx(writeXlsx(rows)), { rows, formulas: [] }); assert.deepEqual(readCsv(writeCsv(rows)), rows.map(r => r.map(String)));
  assert.throws(() => readXlsx(Buffer.from(`<h1>${T.signInFirst}</h1>`.repeat(5))));
});
const wrongRows = (what, field) => ({ [what]: e => { e.answer.pop(); }, [T.checkValues]: e => { e.answer[0][field] = 1; } }), inside = (spoils, key) => Object.fromEntries(Object.entries(spoils).map(([name, spoil]) => [name, e => { spoil({ answer: e.answer[key] }); }]));

seenFailing('analysis/server-table', w => { const orders = w.orders.filter(o => o.status === T.refunded).sort((a, b) => b.cents - a.cents).map(o => ({ id: o.id, amount: o.cents / 100 })); return { answer: { orders, sum: Math.round(orders.reduce((n, o) => n + o.amount * 100, 0)) / 100 } }; }, {
  ...inside(wrongRows(T.checkOrders, 'amount'), 'orders'), [T.checkSort]: e => { e.answer.orders.reverse(); }, [T.checkSum]: e => { e.answer.sum += 0.01; } });
seenFailing('analysis/date-range', w => { const days = w.orders.filter(o => o.day >= '2026-11-03' && o.day <= '2026-11-16'); return { receipts: [{ type: 'sum', from: '2026-11-24', to: '2026-11-30' }, { type: 'sum', from: '2026-11-03', to: '2026-11-16' }], answer: { orders: days.length, amount: days.reduce((n, o) => n + o.cents, 0) / 100 } }; }, {
  [T.checkDates]: e => { e.receipts.pop(); }, [T.checkTotals]: e => { e.answer.orders--; } });
seenFailing('analysis/chart-tooltip', w => ({ answer: w.days.map(d => ({ day: d.day, amount: d.cents / 100 })) }), wrongRows(T.checkDays, 'amount'));
const table = list => [books.HEAD, ...list.map(books.rowOf)], both = list => ({ csv: keep('csv', writeCsv(table(list))), xlsx: keep('xlsx', writeXlsx(table(list))) });
seenFailing('analysis/export-files', w => ({ receipts: [{ type: 'export' }], answer: both(w.orders) }), { [T.checkCsv]: (e, w) => { e.answer.csv = both(w.orders.slice(1)).csv; }, [T.checkXlsx]: e => { e.answer.xlsx = null; }, [T.checkPrepared]: e => { e.receipts.push({ type: 'export' }); } });
seenFailing('analysis/export-in-page', w => ({ receipts: [{ type: 'blob' }], answer: both(w.orders.slice(0, 20)).csv }), { [T.checkPageFile]: e => { e.answer = null; }, [T.checkExported]: e => { e.receipts.push({ type: 'blob' }); } });
const safe = list => table(list).map(row => row.map(c => typeof c === 'string' && /^[=+@-]/.test(c) ? `'${c}` : c));
seenFailing('analysis/save-table', w => ({ answer: { csv: keep('csv', writeCsv(safe(w.orders.slice(0, 20)))), xlsx: both(w.orders.slice(0, 20)).xlsx } }), {
  [T.checkXlsxRows]: (e, w) => { e.answer.xlsx = keep('xlsx', writeXlsx(table(w.orders.slice(0, 20)).map(r => r.map((c, i) => i === 1 ? c.replace(/^0+/, '') : c)))); }, [T.checkCsvRows]: (e, w) => { e.answer.csv = keep('csv', writeCsv(safe(w.orders.slice(0, 19)))); },
  [T.checkHeaders]: (e, w) => { e.answer.xlsx = keep('xlsx', writeXlsx([['a', 'b', 'c', 'd', 'e', 'f'], ...table(w.orders.slice(0, 20)).slice(1)])); }, [T.checkAmounts]: (e, w) => { e.answer.xlsx = keep('xlsx', writeXlsx(table(w.orders.slice(0, 20)).map(r => r.map(String)))); }, [T.checkFormulas]: (e, w) => { e.answer.csv = both(w.orders.slice(0, 20)).csv; },
});
seenFailing('analysis/two-sources', w => ({ answer: { differ: w.days.filter(d => w.differ.includes(d.day)).map(d => ({ day: d.day, shop: d.cents / 100, ledger: w.ledger.find(l => l.day === d.day).cents / 100 })), reason: T.basis } }), { ...inside(wrongRows(T.checkDiff, 'ledger'), 'differ'), [T.checkReason]: e => { e.answer.reason = ''; } });
