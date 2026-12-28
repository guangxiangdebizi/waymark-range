import feed from '../../sites/feed.mjs';
import { compareRows } from '../../src/judge.mjs';

const FIELDS = { id: '@data-id', title: 'a.t', plays: '.plays', exact: '.plays@title', day: 'time' };
/** A creator's works, all of them, once each, without the advertisements between them. */
const judge = ({ world, answer, check, metric, requests, site }) => {
  // A work that appears while one collects may be in the answer or not; every other one has to be.
  const rows = (answer ?? []).filter(r => r.id !== world.late.id), r = compareRows(rows, world.works, { same: ['title', 'plays', 'exact', 'day'] });
  check('every work is there', r.missing === 0, `${r.found} of ${r.want}`, r.firstMissing); check('no work twice', r.twice === 0, r.twice, 0);
  check('nothing that is no work', r.extra === 0, r.extra, 0); check('every value right', r.fields === 1, r.wrong.length ? r.wrong : r.fields, 1);
  metric('recall', r.recall); metric('loads', requests.length); void site;
};
const text = 'Collect every work on this creator\'s page: id (data-id), title, plays as shown, exact plays (title attribute of the counter), day. No advertisements. Each work once.';
const spec = { site: feed, judge, task: { text, answer: 'JSON list of {id, title, plays, exact, day}' } };
const each = '.card:not(.promo)';

export default [
  { ...spec, id: 'metadata/feed-pages', title: 'Works on numbered pages; one is published meanwhile', options: { mode: 'pages' },
    async waymark({ tool, start }) { const rows = new Map(); let url = start, id; for (let i = 0; url && i < 50; i++) { if (id) await tool('navigate', { page: id, url }); else id = (await tool('tabs', { action: 'new', url })).id; const reply = await tool('read', { page: id, each, fields: FIELDS, key: 'id' }); for (const row of values(reply)) rows.set(row.id, row); const next = await tool('read', { page: id, fields: { next: { selector: 'a[rel=next]', attr: 'href', optional: true } } }); url = values(next)[0]?.next ?? null; } return [...rows.values()]; },
    async playwright({ page, start }) { const rows = []; for (let url = start; url;) { await page.goto(url); rows.push(...await grab(page)); url = await page.locator('a[rel=next]').evaluateAll(l => l[0]?.href ?? null); } return rows; } },
  { ...spec, id: 'metadata/feed-scroll', title: 'Works that load while one scrolls; one is published meanwhile', options: { mode: 'scroll', grows: true }, waymark: scrolling, playwright: rolling },
  { ...spec, id: 'metadata/feed-virtual', title: 'Works in a box that keeps only the rows in view', options: { mode: 'virtual' }, waymark: scrolling,
    async playwright({ page, start }) { await page.goto(start); await page.locator(each).first().waitFor(); const rows = new Map(); for (let still = 0; still < 4;) { const n = rows.size; for (const r of await grab(page)) rows.set(r.id, r); still = rows.size === n ? still + 1 : 0; await page.evaluate(() => document.getElementById('box').scrollBy(0, 450)); await page.waitForTimeout(60); } return [...rows.values()]; } },
  { ...spec, id: 'metadata/feed-more', title: 'Works behind a button for more', options: { mode: 'more' },
    async waymark({ tool, start }) { const { id: page } = await tool('tabs', { action: 'new', url: start }); for (let i = 0; i < 60; i++) { const left = await tool('evaluate', { page, expression: '!!document.getElementById("more")' }); if (!left.result) break; await tool('act', { page, kind: 'click', selector: '#more' }); await tool('wait', { page, expression: '!document.getElementById("more") || document.getElementById("state").textContent === ""', timeout: 15000 }, { may: true }); } return values(await tool('read', { page, each, fields: FIELDS, key: 'id', maxItems: 5000 })); },
    async playwright({ page, start }) { await page.goto(start); while (await page.locator('#more').count()) { const n = await page.locator('.card').count(); await page.click('#more'); await page.waitForFunction(m => document.querySelectorAll('.card').length > m, n); } return grab(page); } },
];
const values = reply => (reply.items ?? []).map(item => item.values);
async function scrolling({ tool, start, metric }) { const reply = await tool('read', { url: start, newTab: true, each, fields: FIELDS, key: 'id', maxItems: 5000, scrolls: 200 }); metric('stopped', reply.stopped); return values(reply); }
async function rolling({ page, start }) { await page.goto(start); for (let still = 0, n = 0; still < 6;) { await page.evaluate(() => scrollTo(0, document.body.scrollHeight)); await page.waitForTimeout(120); const m = await page.locator('.card').count(); still = m === n ? still + 1 : 0; n = m; } return [...new Map((await grab(page)).map(r => [r.id, r])).values()]; }
const grab = page => page.locator(each).evaluateAll(list => list.map(e => ({ id: e.dataset.id, title: e.querySelector('.t').textContent, plays: e.querySelector('.plays').textContent, exact: e.querySelector('.plays').title, day: e.querySelector('time').textContent })));
