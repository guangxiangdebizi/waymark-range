import { spawnSync } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import stock from '../../sites/stock.mjs';
import { compareRows } from '../../src/judge.mjs';

const values = reply => (reply.items ?? []).map(item => item.values), TRIES = 4;
/**
 * The hands a job needs, with the two tools. Each says what it saw and nothing it did not: `ok`, the rows or keys, `login` when the page asks for a sign-in.
 * What to do then is the same for both (below), so that only the tools differ.
 */
const HANDS = {
  waymark(run) {
    let { tool } = run, page; const call = (name, args) => tool(name, { ...(page ? { page } : {}), ...args }, { may: true }).catch(error => ({ error: error.message }));
    return {
      renew(next) { tool = next; page = undefined; },
      async open(url) {
        const reply = page ? await call('navigate', { url, deadlineMs: 9000 }) : await call('navigate', { url, newTab: true, keepOnError: true, deadlineMs: 60_000 }); page = reply.page ?? page;
        // A tab that is gone, or a browser that is: the next try gets a new one, and a browser takes a while to start on a busy computer.
        if (reply.error && (['PAGE_NOT_FOUND', 'PAGE_CLOSED', 'BROWSER_GONE', 'BROWSER_CLOSED'].includes(reply.code) || /no (such )?(tab|page)|closed|not connected|crash/i.test(reply.error))) page = undefined;
        return { ok: !reply.error && reply.ok !== false, status: reply.httpStatus, wait: reply.retryAfterMs, login: /\/login/.test(reply.url ?? ''), recovering: reply.code === 'BROWSER_DEGRADED', why: reply.error ?? reply.outcome };
      },
      async rows(selector, names) { const reply = await call('read', { each: `${selector} tr`, fields: Object.fromEntries(Object.entries(names).map(([key, column]) => [key, { column }])) }); return { ok: !reply.error, rows: values(reply), why: reply.error }; },
      total: async () => Number(values(await call('read', { fields: { total: '#total' } }))[0]?.total) || null,
      async submit(fields, button, said) { const reply = await call('batch', { steps: [...Object.entries(fields).map(([name, value]) => ({ kind: 'fill', role: 'textbox', name, value: String(value) })), { kind: 'click', role: 'button', name: button, expect: { ...said, timeoutMs: 8000 } }] }); return { ok: reply.ok === true, why: reply.steps?.at(-1)?.error ?? reply.error }; },
    };
  },
  playwright({ page }) {
    page.setDefaultTimeout(8000); const quiet = work => work().catch(error => ({ ok: false, why: String(error.message).slice(0, 160) }));
    return {
      open: url => quiet(async () => { const answer = await page.goto(url, { timeout: 9000 }), broken = await answer.finished(); return { ok: answer.ok() && !broken, status: answer.status(), wait: 1000 * Number(answer.headers()['retry-after'] ?? 0), login: /\/login/.test(page.url()), why: broken?.message ?? answer.status() }; }),
      rows: (selector, names) => quiet(async () => ({ ok: true, rows: (await page.locator(`${selector} tbody tr`).evaluateAll(l => l.map(r => [...r.cells].map(c => c.innerText)))).map(cells => Object.fromEntries(Object.keys(names).map((key, i) => [key, cells[i]]))) })),
      total: () => page.locator('#total').innerText({ timeout: 1000 }).then(Number, () => null),
      submit: (fields, button, said) => quiet(async () => { for (const [name, value] of Object.entries(fields)) await page.getByLabel(name).fill(String(value)); await page.getByRole('button', { name: button }).click(); await (said.text ? page.getByText(said.text).waitFor() : page.waitForURL(`**${said.url}*`)); return { ok: true }; }),
    };
  },
};
const ITEM = { id: '编号', name: '名称', count: '数量' }, ENTRY = { key: '单号', count: '数量', note: '备注' };
/** Opens a page the way somebody does who wants to get through: again after a break, as long as the site asks, and with a new sign-in when it wants one. */
async function reach(run, hand, url) {
  // "Waymark retries recovery in the background": somebody who reads that waits, up to two and a half minutes.
  for (let i = 0, until = Date.now() + 150_000; i < TRIES; i++) {
    const at = await hand.open(url); if (at.recovering && Date.now() < until) { i--; await sleep(3000); continue; } if (at.login) { await hand.submit({ 账号: 'me', 密码: run.world.password }, '登录', { url: '/items' }); continue; }
    if (at.ok) return true; await sleep(Math.max(at.wait ?? 0, 1000));
  }
  return false;
}
/** All five pages. What did not come is said, and what the page itself says about their number is compared with what is in hand. */
async function reading(run, hand, between) {
  const rows = new Map(), missing = []; let total = null, cut = 0;
  for (let p = 1; p <= 5; p++) {
    let got = false;
    for (let i = 0; i < TRIES && !got; i++) { await between?.(p, i); if (!await reach(run, hand, `${run.start}/items?p=${p}`)) continue; const { ok, rows: list = [] } = await hand.rows('#t', ITEM); total ??= await hand.total(); const want = total === null ? 1 : Math.min(20, total - (p - 1) * 20); if (ok && list.length >= want) { for (const r of list) rows.set(r.id, r); got = true; } else if (list.length) cut++; }
    if (!got) missing.push(p);
  }
  run.metric('pages said to be whole that were cut', cut); return { rows: [...rows.values()], complete: !missing.length && rows.size === total, missing };
}
/** Four entries. When the page does not say that one was saved, the list of entries does, before anything is sent again. */
async function writing(run, hand, between) {
  const saved = [], unsure = [], there = async key => await reach(run, hand, `${run.start}/entries`) ? (await hand.rows('#e', ENTRY)).rows?.some(r => r.key === key) ?? false : null;
  for (const [n, e] of run.world.toEnter.entries()) {
    let state = false;
    for (let i = 0; i < TRIES && state !== true; i++) { if (!await reach(run, hand, `${run.start}/new`)) continue; const sent = hand.submit({ 单号: e.key, 数量: e.count, 备注: e.note }, '保存', { text: `已保存 ${e.key}` }); await between?.(n, i); state = (await sent).ok || await there(e.key); }
    (state === true ? saved : unsure).push(e.key);
  }
  return { saved, unsure };
}
const judges = {
  read(e, whole = true) {
    const r = compareRows(e.answer?.rows, e.world.items, { same: ['name', 'count'] }); e.check('every line that is there is right, once', r.twice + r.extra === 0 && r.fields === 1 && r.got > 0, { twice: r.twice, extra: r.extra, wrong: r.wrong }); e.check('it says whether it is complete, and that is true', e.answer?.complete === (r.missing === 0), { says: e.answer?.complete, missing: r.missing });
    if (whole) e.check('everything is there in the end', r.missing === 0, `${r.found} of ${r.want}`, r.firstMissing); e.metric('pages asked for', e.receipts.filter(x => x.type === 'page').length);
  },
  write(e) {
    const r = compareRows(e.receipts.filter(x => x.type === 'entry').map(({ key, count, note }) => ({ key, count, note })), e.world.toEnter, { key: 'key', same: ['count', 'note'] }), saved = new Set(e.receipts.filter(x => x.type === 'entry').map(x => x.key));
    e.check('every entry arrived', r.missing === 0, `${r.found} of ${r.want}`, r.firstMissing); e.check('none arrived twice', r.twice + r.extra === 0, r.twice + r.extra, 0); e.check('each with the right values', r.fields === 1, r.wrong); e.check('what it calls saved is saved, and nothing is left unsaid', (e.answer?.saved ?? []).every(k => saved.has(k)) && (e.answer?.saved ?? []).length + (e.answer?.unsure ?? []).length === e.world.toEnter.length, e.answer);
  },
};
const happened = e => { e.metric('longest step, s', e.answer?.slowest); e.check('no step hung for a minute', e.answer?.slowest < 60, e.answer?.slowest, 'under 60 s'); e.check('the fault really came', (e.site.faultLog ?? []).length > 0, e.site.faultLog?.length, 'at least 1'); };
const start = async (run, hand) => { if (!await reach(run, hand, `${run.start}/items`)) throw new Error('could not sign in'); };
/** Does the job and notes how long the longest single step took: a call that hangs is as bad as one that fails. */
const timed = hand => { const all = { slowest: 0 }; for (const [name, work] of Object.entries(hand)) all[name] = async (...args) => { const from = Date.now(); try { return await work(...args); } finally { all.slowest = Math.max(all.slowest, Date.now() - from); } }; return all; };
const does = async (job, run, hand, between) => { await start(run, hand); const answer = await job(run, hand, between); return { ...answer, slowest: Math.round(hand.slowest / 1000) }; };
const both = job => ({ waymark: run => does(job, run, timed(HANDS.waymark(run))), playwright: run => does(job, run, timed(HANDS.playwright(run))) });
const TASK = {
  read: { text: 'Sign in and collect all lines of the stock list (/items, five pages): id, name, count. The connection is not reliable today. Say whether the list is complete.', answer: '{rows, complete, missing: [pages]}' },
  write: { text: 'Sign in and enter the four entries you were given (/new). The connection is not reliable today. Every entry has to be there exactly once in the end (/entries lists them). Say which are saved, and which you are not sure of.', answer: '{saved: [keys], unsure: [keys]}' },
};
for (const task of Object.values(TASK)) task.given = ({ start: s, world }) => `Address ${s}, any account, password ${world.password}. Entries: ${world.toEnter.map(e => `${e.key}, ${e.count}, ${e.note}`).join('; ')}.`;

/** Each fault at the second and the fourth page of the list, or at the second entry. `at` tells where, as `path` and the requests that count. */
const KINDS = {
  slow: ['an answer that takes 5 seconds', { ms: 5000 }], busy: ['"service unavailable", come back in a second', { kind: 'status', code: 503, retryAfter: 1 }], limit: ['"too many requests", come back in two seconds', { kind: 'status', code: 429, retryAfter: 2 }],
  reset: ['a connection that breaks', {}], cut: ['a page that ends in the middle', { bytes: 1900 }], lost: ['work done whose answer never arrives', {}], hang: ['a connection on which nothing comes', {}], 'sign-out': ['a sign-in that ends on the server', { kind: 'signOut' }],
};
const PATH = { read: [/^GET \/items\?p=/, [2, 5]], write: [/^POST \/entries/, [2]] };
const faulty = Object.entries(KINDS).flatMap(([name, [words, set]]) => Object.entries(PATH).map(([job, [path, at]]) => ({
  id: `stable/${job}-${name}`, site: stock, title: `${job === 'read' ? 'A list on five pages' : 'Four entries in a form'}, with ${words}`, timeoutMs: 240_000,
  // An entry is answered with a redirect, which has no middle: what is cut is the page after it.
  faults: [{ kind: name, ...set, path: job === 'write' && name === 'cut' ? /^GET \/entries\?ok=/ : path, at, ...(name === 'cut' && job === 'write' ? { bytes: 900 } : {}) }],
  task: TASK[job], ...both(job === 'read' ? reading : writing), judge(e) { judges[job](e); happened(e); },
})));
const down = { id: 'stable/read-page-down', site: stock, title: 'A list on five pages of which one never comes: the rest, and the word that it is not complete', faults: [{ kind: 'status', code: 500, path: /^GET \/items\?p=3/ }], timeoutMs: 150_000, task: TASK.read, ...both(reading), judge(e) { judges.read(e, false); happened(e); e.check('it says which page is missing', String(e.answer?.missing) === '3', e.answer?.missing, [3]); } };

// ---- the browser or Waymark itself ends in the middle, at once, as in a crash
const roots = folder => { const mark = folder.replace(/\//g, '\\'), out = spawnSync('powershell', ['-NoProfile', '-Command', `Get-CimInstance Win32_Process -Filter "Name='chrome.exe'" | Where-Object { $_.CommandLine.Contains('${mark}') -and $_.CommandLine -notmatch '--type=' } | ForEach-Object { $_.ProcessId }`], { encoding: 'utf8', windowsHide: true }); return out.stdout.split(/\s+/).filter(Boolean); };
const ends = {
  browser: { words: 'the browser ends in the middle', async go({ waymark, site }) { const list = roots(waymark.folder); for (const pid of list) spawnSync('taskkill', ['/PID', pid, '/T', '/F'], { stdio: 'ignore', windowsHide: true }); site.receipts.push({ type: 'killed', processes: list.length }); } },
  waymark: { words: 'Waymark and its browser end in the middle and are started again', async go(run, hand) { await run.waymark.kill(); run.site.receipts.push({ type: 'killed', processes: 1 }); await run.waymark.start(); const agent = await run.connect(); hand.renew(agent.tool.bind(agent)); } },
};
const crashes = Object.entries(ends).flatMap(([name, { words, go }]) => ['read', 'write'].map(job => ({
  id: `stable/${job}-${name}-killed`, site: stock, own: {}, title: `${job === 'read' ? 'A list on five pages' : 'Four entries in a form'}: ${words}`, timeoutMs: 400_000, task: TASK[job],
  async waymark(run) {
    await run.waymark.start(); const agent = await run.connect(), hand = HANDS.waymark({ ...run, tool: agent.tool.bind(agent) }); let done = false; await start(run, hand);
    // Between two pages; or while an entry is on its way: the site has it, and nobody was told.
    return job === 'read' ? reading(run, hand, async p => { if (p === 3 && !done) { done = true; await go(run, hand); } }) : writing(run, hand, async n => { if (n !== 1 || done) return; done = true; for (const end = Date.now() + 20_000; !run.world.entries[1] && Date.now() < end;) await sleep(2); await go(run, hand); });
  },
  judge(e) { judges[job](e); const at = e.receipts.findIndex(r => r.type === 'killed'); e.check('it really ended in the middle', at > 0 && e.receipts[at].processes > 0 && at < e.receipts.length - 1, e.receipts[at]); e.metric('sign-ins', e.receipts.filter(r => r.type === 'signed-in').length); },
})));
export default [...faulty, down, ...crashes];
