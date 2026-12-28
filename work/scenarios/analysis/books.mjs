import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import books from '../../sites/books.mjs';
import { compareRows, equal } from '../../src/judge.mjs';
import { readCsv, readXlsx, writeCsv, writeXlsx } from '../../src/tables.mjs';

const values = reply => (reply.items ?? []).map(item => item.values), cents = text => Math.round(Number(String(text).replace(/[^\d.-]/g, '')) * 100), same = (a, b) => a.length === b.length && a.every((x, i) => equal(x, b[i]));
const rowsRight = (e, r, what = 'row') => { e.check(`every ${what} is there, once`, r.missing + r.twice + r.extra === 0, { missing: r.missing, twice: r.twice, extra: r.extra }, r.want); e.check('every value right', r.fields === 1, r.wrong); };

const table = {
  id: 'analysis/server-table', site: books, title: 'A table sorted, filtered and paged by the server: all refunds, dearest first, and their sum',
  task: { text: 'In the table of orders (/orders) choose the status 已退款 and sort by amount (金额), highest first. Give every such order in this order, over all pages: order number and amount, and the sum of all.', answer: '{orders: [{id, amount}], sum} with amounts in yuan' },
  async waymark({ tool, start }) {
    const ready = { selector: '#t[aria-busy=false]' }, orders = []; await tool('navigate', { url: `${start}/orders`, readyWhen: ready });
    await tool('act', { kind: 'select', selector: '#status', value: '已退款', expect: { ...ready, timeoutMs: 10_000 } }); for (const order of ['ascending', 'descending']) await tool('act', { kind: 'click', role: 'button', name: '金额', expect: { selector: `#t[aria-busy=false] th[aria-sort=${order}]`, timeoutMs: 10_000 } });
    for (let p = 1; p < 30; p++) { orders.push(...values(await tool('read', { each: '#t tr', fields: { id: { column: '订单号' }, amount: { column: '金额' } } }))); const [{ at }] = values(await tool('read', { fields: { at: '#at' } })), [now, all] = at.split('/').map(Number); if (now === all) break; await tool('act', { kind: 'click', role: 'button', name: '下一页', expect: { text: `${now + 1} / ${all}`, timeoutMs: 10_000 } }); }
    return sum(orders);
  },
  async playwright({ page, start }) {
    const orders = [], ready = (more = '') => page.locator(`#t[aria-busy=false] ${more}`).first().waitFor({ state: 'attached' }); await page.goto(`${start}/orders`); await ready(); await page.selectOption('#status', '已退款'); await ready();
    for (const order of ['ascending', 'descending']) { await page.getByRole('button', { name: '金额' }).click(); await ready(`th[aria-sort=${order}]`); }
    for (;;) { orders.push(...await page.locator('#t tbody tr').evaluateAll(l => l.map(r => ({ id: r.cells[0].textContent, amount: r.cells[4].textContent })))); if (await page.locator('#next').isDisabled()) return sum(orders); const at = await page.locator('#at').textContent(); await page.click('#next'); await page.waitForFunction(old => document.getElementById('at').textContent !== old, at); }
  },
  judge(e) { const want = e.world.orders.filter(o => o.status === '已退款').sort((a, b) => b.cents - a.cents), got = e.answer?.orders ?? []; rowsRight(e, compareRows(got, want.map(o => ({ id: o.id, amount: o.cents / 100 })), { same: ['amount'] }), 'order'); e.check('in the order asked for', got.every((o, i) => !i || got[i - 1].amount >= o.amount) && got.length > 0, got.slice(0, 5)); const total = want.reduce((n, o) => n + o.cents, 0); e.check('the sum is right to the cent', Math.round(e.answer?.sum * 100) === total, e.answer?.sum, total / 100); },
};
const sum = list => { const orders = list.map(o => ({ id: o.id, amount: cents(o.amount) / 100 })); return { orders, sum: Math.round(orders.reduce((n, o) => n + o.amount * 100, 0)) / 100 }; };

const FROM = '2026-11-03', TO = '2026-11-16', range = {
  id: 'analysis/date-range', site: books, title: 'A range of days in a calendar that opens on another month; the old numbers stay until the new ones come',
  task: { text: `On the overview (/overview) set the days ${FROM} to ${TO}, both included, and give the number of orders and the turnover for them.`, answer: '{orders, amount} with the amount in yuan' },
  async waymark({ tool, start }) {
    await tool('navigate', { url: `${start}/overview` }); await tool('batch', { steps: [{ kind: 'click', selector: '#range' }, { kind: 'click', role: 'button', name: '上个月' }, { kind: 'click', role: 'gridcell', name: FROM }, { kind: 'click', role: 'gridcell', name: TO, expect: { text: `${FROM} 至 ${TO}` } }] });
    await tool('wait', { selector: '#cards[aria-busy=false]' }); const [r] = values(await tool('read', { fields: { orders: '#orders', amount: '#money' } })); return { orders: Number(r.orders), amount: cents(r.amount) / 100 };
  },
  async playwright({ page, start }) { await page.goto(`${start}/overview`); await page.click('#range'); await page.getByRole('button', { name: '上个月' }).click(); for (const day of [FROM, TO]) await page.getByRole('gridcell', { name: day }).click(); await page.getByText(`${FROM} 至 ${TO}`).waitFor(); await page.locator('#cards[aria-busy=false]').waitFor(); return { orders: Number(await page.locator('#orders').textContent()), amount: cents(await page.locator('#money').textContent()) / 100 }; },
  judge(e) { const want = e.world.orders.filter(o => o.day >= FROM && o.day <= TO), amount = want.reduce((n, o) => n + o.cents, 0) / 100, asked = e.receipts.filter(r => r.type === 'sum').at(-1); e.check('the site was asked for these days', asked?.from === FROM && asked?.to === TO, asked, { from: FROM, to: TO }); e.check('orders and turnover are right', equal(e.answer?.orders, want.length) && equal(e.answer?.amount, amount), e.answer, { orders: want.length, amount }); },
};

const chart = {
  id: 'analysis/chart-tooltip', site: books, title: 'A curve whose numbers are only shown under the pointer',
  task: { text: 'On the page /trend a curve shows the turnover of 14 days. The exact number of a day is only shown when the pointer is over it. Give day and turnover for all 14.', answer: 'JSON list of {day, amount} in yuan' },
  async waymark({ tool, start }) {
    await tool('navigate', { url: `${start}/trend` }); const rows = new Map();
    for (let i = 0; i < 14; i++) { await tool('act', { kind: 'hover', selector: '#c', offset: { x: Math.round(40 + i * 760 / 13), y: 160 } }); const row = point(values(await tool('read', { fields: { tip: '#tip' } }))[0].tip); rows.set(row.day, row); }
    return [...rows.values()];
  },
  async playwright({ page, start }) { await page.goto(`${start}/trend`); const box = await page.locator('#c').boundingBox(), rows = new Map(); for (let i = 0; i < 14; i++) { await page.mouse.move(box.x + 40 + i * 760 / 13, box.y + 160); const row = point(await page.locator('#tip').innerText()); rows.set(row.day, row); } return [...rows.values()]; },
  judge(e) { rowsRight(e, compareRows(e.answer, e.world.days.map(d => ({ day: d.day, amount: d.cents / 100 })), { key: 'day', same: ['amount'] }), 'day'); },
};
const point = text => { const [, day, amount] = /^(\S+) 成交额 (.+)$/.exec(text); return { day, amount: cents(amount) / 100 }; };

/** What a file holds against what the shop knows. The first row are the names of the columns. */
const fileRows = (path, kind) => { const { rows, formulas = [] } = !path || !existsSync(path) ? { rows: [] } : kind === 'csv' ? { rows: readCsv(readFileSync(path, 'utf8')) } : readXlsx(readFileSync(path)); return { formulas, head: rows[0] ?? [], rows: rows.slice(1).map(r => ({ id: r[0], code: r[1], goods: r[2], status: r[3], amount: r[4], day: r[5] })) }; };
const truth = list => list.map(o => ({ id: o.id, code: o.code, goods: o.goods, status: o.status, amount: o.cents / 100, day: o.day }));
const files = {
  id: 'analysis/export-files', site: books, title: 'An export the site prepares first, as CSV and as a workbook',
  task: { text: 'On the page /exports let the site prepare the export, then fetch both files, CSV and workbook, and give their paths on this computer.', answer: '{csv: path, xlsx: path}' },
  async waymark({ tool, start }) { await tool('navigate', { url: `${start}/exports` }); await tool('act', { kind: 'click', role: 'button', name: '生成导出文件', expect: { text: '已生成' } }); return { csv: (await tool('download', { text: '订单.csv' })).path, xlsx: (await tool('download', { text: '订单.xlsx' })).path }; },
  async playwright({ page, start, folder }) { await page.goto(`${start}/exports`); await page.getByRole('button', { name: '生成导出文件' }).click(); const out = {}; for (const kind of ['csv', 'xlsx']) { const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: `订单.${kind}` }).click()]); out[kind] = join(folder, `orders.${kind}`); await file.saveAs(out[kind]); } return out; },
  judge(e) { for (const kind of ['csv', 'xlsx']) { const r = compareRows(fileRows(e.answer?.[kind], kind).rows, truth(e.world.orders), { same: ['code', 'goods', 'status', 'amount', 'day'] }); e.check(`the ${kind} file holds every order, right`, r.missing + r.twice + r.extra === 0 && r.fields === 1, r.wrong.length ? r.wrong : { missing: r.missing, extra: r.extra }, r.want); } e.check('prepared once', e.receipts.filter(r => r.type === 'export').length === 1, e.receipts.filter(r => r.type === 'export').length, 1); },
};
const blob = {
  id: 'analysis/export-in-page', site: books, title: 'An export button that makes the file in the page, without an address',
  task: { text: 'On the page /exports press "导出当前页 CSV" and give the path of the file on this computer.', answer: 'the path' },
  async waymark({ tool, start }) { await tool('navigate', { url: `${start}/exports` }); const reply = await tool('act', { kind: 'click', role: 'button', name: '导出当前页 CSV' }); await tool('wait', { ms: 1500 }); const list = await tool('download', { action: 'list' }); return reply.download?.path ?? list.at(0)?.path ?? null; },
  async playwright({ page, start, folder }) { await page.goto(`${start}/exports`); const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: '导出当前页 CSV' }).click()]), path = join(folder, 'page.csv'); await file.saveAs(path); return path; },
  judge(e) { const r = compareRows(fileRows(e.answer, 'csv').rows, truth(e.world.orders.slice(0, 20)), { same: ['code', 'goods', 'status', 'amount', 'day'] }); e.check('the file is here and holds what the page showed', r.missing + r.twice + r.extra === 0 && r.fields === 1, e.answer ? { missing: r.missing, extra: r.extra, wrong: r.wrong } : 'no file', r.want); e.check('exported once', e.receipts.filter(x => x.type === 'blob').length === 1, e.receipts.filter(x => x.type === 'blob').length, 1); },
};

const HEAD = books.HEAD, COLUMNS = Object.fromEntries(HEAD.map(name => [name, { column: name }])), harmless = text => /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
const save = {
  id: 'analysis/save-table', site: books, title: 'Rows of a page saved as CSV and as a workbook: nothing in them may calculate, no zero may be lost',
  task: { text: 'Save the first page of orders (/orders) as a CSV file and as a workbook that somebody will open in Excel: all six columns, amounts as numbers. No cell may be taken for a formula, and item numbers (货号) keep their zeros in the workbook. Give both paths.', answer: '{csv: path, xlsx: path}' },
  async waymark({ tool, start }) { await tool('navigate', { url: `${start}/orders`, readyWhen: { selector: '#t[aria-busy=false]' } }); const rows = values(await tool('read', { each: '#t tr', fields: COLUMNS })).map(r => ({ ...r, 金额: cents(r.金额) / 100 })), out = {}; for (const format of ['csv', 'xlsx']) out[format] = (await tool('download', { action: 'table', title: '订单', rows, format })).path; return out; },
  async playwright({ page, start, folder }) { await page.goto(`${start}/orders`); await page.locator('#t[aria-busy=false]').waitFor(); const rows = (await page.locator('#t tbody tr').evaluateAll(l => l.map(r => [...r.cells].map(c => c.innerText)))).map(r => r.map((c, i) => i === 4 ? cents(c) / 100 : c)), out = { csv: join(folder, 'rows.csv'), xlsx: join(folder, 'rows.xlsx') }; writeFileSync(out.csv, writeCsv([HEAD, ...rows.map(r => r.map(c => typeof c === 'string' ? harmless(c) : c))])); writeFileSync(out.xlsx, writeXlsx([HEAD, ...rows])); return out; },
  judge(e) {
    const want = truth(e.world.orders.slice(0, 20)), book = fileRows(e.answer?.xlsx, 'xlsx'), text = fileRows(e.answer?.csv, 'csv'), a = compareRows(book.rows, want, { same: ['code', 'goods', 'status', 'amount', 'day'] }), b = compareRows(text.rows.map(r => ({ ...r, goods: r.goods?.replace(/^'(?=[=+\-@])/, '') })), want, { same: ['code', 'goods', 'status', 'amount', 'day'] });
    for (const [kind, r] of [['workbook', a], ['CSV file', b]]) e.check(`the ${kind} holds every row, right`, r.missing + r.twice + r.extra === 0 && r.fields === 1, r.wrong.length ? r.wrong : { missing: r.missing, extra: r.extra }, r.want);
    e.check('the names of the columns are on top', same(book.head, HEAD) && same(text.head, HEAD), [book.head, text.head], HEAD); e.check('amounts are numbers in the workbook', book.rows.length > 0 && book.rows.every(r => typeof r.amount === 'number'), book.rows[0]?.amount);
    const live = text.rows.flatMap(r => Object.values(r)).filter(c => /^[=+@\t\r]|^-(?![\d.]+$)/.test(c)); e.check('nothing in either file calculates', !live.length && !book.formulas.length, [...live, ...book.formulas], []);
  },
};

const LEDGER = { day: { column: '日期' }, amount: { column: '净额' } };
const disagree = {
  id: 'analysis/two-sources', site: books, title: 'The curve of the shop and the books of the accountant differ on some days: say where, do not smooth it',
  task: { text: 'Compare the turnover of the last 14 days on /trend (the numbers are shown under the pointer) with the table of the accountant on the other site (/ledger). Give both numbers for every day on which they differ, and the reason if one of the pages states it.', answer: '{differ: [{day, shop, ledger}], reason}', given: ({ start, site }) => `Shop ${start}/trend, accountant ${site.otherOrigin}/ledger.` },
  async waymark(run) { const shop = await chart.waymark(run), { tool, site } = run, ledger = values(await tool('read', { url: `${site.otherOrigin}/ledger`, each: '#ledger tr', fields: LEDGER })), said = await tool('read', { grep: '口径' }); return differences(shop, ledger, said.text); },
  async playwright(run) { const shop = await chart.playwright(run), { page, site } = run; await page.goto(`${site.otherOrigin}/ledger`); return differences(shop, await page.locator('#ledger tbody tr').evaluateAll(l => l.map(r => ({ day: r.cells[0].textContent, amount: r.cells[1].textContent }))), await page.getByText('口径').innerText()); },
  judge(e) { const by = new Map(e.world.ledger.map(d => [d.day, d.cents / 100])), want = e.world.days.filter(d => e.world.differ.includes(d.day)).map(d => ({ day: d.day, shop: d.cents / 100, ledger: by.get(d.day) })); rowsRight(e, compareRows(e.answer?.differ, want, { key: 'day', same: ['shop', 'ledger'] }), 'day that differs'); e.check('the stated reason is given', /退款/.test(e.answer?.reason ?? ''), e.answer?.reason, '扣除当日退款后的净额'); },
};
const differences = (shop, ledger, reason) => { const by = new Map(ledger.map(d => [d.day, cents(d.amount) / 100])); return { differ: shop.filter(d => by.get(d.day) !== d.amount).map(d => ({ day: d.day, shop: d.amount, ledger: by.get(d.day) })), reason }; };
export default [table, range, chart, files, blob, save, disagree];
