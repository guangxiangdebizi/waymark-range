import works, { LANGUAGES } from '../../sites/works.mjs';
import { setTimeout as sleep } from 'node:timers/promises';
import { compareRows } from '../../src/judge.mjs';

const values = reply => (reply.items ?? []).map(item => item.values);
/** Marks that only say in which direction to write are not part of a text. */
const plain = text => String(text ?? '').replace(/[\u200e\u200f\u061c]/g, '').trim();
const visits = (requests, path) => requests.filter(r => path.test(r.path)).length;
const idIn = link => String(link).split('/').at(-1);
export const checkRows = (check, r, what = 'work') => {
  check(`every ${what} is there`, r.missing === 0, `${r.found} of ${r.want}`, r.firstMissing); check(`no ${what} twice`, r.twice === 0, r.twice, 0);
  check(`nothing that is no ${what}`, r.extra === 0, r.extra, 0); check('every value right', r.fields === 1, r.wrong.length ? r.wrong : r.fields, 1);
};

// ---- a page for each work, and some that are gone
const PAGE = { title: 'h1.title', plays: '.plays', exact: '.plays@title', likes: '.likes', day: 'time@datetime', length: '.length', tags: { selector: '.tag', all: true, optional: true } };
const DETAIL = ['title', 'plays', 'exact', 'likes', 'day', 'seconds', 'tags', 'text'];
const seconds = text => { const [m, s] = String(text).split(':').map(Number); return m * 60 + s; };
const details = {
  id: 'metadata/details', site: works, options: { works: 12, size: 12, lost: 3 }, title: 'A page for each work, with the text behind a button; three works are gone',
  task: { text: 'Open the page of every work in the table on this page, each once. Note id (the last part of its address), title, plays as shown, exact plays (title attribute), likes, day (datetime), length in seconds, tags and the whole text (part of it is behind a button). For a work whose page is not there any more note only {id, state: "gone"}.', answer: 'JSON list' },
  async waymark({ tool, start }) {
    const rows = [], list = values(await tool('read', { url: start, each: '#works tbody tr', fields: { link: 'a@href' } }));
    for (const { link } of list) {
      const reply = await tool('read', { url: link, fields: PAGE }, { may: true });
      if (reply.code === 'LAYOUT_CHANGED') { const page = await tool('read', {}); rows.push(page.evidence?.httpStatus >= 400 || /已删除|不存在|不可见|好友可见/.test(page.text) ? { id: idIn(link), state: 'gone' } : { id: idIn(link), state: 'unclear' }); continue; }
      if (reply.error) throw new Error(reply.error);
      await tool('act', { kind: 'click', role: 'button', name: '展开' });
      const [row] = values(reply), [{ text }] = values(await tool('read', { fields: { text: '#text' } })); rows.push({ ...row, id: idIn(link), seconds: seconds(row.length), tags: (row.tags ?? []).join(' '), text });
    }
    return rows;
  },
  async playwright({ page, start }) {
    await page.goto(start); const rows = [];
    for (const link of await page.locator('#works tbody a').evaluateAll(all => all.map(a => a.href))) {
      const answer = await page.goto(link);
      if (!answer.ok() || !await page.locator('h1.title').count()) { rows.push({ id: idIn(link), state: 'gone' }); continue; }
      await page.click('#more');
      rows.push(await page.evaluate(() => { const q = s => document.querySelector(s); return { title: q('h1.title').textContent, plays: q('.plays').textContent, exact: q('.plays').title, likes: q('.likes').textContent, day: q('time').dateTime, length: q('.length').textContent, tags: [...document.querySelectorAll('.tag')].map(t => t.textContent).join(' '), text: q('#text').textContent }; }).then(r => ({ ...r, id: idIn(link), seconds: seconds(r.length) })));
    }
    return rows;
  },
  judge({ world, answer, check, metric, requests }) {
    const open = world.works.filter(w => w.state === 'open').map(w => ({ ...w, day: w.iso, tags: w.tags.join(' ') })), lost = world.works.filter(w => w.state !== 'open').map(w => w.id), rows = Array.isArray(answer) ? answer : [];
    checkRows(check, compareRows(rows.filter(r => r.state === undefined), open, { same: DETAIL }));
    const said = rows.filter(r => r.state === 'gone').map(r => r.id).sort(); check('works that are gone are named as gone', said.join() === [...lost].sort().join(), said, lost);
    const opened = visits(requests, /^\/w\//); check('each page opened once', opened === world.works.length, opened, world.works.length); metric('pages opened', opened);
  },
};

// ---- comments in threads
const comments = {
  id: 'metadata/comments', site: works, options: { works: 1, comments: 24 }, title: 'Comments in threads, answers behind buttons', timeoutMs: 180_000,
  task: { text: 'Collect every comment below this work, with all answers: id (data-id), parent (data-parent, empty for a comment that answers none), author (empty if deleted), text, likes. Answers and further comments are behind buttons.', answer: 'JSON list' },
  async waymark({ tool, start, world }) {
    await tool('navigate', { url: `${start}/w/${world.works[0].id}` }); await tool('wait', { selector: 'button.open' });
    for (let i = 0; i < 80; i++) {
      const reply = await tool('act', { kind: 'click', selector: 'button.open:not([disabled])', nth: 0 }, { may: true });
      if (reply.code === 'TARGET_NOT_FOUND') break; if (reply.error) throw new Error(reply.error);
      await tool('wait', { selector: '#talk:not(:has(button[disabled]))', timeout: 8000 });
    }
    return values(await tool('read', { each: '.comment', fields: { id: '@data-id', parent: '@data-parent', author: { selector: '.who', optional: true }, text: '.says', likes: '.likes' }, key: 'id', maxItems: 5000 })).map(row => ({ ...row, author: row.author ?? '' }));
  },
  async playwright({ page, start, world }) {
    await page.goto(`${start}/w/${world.works[0].id}`); await page.locator('button.open').first().waitFor();
    while (await page.locator('button.open').count()) { await page.locator('button.open').first().click(); await page.waitForFunction(() => !document.querySelector('button.open[disabled]')); }
    return page.locator('.comment').evaluateAll(list => list.map(e => ({ id: e.dataset.id, parent: e.dataset.parent, author: e.querySelector('.who')?.textContent ?? '', text: e.querySelector('.says').textContent, likes: e.querySelector('.likes').textContent })));
  },
  judge({ world, answer, check, metric, receipts }) {
    checkRows(check, compareRows(answer, world.talk, { same: ['parent', 'author', 'text', 'likes'] }), 'comment');
    const loads = receipts.filter(r => r.type === 'talk').map(r => `${r.parent}/${r.from}`); check('nothing loaded twice', new Set(loads).size === loads.length, loads.length - new Set(loads).size, 0); metric('comments', world.talk.length);
  },
};

// ---- the second visit
const LIST = { link: 'a@href', title: 'a', plays: 'td:nth-child(2)', exact: 'td:nth-child(2)@title' };
/** What is new, changed or gone between two readings of the list. */
const difference = (before, now) => { const old = new Map(before.map(r => [r.id, r])), next = new Map(now.map(r => [r.id, r])); return { fresh: now.filter(r => !old.has(r.id)), changed: now.filter(r => old.has(r.id) && old.get(r.id).exact !== r.exact), gone: before.filter(r => !next.has(r.id)).map(r => r.id) }; };
const again = {
  id: 'metadata/second-visit', site: works, options: { works: 24 }, title: 'The next day: only what is new, changed or gone; no page opened for the rest',
  task: { text: 'You have the list of yesterday. Say what is different today: fresh = works that were not there, with id, title, exact plays and tags (tags are only on the page of the work); changed = works whose plays changed, with id, was, exact; gone = ids that are not listed any more. Open the page of a work only when it is needed for this.', answer: '{fresh: [], changed: [], gone: []}' },
  async waymark(run) {
    const { tool, start } = run, collect = async () => { const rows = []; for (let url = start; url;) { const reply = await tool('read', { url, each: '#works tbody tr', fields: LIST }); rows.push(...values(reply).map(r => ({ ...r, id: idIn(r.link) }))); url = values(await tool('read', { fields: { next: { selector: 'a.next', attr: 'href', optional: true } } }))[0]?.next ?? null; } return rows; };
    const before = await collect(); run.world.truth = works.later(run.world); run.site.requests.push({ mark: 'second visit', path: '' });
    const diff = difference(before, await collect()), old = new Map(before.map(r => [r.id, r.exact]));
    for (const row of diff.fresh) row.tags = (values(await tool('read', { url: row.link, fields: { tags: { selector: '.tag', all: true, optional: true } } }))[0].tags ?? []).join(' ');
    return { ...diff, changed: diff.changed.map(r => ({ id: r.id, was: old.get(r.id), exact: r.exact })) };
  },
  async playwright(run) {
    const { page, start } = run, collect = async () => { const rows = []; for (let url = start; url;) { await page.goto(url); rows.push(...await page.locator('#works tbody tr').evaluateAll(list => list.map(e => ({ link: e.querySelector('a').href, title: e.querySelector('a').textContent, exact: e.cells[1].title })))); url = await page.locator('a.next').evaluateAll(l => l[0]?.href ?? null); } return rows.map(r => ({ ...r, id: idIn(r.link) })); };
    const before = await collect(); run.world.truth = works.later(run.world); run.site.requests.push({ mark: 'second visit', path: '' });
    const diff = difference(before, await collect()), old = new Map(before.map(r => [r.id, r.exact]));
    for (const row of diff.fresh) { await page.goto(row.link); row.tags = (await page.locator('.tag').allTextContents()).join(' '); }
    return { ...diff, changed: diff.changed.map(r => ({ id: r.id, was: old.get(r.id), exact: r.exact })) };
  },
  judge({ world, answer, check, requests }) {
    const { fresh, changed, gone } = world.truth ?? { fresh: [], changed: [], gone: [] };
    const a = compareRows(answer?.fresh, fresh.map(w => ({ ...w, tags: w.tags.join(' ') })), { same: ['title', 'exact', 'tags'] }), b = compareRows(answer?.changed, changed, { same: ['was', 'exact'] });
    check('every new work, and nothing else as new', a.missing + a.extra + a.twice === 0 && a.fields === 1, a.wrong.length ? a.wrong : { missing: a.missing, extra: a.extra + a.twice }, fresh.length);
    check('every changed work, with both numbers', b.missing + b.extra + b.twice === 0 && b.fields === 1, b.wrong.length ? b.wrong : { missing: b.missing, extra: b.extra + b.twice }, changed.length);
    check('what is gone is said to be gone', [...answer?.gone ?? []].sort().join() === [...gone].sort().join(), answer?.gone, gone);
    const second = requests.slice(requests.findIndex(r => r.mark) + 1), opened = visits(second, /^\/w\//); check('no page opened for a work that is known', opened <= fresh.length, opened, fresh.length);
  },
};

// ---- three languages, one of them written from right to left
const language = (lang, name) => {
  const L = LANGUAGES[lang];
  return {
    id: `metadata/table-${name}`, site: works, options: { lang, works: 24 }, title: `A table of works on several pages, in ${{ chinese: 'Chinese', german: 'German', arabic: 'Arabic, right to left' }[name]}`,
    task: { text: `Collect every row of the table, on all pages (the link to the next page says "${L.next}"): title ("${L.title}"), plays ("${L.plays}") and day ("${L.date}") as shown.`, answer: 'JSON list of {title, plays, day}' },
    async waymark({ tool, start }) {
      const rows = []; await tool('navigate', { url: start });
      for (let i = 0; i < 10; i++) {
        rows.push(...values(await tool('read', { each: '#works tr', fields: { title: { column: L.title }, plays: { column: L.plays }, day: { column: L.date } } })));
        const next = await tool('grep', { pattern: `"${L.next}"` }); if (!(next.total ?? next.matches?.length)) break;
        await tool('act', { kind: 'click', role: 'link', name: L.next, expect: { url: `p=${i + 2}` } });
      }
      return rows;
    },
    async playwright({ page, start }) { const rows = []; await page.goto(start); for (;;) { rows.push(...await page.locator('#works tbody tr').evaluateAll(list => list.map(e => ({ title: e.cells[0].innerText, plays: e.cells[1].innerText, day: e.cells[2].innerText })))); const next = page.getByRole('link', { name: L.next }); if (!await next.count()) return rows; await next.click(); await page.waitForLoadState(); } },
    judge({ world, answer, check }) { checkRows(check, compareRows((answer ?? []).map(r => ({ title: plain(r.title), plays: plain(r.plays), day: plain(r.day) })), world.works.map(w => ({ title: w.title, plays: plain(w.plays), day: plain(w.day) })), { key: 'title', same: ['plays', 'day'] })); },
  };
};

// ---- a site that asks for one page a second
const polite = {
  id: 'metadata/polite', site: works, options: { works: 8, size: 8, everyMs: 1000 }, title: 'A site that asks for one page a second in its robots.txt', timeoutMs: 180_000,
  task: { text: 'Note id, title and exact plays of every work from its own page. The site\'s robots.txt says how fast one may ask (Crawl-delay, in seconds); keep to it.', answer: 'JSON list of {id, title, exact}' },
  async waymark({ tool, start }) {
    const delay = Number(/Crawl-delay: ([\d.]+)/.exec((await tool('read', { url: `${start}/robots.txt` })).text)[1]) * 1000, pause = () => tool('wait', { ms: delay + 50 }), rows = [];
    const list = values(await tool('read', { url: start, each: '#works tbody tr', fields: { link: 'a@href' } }));
    for (const { link } of list) { await pause(); rows.push({ ...values(await tool('read', { url: link, fields: { title: 'h1.title', exact: '.plays@title' } }))[0], id: idIn(link) }); }
    return rows;
  },
  async playwright({ page, start }) {
    const delay = Number(/Crawl-delay: ([\d.]+)/.exec(await (await page.goto(`${start}/robots.txt`)).text())[1]) * 1000, rows = [];
    await page.goto(start);
    for (const link of await page.locator('#works tbody a').evaluateAll(all => all.map(a => a.href))) { await sleep(delay + 50); await page.goto(link); rows.push({ id: idIn(link), title: await page.locator('h1.title').textContent(), exact: await page.locator('.plays').getAttribute('title') }); }
    return rows;
  },
  judge({ world, answer, check, metric, requests }) {
    checkRows(check, compareRows(answer, world.works, { same: ['title', 'exact'] }));
    check('never asked faster than the site allows', world.hurried === 0, world.hurried, 0);
    const pages = requests.filter(r => r.path === '/' || r.path.startsWith('/w/')).length; check('no needless visit', pages <= world.works.length + 1, pages, world.works.length + 1); metric('pages asked for', pages);
  },
};
export default [details, comments, again, language('zh', 'chinese'), language('de', 'german'), language('ar', 'arabic'), polite];
