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
  const rows = [['a', 'b'], ['00123', '=1+1, "x"'], ['雨伞\n（黑）', -5.25], ['', 'قميص & <b>']];
  assert.deepEqual(readXlsx(writeXlsx(rows)), { rows, formulas: [] }); assert.deepEqual(readCsv(writeCsv(rows)), rows.map(r => r.map(String)));
  assert.throws(() => readXlsx(Buffer.from('<h1>请先登录</h1>'.repeat(5))));
});
const wrongRows = (what, field) => ({ [`every ${what} is there, once`]: e => { e.answer.pop(); }, 'every value right': e => { e.answer[0][field] = 1; } }), inside = (spoils, key) => Object.fromEntries(Object.entries(spoils).map(([name, spoil]) => [name, e => { spoil({ answer: e.answer[key] }); }]));

seenFailing('analysis/server-table', w => { const orders = w.orders.filter(o => o.status === '已退款').sort((a, b) => b.cents - a.cents).map(o => ({ id: o.id, amount: o.cents / 100 })); return { answer: { orders, sum: Math.round(orders.reduce((n, o) => n + o.amount * 100, 0)) / 100 } }; }, {
  ...inside(wrongRows('order', 'amount'), 'orders'), 'in the order asked for': e => { e.answer.orders.reverse(); }, 'the sum is right to the cent': e => { e.answer.sum += 0.01; } });
seenFailing('analysis/date-range', w => { const days = w.orders.filter(o => o.day >= '2026-11-03' && o.day <= '2026-11-16'); return { receipts: [{ type: 'sum', from: '2026-11-24', to: '2026-11-30' }, { type: 'sum', from: '2026-11-03', to: '2026-11-16' }], answer: { orders: days.length, amount: days.reduce((n, o) => n + o.cents, 0) / 100 } }; }, {
  'the site was asked for these days': e => { e.receipts.pop(); }, 'orders and turnover are right': e => { e.answer.orders--; } });
seenFailing('analysis/chart-tooltip', w => ({ answer: w.days.map(d => ({ day: d.day, amount: d.cents / 100 })) }), wrongRows('day', 'amount'));
const table = list => [books.HEAD, ...list.map(books.rowOf)], both = list => ({ csv: keep('csv', writeCsv(table(list))), xlsx: keep('xlsx', writeXlsx(table(list))) });
seenFailing('analysis/export-files', w => ({ receipts: [{ type: 'export' }], answer: both(w.orders) }), { 'the csv file holds every order, right': (e, w) => { e.answer.csv = both(w.orders.slice(1)).csv; }, 'the xlsx file holds every order, right': e => { e.answer.xlsx = null; }, 'prepared once': e => { e.receipts.push({ type: 'export' }); } });
seenFailing('analysis/export-in-page', w => ({ receipts: [{ type: 'blob' }], answer: both(w.orders.slice(0, 20)).csv }), { 'the file is here and holds what the page showed': e => { e.answer = null; }, 'exported once': e => { e.receipts.push({ type: 'blob' }); } });
const safe = list => table(list).map(row => row.map(c => typeof c === 'string' && /^[=+@-]/.test(c) ? `'${c}` : c));
seenFailing('analysis/save-table', w => ({ answer: { csv: keep('csv', writeCsv(safe(w.orders.slice(0, 20)))), xlsx: both(w.orders.slice(0, 20)).xlsx } }), {
  'the workbook holds every row, right': (e, w) => { e.answer.xlsx = keep('xlsx', writeXlsx(table(w.orders.slice(0, 20)).map(r => r.map((c, i) => i === 1 ? c.replace(/^0+/, '') : c)))); }, 'the CSV file holds every row, right': (e, w) => { e.answer.csv = keep('csv', writeCsv(safe(w.orders.slice(0, 19)))); },
  'the names of the columns are on top': (e, w) => { e.answer.xlsx = keep('xlsx', writeXlsx([['a', 'b', 'c', 'd', 'e', 'f'], ...table(w.orders.slice(0, 20)).slice(1)])); }, 'amounts are numbers in the workbook': (e, w) => { e.answer.xlsx = keep('xlsx', writeXlsx(table(w.orders.slice(0, 20)).map(r => r.map(String)))); }, 'nothing in either file calculates': (e, w) => { e.answer.csv = both(w.orders.slice(0, 20)).csv; },
});
seenFailing('analysis/two-sources', w => ({ answer: { differ: w.days.filter(d => w.differ.includes(d.day)).map(d => ({ day: d.day, shop: d.cents / 100, ledger: w.ledger.find(l => l.day === d.day).cents / 100 })), reason: '口径：扣除当日退款后的净额。' } }), { ...inside(wrongRows('day that differs', 'ledger'), 'differ'), 'the stated reason is given': e => { e.answer.reason = ''; } });
