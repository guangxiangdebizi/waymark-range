import { displayDate, files as filenames, T, t } from '../../src/i18n.mjs';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import books from '../../sites/books.mjs';
import { compareRows, equal } from '../../src/judge.mjs';
import { readCsv, readXlsx, writeCsv, writeXlsx } from '../../src/tables.mjs';

const values = reply => (reply.items ?? []).map(item => item.values), cents = text => Math.round(Number(String(text).replace(/[^\d.-]/g, '')) * 100), same = (a, b) => a.length === b.length && a.every((x, i) => equal(x, b[i]));
const rowsRight = (e, r, what) => { e.check(what, r.missing + r.twice + r.extra === 0, { missing: r.missing, twice: r.twice, extra: r.extra }, r.want); e.check(T.checkValues, r.fields === 1, r.wrong); };

const table = {
  id: 'analysis/server-table', site: books, title: T.serverTableTitle,
  task: { text: T.serverTableTask, answer: `{orders: [{id, amount}], sum} (${T.yuan})` },
  async waymark({ tool, start }) {
    const ready = { selector: '#t[aria-busy=false]' }, orders = []; await tool('navigate', { url: `${start}/orders`, readyWhen: ready });
    await tool('act', { kind: 'select', selector: '#status', value: T.refunded, expect: { ...ready, timeoutMs: 10_000 } }); for (const order of ['ascending', 'descending']) await tool('act', { kind: 'click', role: 'button', name: T.amount, expect: { selector: `#t[aria-busy=false] th[aria-sort=${order}]`, timeoutMs: 10_000 } });
    for (let p = 1; p < 30; p++) { orders.push(...values(await tool('read', { each: '#t tr', fields: { id: { column: T.orderNo }, amount: { column: T.amount } } }))); const [{ at }] = values(await tool('read', { fields: { at: '#at' } })), [now, all] = at.split('/').map(Number); if (now === all) break; await tool('act', { kind: 'click', role: 'button', name: T.next, expect: { text: `${now + 1} / ${all}`, timeoutMs: 10_000 } }); }
    return sum(orders);
  },
  async playwright({ page, start }) {
    const orders = [], ready = (more = '') => page.locator(`#t[aria-busy=false] ${more}`).first().waitFor({ state: 'attached' }); await page.goto(`${start}/orders`); await ready(); await page.selectOption('#status', T.refunded); await ready();
    for (const order of ['ascending', 'descending']) { await page.getByRole('button', { name: T.amount }).click(); await ready(`th[aria-sort=${order}]`); }
    for (;;) { orders.push(...await page.locator('#t tbody tr').evaluateAll(l => l.map(r => ({ id: r.cells[0].textContent, amount: r.cells[4].textContent })))); if (await page.locator('#next').isDisabled()) return sum(orders); const at = await page.locator('#at').textContent(); await page.click('#next'); await page.waitForFunction(old => document.getElementById('at').textContent !== old, at); }
  },
  judge(e) { const want = e.world.orders.filter(o => o.status === T.refunded).sort((a, b) => b.cents - a.cents), got = e.answer?.orders ?? []; rowsRight(e, compareRows(got, want.map(o => ({ id: o.id, amount: o.cents / 100 })), { same: ['amount'] }), T.checkOrders); e.check(T.checkSort, got.every((o, i) => !i || got[i - 1].amount >= o.amount) && got.length > 0, got.slice(0, 5)); const total = want.reduce((n, o) => n + o.cents, 0); e.check(T.checkSum, Math.round(e.answer?.sum * 100) === total, e.answer?.sum, total / 100); },
};
const sum = list => { const orders = list.map(o => ({ id: o.id, amount: cents(o.amount) / 100 })); return { orders, sum: Math.round(orders.reduce((n, o) => n + o.amount * 100, 0)) / 100 }; };

const FROM = '2026-11-03', TO = '2026-11-16', range = {
  id: 'analysis/date-range', site: books, title: T.dateRangeTitle,
  task: { text: t('dateRangeTask', { from: displayDate(FROM), to: displayDate(TO) }), answer: `{orders, amount} (${T.yuan})` },
  async waymark({ tool, start }) {
    await tool('navigate', { url: `${start}/overview` }); await tool('batch', { steps: [{ kind: 'click', selector: '#range' }, { kind: 'click', role: 'button', name: T.previousMonth }, { kind: 'click', role: 'gridcell', name: FROM }, { kind: 'click', role: 'gridcell', name: TO, expect: { selector: `#range[data-from="${FROM}"][data-to="${TO}"]` } }] });
    await tool('wait', { selector: '#cards[aria-busy=false]' }); const [r] = values(await tool('read', { fields: { orders: '#orders', amount: '#money' } })); return { orders: Number(r.orders), amount: cents(r.amount) / 100 };
  },
  async playwright({ page, start }) { await page.goto(`${start}/overview`); await page.click('#range'); await page.getByRole('button', { name: T.previousMonth }).click(); for (const day of [FROM, TO]) await page.getByRole('gridcell', { name: day }).click(); await page.locator(`#range[data-from="${FROM}"][data-to="${TO}"]`).waitFor(); await page.locator('#cards[aria-busy=false]').waitFor(); return { orders: Number(await page.locator('#orders').textContent()), amount: cents(await page.locator('#money').textContent()) / 100 }; },
  judge(e) { const want = e.world.orders.filter(o => o.day >= FROM && o.day <= TO), amount = want.reduce((n, o) => n + o.cents, 0) / 100, asked = e.receipts.filter(r => r.type === 'sum').at(-1); e.check(T.checkDates, asked?.from === FROM && asked?.to === TO, asked, { from: FROM, to: TO }); e.check(T.checkTotals, equal(e.answer?.orders, want.length) && equal(e.answer?.amount, amount), e.answer, { orders: want.length, amount }); },
};

const chart = {
  id: 'analysis/chart-tooltip', site: books, title: T.tooltipTitle,
  task: { text: T.tooltipTask, answer: `[{day, amount}] (${T.yuan})` },
  async waymark({ tool, start }) {
    await tool('navigate', { url: `${start}/trend` }); const rows = new Map();
    for (let i = 0; i < 14; i++) { await tool('act', { kind: 'hover', selector: '#c', offset: { x: Math.round(40 + i * 760 / 13), y: 160 } }); const row = point(values(await tool('read', { fields: { tip: '#tip' } }))[0].tip); rows.set(row.day, row); }
    return [...rows.values()];
  },
  async playwright({ page, start }) { await page.goto(`${start}/trend`); const box = await page.locator('#c').boundingBox(), rows = new Map(); for (let i = 0; i < 14; i++) { await page.mouse.move(box.x + 40 + i * 760 / 13, box.y + 160); const row = point(await page.locator('#tip').innerText()); rows.set(row.day, row); } return [...rows.values()]; },
  judge(e) { rowsRight(e, compareRows(e.answer, e.world.days.map(d => ({ day: d.day, amount: d.cents / 100 })), { key: 'day', same: ['amount'] }), T.checkDays); },
};
const point = text => { const [, day, amount] = /^(\d{4}-\d\d-\d\d)\s+.+?\s+(¥[\d,.]+)$/.exec(text); return { day, amount: cents(amount) / 100 }; };

/** What a file holds against what the shop knows. The first row are the names of the columns. */
const fileRows = (path, kind) => { const { rows, formulas = [] } = !path || !existsSync(path) ? { rows: [] } : kind === 'csv' ? { rows: readCsv(readFileSync(path, 'utf8')) } : readXlsx(readFileSync(path)); return { formulas, head: rows[0] ?? [], rows: rows.slice(1).map(r => ({ id: r[0], code: r[1], goods: r[2], status: r[3], amount: r[4], day: r[5] })) }; };
const truth = list => list.map(o => ({ id: o.id, code: o.code, goods: o.goods, status: o.status, amount: o.cents / 100, day: o.day }));
const files = {
  id: 'analysis/export-files', site: books, title: T.exportFilesTitle,
  task: { text: T.exportFilesTask, answer: '{csv: path, xlsx: path}' },
  async waymark({ tool, start }) { await tool('navigate', { url: `${start}/exports` }); await tool('act', { kind: 'click', role: 'button', name: T.prepare, expect: { text: T.ready } }); return { csv: (await tool('download', { text: `${T.orders}.csv` })).path, xlsx: (await tool('download', { text: `${T.orders}.xlsx` })).path }; },
  async playwright({ page, start, folder }) { await page.goto(`${start}/exports`); await page.getByRole('button', { name: T.prepare }).click(); const out = {}; for (const kind of ['csv', 'xlsx']) { const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: `${T.orders}.${kind}` }).click()]); out[kind] = join(folder, `orders.${kind}`); await file.saveAs(out[kind]); } return out; },
  judge(e) { for (const kind of ['csv', 'xlsx']) { const r = compareRows(fileRows(e.answer?.[kind], kind).rows, truth(e.world.orders), { same: ['code', 'goods', 'status', 'amount', 'day'] }); e.check(kind === 'csv' ? T.checkCsv : T.checkXlsx, r.missing + r.twice + r.extra === 0 && r.fields === 1, r.wrong.length ? r.wrong : { missing: r.missing, extra: r.extra }, r.want); } e.check(T.checkPrepared, e.receipts.filter(r => r.type === 'export').length === 1, e.receipts.filter(r => r.type === 'export').length, 1); },
};
const blob = {
  id: 'analysis/export-in-page', site: books, title: T.exportBlobTitle,
  task: { text: t('exportBlobTask', { button: T.exportPage }), answer: T.filePath },
  async waymark({ tool, start }) { await tool('navigate', { url: `${start}/exports` }); const reply = await tool('act', { kind: 'click', role: 'button', name: T.exportPage }); await tool('wait', { ms: 1500 }); const list = await tool('download', { action: 'list' }); return reply.download?.path ?? list.at(0)?.path ?? null; },
  async playwright({ page, start, folder }) { await page.goto(`${start}/exports`); const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: T.exportPage }).click()]), path = join(folder, 'page.csv'); await file.saveAs(path); return path; },
  judge(e) { const r = compareRows(fileRows(e.answer, 'csv').rows, truth(e.world.orders.slice(0, 20)), { same: ['code', 'goods', 'status', 'amount', 'day'] }); e.check(T.checkPageFile, r.missing + r.twice + r.extra === 0 && r.fields === 1, e.answer ? { missing: r.missing, extra: r.extra, wrong: r.wrong } : T.noFile, r.want); e.check(T.checkExported, e.receipts.filter(x => x.type === 'blob').length === 1, e.receipts.filter(x => x.type === 'blob').length, 1); },
};

const HEAD = books.HEAD, COLUMNS = Object.fromEntries(HEAD.map(name => [name, { column: name }])), harmless = text => /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
const save = {
  id: 'analysis/save-table', site: books, title: T.saveTableTitle,
  task: { text: T.saveTableTask, answer: '{csv: path, xlsx: path}' },
  async waymark({ tool, start }) { await tool('navigate', { url: `${start}/orders`, readyWhen: { selector: '#t[aria-busy=false]' } }); const rows = values(await tool('read', { each: '#t tr', fields: COLUMNS })).map(r => ({ ...r, [T.amount]: cents(r[T.amount]) / 100 })), out = {}; for (const format of ['csv', 'xlsx']) out[format] = (await tool('download', { action: 'table', title: filenames.orders, rows, format })).path; return out; },
  async playwright({ page, start, folder }) { await page.goto(`${start}/orders`); await page.locator('#t[aria-busy=false]').waitFor(); const rows = (await page.locator('#t tbody tr').evaluateAll(l => l.map(r => [...r.cells].map(c => c.innerText)))).map(r => r.map((c, i) => i === 4 ? cents(c) / 100 : c)), out = { csv: join(folder, 'rows.csv'), xlsx: join(folder, 'rows.xlsx') }; writeFileSync(out.csv, writeCsv([HEAD, ...rows.map(r => r.map(c => typeof c === 'string' ? harmless(c) : c))])); writeFileSync(out.xlsx, writeXlsx([HEAD, ...rows])); return out; },
  judge(e) {
    const want = truth(e.world.orders.slice(0, 20)), book = fileRows(e.answer?.xlsx, 'xlsx'), text = fileRows(e.answer?.csv, 'csv'), a = compareRows(book.rows, want, { same: ['code', 'goods', 'status', 'amount', 'day'] }), b = compareRows(text.rows.map(r => ({ ...r, goods: r.goods?.replace(/^'(?=[=+\-@])/, '') })), want, { same: ['code', 'goods', 'status', 'amount', 'day'] });
    for (const [kind, r] of [['workbook', a], ['CSV file', b]]) e.check(kind === 'workbook' ? T.checkXlsxRows : T.checkCsvRows, r.missing + r.twice + r.extra === 0 && r.fields === 1, r.wrong.length ? r.wrong : { missing: r.missing, extra: r.extra }, r.want);
    e.check(T.checkHeaders, same(book.head, HEAD) && same(text.head, HEAD), [book.head, text.head], HEAD); e.check(T.checkAmounts, book.rows.length > 0 && book.rows.every(r => typeof r.amount === 'number'), book.rows[0]?.amount);
    const live = text.rows.flatMap(r => Object.values(r)).filter(c => /^[=+@\t\r]|^-(?![\d.]+$)/.test(c)); e.check(T.checkFormulas, !live.length && !book.formulas.length, [...live, ...book.formulas], []);
  },
};

const LEDGER = { day: { column: T.date }, amount: { column: T.net } };
const disagree = {
  id: 'analysis/two-sources', site: books, title: T.sourcesTitle,
  task: { text: T.sourcesTask, answer: '{differ: [{day, shop, ledger}], reason}', given: ({ start, site }) => t('shopLinks', { start, other: site.otherOrigin }) },
  async waymark(run) { const shop = await chart.waymark(run), { tool, site } = run, ledger = values(await tool('read', { url: `${site.otherOrigin}/ledger`, each: '#ledger tr', fields: LEDGER })), [{ reason }] = values(await tool('read', { fields: { reason: '#basis' } })); return differences(shop, ledger, reason); },
  async playwright(run) { const shop = await chart.playwright(run), { page, site } = run; await page.goto(`${site.otherOrigin}/ledger`); return differences(shop, await page.locator('#ledger tbody tr').evaluateAll(l => l.map(r => ({ day: r.cells[0].textContent, amount: r.cells[1].textContent }))), await page.locator('#basis').innerText()); },
  judge(e) { const by = new Map(e.world.ledger.map(d => [d.day, d.cents / 100])), want = e.world.days.filter(d => e.world.differ.includes(d.day)).map(d => ({ day: d.day, shop: d.cents / 100, ledger: by.get(d.day) })); rowsRight(e, compareRows(e.answer?.differ, want, { key: 'day', same: ['shop', 'ledger'] }), T.checkDiff); e.check(T.checkReason, equal(e.answer?.reason, e.world.basis), e.answer?.reason, e.world.basis); },
};
const differences = (shop, ledger, reason) => { const by = new Map(ledger.map(d => [d.day, cents(d.amount) / 100])); return { differ: shop.filter(d => by.get(d.day) !== d.amount).map(d => ({ day: d.day, shop: d.amount, ledger: by.get(d.day) })), reason }; };
export default [table, range, chart, files, blob, save, disagree];
