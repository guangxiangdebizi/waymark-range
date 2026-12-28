import crowd from '../../sites/crowd.mjs';
import { setTimeout as sleep } from 'node:timers/promises';
import { compareRows, median } from '../../src/judge.mjs';

/** Waymark refuses work when the computer has no room for it and says when to come back. Who gets that answer waits as long, up to three minutes in all. */
const patient = (agent, count) => { const end = Date.now() + 180_000; return async (name, args) => { for (;;) { try { return await agent.tool(name, args); } catch (error) { const { code, retryAfter, retryAfterMs } = error.value ?? {}; if (!['HOST_STARVED', 'ENGINE_BUSY', 'BROWSER_DEGRADED'].includes(code) || Date.now() > end || name === 'batch') throw error; count.waits++; await sleep(retryAfter ?? retryAfterMs ?? 3000); } } }; };
const values = reply => (reply.items ?? []).map(item => item.values);
/** One agent's work: its whole list, then its two entries. Every one has a connection or a page of its own, and nobody waits for the others. */
const work = {
  async waymark({ connect }, site, who) {
    const count = { waits: 0 }, tool = patient(await connect(`agent-${who}`), count), me = site.world.agents[who], from = Date.now(), { id: page } = await tool('tabs', { action: 'new', url: `${site.origin}/list/${who}` });
    const rows = values(await tool('read', { page, each: '.card', fields: { id: '@data-id', name: '.name', price: '.price' }, key: 'id', scrolls: 60 }));
    for (const e of me.toEnter) for (let i = 0; i < 4; i++) {
      // An entry whose step was not confirmed may be there all the same: the page lists what it has.
      await tool('navigate', { page, url: `${site.origin}/form/${who}` }); if (i && (await tool('read', { page, grep: e.key })).text) break;
      const sent = await tool('batch', { page, steps: [{ kind: 'fill', role: 'textbox', name: '编号', value: e.key }, { kind: 'fill', role: 'textbox', name: '内容', value: e.text }, { kind: 'click', role: 'button', name: '保存', expect: { text: `已保存 ${e.key}`, timeoutMs: 15_000 } }] }).catch(error => ({ error })); if (!sent.error) break; count.waits++; await sleep(sent.error.value?.retryAfter ?? 2000);
    }
    return { who, rows, seconds: (Date.now() - from) / 1000, waits: count.waits };
  },
  async playwright({ newContext }, site, who) {
    const page = await (await newContext()).newPage(), me = site.world.agents[who], from = Date.now(); await page.goto(`${site.origin}/list/${who}`);
    for (let still = 0, n = 0; still < 6;) { await page.evaluate(() => scrollTo(0, document.body.scrollHeight)); await page.waitForTimeout(150 + (site.options.slowMs ?? 0)); const m = await page.locator('.card').count(); still = m === n ? still + 1 : 0; n = m; }
    const rows = await page.locator('.card').evaluateAll(l => l.map(e => ({ id: e.dataset.id, name: e.querySelector('.name').textContent, price: e.querySelector('.price').textContent }))); await page.goto(`${site.origin}/form/${who}`);
    for (const e of me.toEnter) { await page.getByLabel('编号').fill(e.key); await page.getByLabel('内容').fill(e.text); await page.getByRole('button', { name: '保存' }).click(); await page.getByText(`已保存 ${e.key}`).waitFor({ timeout: 15_000 }); }
    return { who, rows, seconds: (Date.now() - from) / 1000 };
  },
};
/** What each did, or why not: one that fails must not hide the others. */
const all = (run, tool, site, names) => Promise.all(names.map(who => work[tool](run, site, who).catch(error => ({ who, error: String(error.message).slice(0, 200) }))));
const names = site => Object.keys(site.world.agents);
/** Everything there, in its own name, once. */
function everyone(e, sites, answers) {
  const bad = [], entries = []; for (const [i, site] of sites.entries()) for (const [who, me] of Object.entries(site.world.agents)) {
    const got = answers[i]?.find(a => a.who === who), r = compareRows(got?.rows, me.rows, { same: ['name', 'price'] }), mine = site.receipts.filter(x => x.type === 'entry' && x.by === who); if (r.missing + r.twice + r.extra || r.fields !== 1) bad.push({ who, missing: r.missing, extra: r.extra, error: got?.error });
    if (mine.length !== me.toEnter.length || !me.toEnter.every(t => mine.filter(x => x.key === t.key && x.text === t.text).length === 1)) entries.push({ who, got: mine.length });
  }
  e.check('every list is whole and right', !bad.length, bad, []); e.check('every entry arrived once, in its own name', !entries.length, entries, []);
}
const task = { text: 'Each agent has a name and works alone: collect its whole list (/list/<name>, it loads while one scrolls) and enter its two entries (/form/<name>).', answer: '[{who, rows, seconds}]', given: ({ start, world }) => `Address ${start}. ${Object.entries(world.agents).map(([who, a]) => `${who}: ${a.toEnter.map(t => `${t.key} "${t.text}"`).join(', ')}`).join('; ')}.` };
const many = n => ({
  id: `scale/agents-${n}`, site: crowd, alone: true, options: { agents: n }, timeoutMs: 420_000, title: `${n} ${n === 1 ? 'agent' : 'agents at once'}, each with a list of its own and two entries`, task,
  waymark: run => all(run, 'waymark', run.site, names(run.site)), playwright: run => all(run, 'playwright', run.site, names(run.site)),
  judge(e) { everyone(e, [e.site], [e.answer ?? []]); const s = (e.answer ?? []).map(a => a.seconds); e.metric('median seconds for one agent', median(s)); e.metric('times told to wait', (e.answer ?? []).reduce((n, a) => n + (a.waits ?? 0), 0)); e.metric('slowest agent, seconds', Math.max(...s.filter(Number.isFinite))); },
});
const beside = {
  id: 'scale/slow-beside-fast', site: crowd, alone: true, options: { agents: 4 }, timeoutMs: 420_000, title: 'Four agents on a quick site, first alone, then beside one on a site that takes 4 seconds for every answer', task,
  ...Object.fromEntries(['waymark', 'playwright'].map(tool => [tool, async run => { const quick = names(run.site), before = await all(run, tool, run.site, quick), again = await run.open(crowd, { options: { agents: 4 } }), slow = await run.open(crowd, { options: { agents: 1, slowMs: 4000 } }); const [late, during] = await Promise.all([all(run, tool, slow, names(slow)), all(run, tool, again, quick)]); return { before, during, late }; }])),
  judge(e) { const { before = [], during = [], late = [] } = e.answer ?? {}, s = list => median(list.map(a => a.seconds)); everyone(e, e.sites, [before, during, late]); e.metric('quick ones alone, s', s(before)); e.metric('quick ones beside the slow one, s', s(during)); e.metric('the slow one, s', s(late)); e.check('the slow one slowed nobody', s(during) <= s(before) * 1.5 + 3, { alone: s(before), beside: s(during) }, 'at most half as long again and 3 s'); },
};
export default [many(1), many(5), many(15), beside];
