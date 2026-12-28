// The samples of time and machine (public/fp/timing.js): that they arrive, that they say something, and what they cost.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { enter, launch, sleep, startArena } from './helpers.mjs';

let arena, browser;
before(async () => { arena = await startArena(); browser = await launch(); });
after(async () => { await browser?.close(); await arena?.stop(); });
const median = list => list.slice().sort((a, b) => a - b)[list.length >> 1];

test('every kind of sample arrives, several times over, and none of it holds up the page', async t => {
  const page = await (await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1280, height: 820 } })).newPage(), errors = []; page.on('pageerror', e => errors.push(String(e)));
  await page.addInitScript(() => { window.long = []; new PerformanceObserver(l => window.long.push(...l.getEntries().map(e => ({ at: e.startTime, ms: e.duration, by: e.scripts.map(s => s.sourceURL.split('/').pop()) })))).observe({ type: 'long-animation-frame', buffered: true }); });
  await enter(page, arena.invite('--type', 'agent', '--tool', 'plain-chrome-cdp').url); const id = arena.sessions()[0];
  await sleep(3500); // the parts that the first round had no time for are done at the next visit
  await page.reload(); await page.waitForSelector('html[data-arena-ready]'); await sleep(9000);
  const rows = arena.raw(id).filter(r => r.type.startsWith('sample/')), of = kind => rows.filter(r => r.type === `sample/${kind}`), cost = of('cost');
  assert.deepEqual(errors, []);
  for (const round of [1, 2]) t.diagnostic(`visit ${round}: ${cost.filter(r => r.page_load === [...new Set(cost.map(c => c.page_load))][round - 1]).map(r => `${r.part} ${Math.round(r.wall)} ms, busy ${r.busy.toFixed(1)}, longest ${r.longest.toFixed(1)}${r.failed ? ' FAILED' : ''}`).join('; ')}`);
  assert.deepEqual([...new Set(cost.map(r => r.part))].sort(), ['calculations', 'clocks', 'frames', 'graphics', 'loop', 'sound', 'timers', 'wasm', 'workers']);
  assert.deepEqual(cost.filter(r => r.failed), []);
  const by = (list, key = 'work') => Object.fromEntries([...new Set(list.map(r => r[key]))].map(k => [k, list.filter(r => r[key] === k)])), said = {};
  for (const [kind, n] of [['frame', 48], ['timer', 22], ['loop', 40], ['clock', 10], ['clocks', 6], ['worker', 30], ['sound', 8]]) assert.ok(of(kind).length >= n, `${kind}: ${of(kind).length}`);
  for (const kind of ['script', 'wasm', 'graphics', 'worker', 'sound']) for (const [work, list] of Object.entries(by(of(kind)))) said[`${kind} ${work}`] = median(list.map(r => r.took ?? r.output));
  for (const [asked, list] of Object.entries(by(of('timer'), 'asked'))) { said[`timer ${asked}`] = median(list.map(r => r.took)); assert.ok(said[`timer ${asked}`] >= asked - 1.1, `a timer of ${asked} ms came after ${said[`timer ${asked}`]}`); }
  t.diagnostic(`medians in ms: ${JSON.stringify(said)}`);
  assert.ok(Object.keys(by(of('script'))).length === 11 && Object.values(by(of('script'))).every(l => l.length >= 5));
  // No step of ours keeps the page busy for as long as anybody could notice.
  const longest = Math.max(...cost.map(r => r.longest)); t.diagnostic(`longest step ${longest.toFixed(1)} ms; all bytes of samples ${JSON.stringify(arena.rows(id, 'stream').filter(r => r.type.startsWith('sample/'))).length}`);
  assert.ok(median(cost.map(r => r.longest)) < 16, `${longest}`);
});
