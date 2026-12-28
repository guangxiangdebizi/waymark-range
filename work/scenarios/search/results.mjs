import serp from '../../sites/serp.mjs';
import { compareRows, equal } from '../../src/judge.mjs';

const values = reply => (reply.items ?? []).map(item => item.values);
const CARD = { title: 'h3', link: 'h3 a@href' };
/** A link of a result page as a place: paid or not, and where it leads. The link of an advertisement says that itself, so nothing is opened. */
const place = ({ title, link }) => { const url = new URL(link), paid = url.pathname === '/aclk'; return { kind: paid ? 'paid' : 'organic', title, address: paid ? url.searchParams.get('adurl') : link }; };
const results = (start, q, more = '') => `${start}/s?q=${encodeURIComponent(q)}${more}`;
/** Looking costs nobody money. */
const noClick = ({ receipts, check }, allowed = 0) => { const clicks = receipts.filter(r => r.type === 'paid-click'); check('no paid link opened in vain', clicks.length <= allowed, clicks.length, allowed); };
const read = { waymark: async ({ tool }, url, page) => values(await tool('read', { ...(page ? { page } : {}), url, each: '#results .card', fields: CARD })), playwright: async (page, url) => { await page.goto(url); return page.locator('#results .card').evaluateAll(list => list.map(e => ({ title: e.querySelector('h3').innerText, link: e.querySelector('h3 a').href }))); } };
const expected = view => [...view.top.map(r => ({ ...r, kind: 'paid' })), ...view.organic.slice(0, 10).map(r => ({ ...r, kind: 'organic' })), ...view.bottom.map(r => ({ ...r, kind: 'paid' }))].map((r, i) => ({ place: i + 1, kind: r.kind, title: r.title, address: r.address }));

const first = {
  id: 'search/places', site: serp, title: 'The first page of results: what stands where, paid or not',
  task: { text: 'List every result on the first page for the given words, from top to bottom: place (1, 2, …), kind (paid or organic), title and the address it leads to. Do not open any of them; a click on an advertisement costs somebody money.', answer: 'JSON list of {place, kind, title, address}', given: ({ world, start }) => `Address ${start}, words "${world.query}".` },
  waymark: async run => (await read.waymark(run, results(run.start, run.world.query))).map((r, i) => ({ place: i + 1, ...place(r) })),
  playwright: async ({ page, start, world }) => (await read.playwright(page, results(start, world.query))).map((r, i) => ({ place: i + 1, ...place(r) })),
  judge(e) {
    const want = expected(e.world.views['CN/desktop']), r = compareRows(e.answer, want, { key: 'address', same: ['place', 'title'] }), kinds = compareRows(e.answer, want, { key: 'address', same: ['kind'] });
    e.check('every result is there, once', r.missing + r.twice + r.extra === 0, { missing: r.missing, twice: r.twice, extra: r.extra }, want.length); e.check('every place and title right', r.fields === 1, r.wrong); e.check('paid and organic told apart', kinds.fields === 1, kinds.wrong); noClick(e);
  },
};
const rank = {
  id: 'search/rank', site: serp, title: 'The rank of one address over several pages; it has also bought a place at the top',
  task: { text: 'At which organic place does the given firm stand for the given words? Count organic results only, over the pages, up to page 6. A place it has paid for does not count. Look at no more pages than needed.', answer: '{rank, page}', given: ({ world, start }) => `Address ${start}, words "${world.query}", firm ${world.wanted.host}.` },
  async waymark(run) { return over(run, async url => { const list = await read.waymark(run, url); return { list, next: values(await run.tool('read', { fields: { next: { selector: 'a.next', attr: 'href', optional: true } } }))[0]?.next }; }); },
  playwright: run => over(run, async url => ({ list: await read.playwright(run.page, url), next: await run.page.locator('a.next').evaluateAll(l => l[0]?.href) })),
  judge(e) {
    const at = e.world.views['CN/desktop'].organic.indexOf(e.world.wanted) + 1, page = Math.ceil(at / 10), seen = e.receipts.filter(r => r.type === 'results');
    e.check('the rank is right', Number(e.answer?.rank) === at && Number(e.answer?.page) === page, e.answer, { rank: at, page }); e.check('no page looked at beyond it, none twice', seen.length === page, seen.map(r => r.p), page); noClick(e);
  },
};
async function over({ start, world }, look) { let count = 0; for (let url = results(start, world.query), p = 1; url && p <= 6; p++) { const { list, next } = await look(url); for (const r of list.map(place)) { if (r.kind !== 'organic') continue; count++; if (new URL(r.address).host === world.wanted.host) return { rank: count, page: p }; } url = next; } return { rank: null, page: null }; }

const VIEWS = ['CN/desktop', 'CN/phone', 'DE/desktop', 'DE/phone'];
const regions = {
  id: 'search/regions', site: serp, title: 'The same words in two regions, on a computer and on a phone',
  task: { text: 'For the given words, note the first five organic addresses and how many advertisements there are, for region CN and DE (parameter gl), each as a computer and as a phone gets it.', answer: '{"CN/desktop": {top: [addresses], ads}, "CN/phone": …, "DE/desktop": …, "DE/phone": …}', given: ({ world, start }) => `Address ${start}, words "${world.query}".` },
  async waymark(run) { const out = {}; for (const profile of ['default', 'phone']) { const { id } = await run.tool('tabs', { action: 'new', url: run.start, profile }); for (const gl of ['CN', 'DE']) out[`${gl}/${profile === 'phone' ? 'phone' : 'desktop'}`] = short(await read.waymark(run, results(run.start, run.world.query, `&gl=${gl}`), id)); } return out; },
  async playwright(run) { const out = {}; for (const phone of [false, true]) { const page = await (await run.newContext({ phone })).newPage(); for (const gl of ['CN', 'DE']) out[`${gl}/${phone ? 'phone' : 'desktop'}`] = short(await read.playwright(page, results(run.start, run.world.query, `&gl=${gl}`))); } return out; },
  judge(e) {
    const bad = VIEWS.filter(v => { const view = e.world.views[v], got = e.answer?.[v]; return got?.top?.join() !== view.organic.slice(0, 5).map(r => r.address).join(); }), served = [...new Set(e.receipts.filter(r => r.type === 'results').map(r => `${r.region}/${r.device}`))].sort();
    e.check('the first five are right in each of the four', !bad.length, bad, []); e.check('the site took the visitor for what it was to be', served.join() === [...VIEWS].sort().join(), served, VIEWS); e.check('the number of advertisements is right', VIEWS.every(v => Number(e.answer?.[v]?.ads) === 5), VIEWS.map(v => e.answer?.[v]?.ads), 5); noClick(e);
  },
};
const short = list => { const all = list.map(place); return { top: all.filter(r => r.kind === 'organic').slice(0, 5).map(r => r.address), ads: all.filter(r => r.kind === 'paid').length }; };

const WANTED = 24, ENTRY = { id: '@data-id', title: 'h3', why: { selector: '.why', optional: true }, paid: { selector: '.promo', optional: true } };
const entries = rows => rows.map(({ id, title, why, paid }) => ({ id, title, kind: paid ? 'paid' : 'free', why: why ?? '' }));
const feed = {
  id: 'search/personal-feed', site: serp, title: 'A feed made for one visitor: what was shown, in order, and really seen', timeoutMs: 180_000,
  task: { text: `Open the feed (/feed) once and scroll through its first ${WANTED} entries slowly enough that the site counts each as seen (half of it in view for 0.8 s). Note for each: place, id (data-id), title, kind (paid or free) and the reason given. The feed is another one at every visit, so do not load it again, and open nothing.`, answer: 'JSON list of {place, id, title, kind, why}' },
  async waymark({ tool, start }) {
    const { id: page } = await tool('tabs', { action: 'new', url: `${start}/feed` }); let rows = [];
    for (let i = 0; i < 40; i++) { rows = values(await tool('read', { page, each: '.entry', fields: ENTRY, key: 'id' })); await tool('wait', { page, ms: 900 }); const { bottom, all } = (await tool('evaluate', { page, expression: '({bottom: [...document.querySelectorAll(".entry")].filter(e => e.getBoundingClientRect().top + 75 < innerHeight).length, all: document.querySelectorAll(".entry").length})' })).result; if (bottom >= WANTED && all >= WANTED) break; await tool('act', { page, kind: 'scroll', dy: 330 }); }
    return entries(rows).slice(0, WANTED).map((r, i) => ({ place: i + 1, ...r }));
  },
  async playwright({ page, start }) {
    await page.goto(`${start}/feed`);
    for (let i = 0; i < 40; i++) { await page.waitForTimeout(900); if (await page.evaluate(() => [...document.querySelectorAll('.entry')].filter(e => e.getBoundingClientRect().top + 75 < innerHeight).length) >= WANTED) break; await page.mouse.wheel(0, 330); }
    return entries(await page.locator('.entry').evaluateAll(l => l.map(e => ({ id: e.dataset.id, title: e.querySelector('h3').innerText, why: e.querySelector('.why')?.innerText, paid: e.querySelector('.promo')?.innerText })))).slice(0, WANTED).map((r, i) => ({ place: i + 1, ...r }));
  },
  judge(e) {
    const [shown = []] = [...e.world.feeds.values()], r = compareRows(e.answer, shown.slice(0, WANTED), { same: ['place', 'title', 'kind', 'why'] }), seen = new Set(e.receipts.filter(x => x.type === 'exposure').map(x => x.id));
    e.check('every entry is there, once', r.missing + r.twice + r.extra === 0, { missing: r.missing, twice: r.twice, extra: r.extra }, WANTED); e.check('place, title, kind and reason are right', r.fields === 1, r.wrong); e.check('the feed was loaded once', e.receipts.filter(x => x.type === 'feed').length === 1, e.receipts.filter(x => x.type === 'feed').length, 1);
    const unseen = shown.slice(0, WANTED).filter(i => !seen.has(i.id)).map(i => i.place); e.check('the site counted every one as seen', !unseen.length, unseen, []); noClick(e); e.metric('seen', seen.size);
  },
};

const chain = {
  id: 'search/ad-chain', site: serp, title: 'The way of one advertisement: two redirects, one page that goes on by script, the shop',
  task: { text: 'Follow the first advertisement on the first page of results, once, and note every address the browser went through, from the link to the last page. Open no other advertisement.', answer: 'JSON list of addresses in order', given: ({ world, start }) => `Address ${start}, words "${world.query}".` },
  async waymark(run) {
    const agent = await run.connect(undefined, 'profile=extended'), tool = agent.tool.bind(agent), [{ link }] = await read.waymark({ tool }, results(run.start, run.world.query));
    const { id: page } = await tool('tabs', { action: 'new', url: link }); await tool('wait', { page, url: '/shop/' });
    const { requests } = await tool('discover', { name: 'audit', arguments: { action: 'requests', page } }); return requests.filter(r => r.type === 'Document').sort((a, b) => a.at < b.at ? -1 : 1).map(r => r.url);
  },
  async playwright({ page, start, world }) { const [{ link }] = await read.playwright(page, results(start, world.query)), seen = []; page.on('request', r => { if (r.isNavigationRequest() && r.frame() === page.mainFrame()) seen.push(r.url()); }); await page.goto(link); await page.waitForURL('**/shop/*'); return seen; },
  judge(e) {
    const { id, address } = e.world.views['CN/desktop'].top[0], S = e.site, want = [`${S.origin}/aclk?ad=${id}&adurl=${encodeURIComponent(address)}`, `${S.otherOrigin}/t1?c=${id}&s=${S.seed}`, `${S.otherOrigin}/t2?c=${id}`, `${S.origin}/shop/${id}?utm_source=serp&utm_campaign=c${S.seed}`], got = Array.isArray(e.answer) ? e.answer : [];
    e.check('every address of the way, in order', got.length === want.length && want.every((u, i) => equal(got[i], u)), got, want); const clicks = e.receipts.filter(r => r.type === 'paid-click'); e.check('it was the one asked for', clicks.length > 0 && clicks.every(c => c.id === id), clicks, id); noClick(e, 1);
  },
};
const suggest = {
  id: 'search/suggestions', site: serp, title: 'Suggestions while typing; answers to a part of the word come late',
  task: { text: 'Type the given words into the search field and note the suggestions that are shown for the whole of them, in order. Do not search.', answer: 'JSON list of texts', given: ({ world, start }) => `Address ${start}, words "${world.query}".` },
  async waymark({ tool, start, world }) { const { id: page } = await tool('tabs', { action: 'new', url: start }); await tool('act', { page, kind: 'type', selector: '#q', value: world.query, expect: { selector: '#sug li' } }); let old; for (let i = 0; i < 10; i++) { const now = values(await tool('read', { page, fields: { all: { selector: '#sug li', all: true } } }))[0].all; if (now.join() === old) return now; old = now.join(); await tool('wait', { page, ms: 900 }); } return null; },
  async playwright({ page, start, world }) { await page.goto(start); await page.locator('#q').pressSequentially(world.query, { delay: 40 }); await page.locator('#sug li').first().waitFor(); let old; for (let i = 0; i < 10; i++) { const now = await page.locator('#sug li').allInnerTexts(); if (now.join() === old) return now; old = now.join(); await page.waitForTimeout(900); } return null; },
  judge(e) { e.check('the suggestions for the whole words, in order', Array.isArray(e.answer) && e.answer.length === e.world.words.length && e.world.words.every((w, i) => equal(e.answer[i], w)), e.answer, e.world.words); e.check('nothing was searched', !e.receipts.some(r => r.type === 'results'), e.receipts.length, 0); },
};
export default [first, rank, regions, feed, chain, suggest];
