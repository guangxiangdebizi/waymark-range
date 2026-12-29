// The raw event record (public/raw.js) looks on and changes nothing: compared with the same page without it.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, enter, launch, sleep, startArena } from './helpers.mjs';

let arena, browser;
before(async () => { arena = await startArena(); browser = await launch({ ignoreDefaultArgs: ['--disable-back-forward-cache'] }); });
after(async () => { await browser?.close(); await arena?.stop(); });
/** A page of a session; `without` serves an empty raw.js, `storable` drops the site's own no-store, which alone keeps a page out of the cache. */
async function open({ without = false, storable = false } = {}) {
  // Each measurement uses one context. Previous pages would still be sampling frames and sending batches.
  for (const previous of browser.contexts()) await previous.close();
  const known = new Set(arena.sessions()), ctx = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1200, height: 800 } }), page = await ctx.newPage();
  await enter(page, arena.invite('--type', 'agent', '--tool', 'plain-chrome-cdp').url); const id = arena.sessions().find(s => !known.has(s)); await arena.surfaceStored(id);
  await ctx.route(u => u.origin === arena.origin, async r => {
    if (without && /\/s\/record\.js$/.test(r.request().url())) return r.fulfill({ contentType: 'text/javascript', body: `${readFileSync(join(ROOT, 'public/recorder.js'), 'utf8')}\nwindow.ArenaRaw = { complete: true, heard: {} };` });
    if (!storable || r.request().resourceType() !== 'document') return r.continue();
    const answer = await r.fetch(); return r.fulfill({ response: answer, headers: { ...answer.headers(), 'cache-control': 'no-cache' } });
  });
  await page.goto(`${arena.origin}/tasks/read`); await page.waitForFunction(() => ArenaRaw.complete); await page.waitForSelector('html[data-arena-ready]');
  return { ctx, page, id };
}

test('every listener only looks: passive, in the capture phase, none for leaving the page', async () => {
  const { page } = await open(), cdp = await page.context().newCDPSession(page), ours = new Set();
  cdp.on('Debugger.scriptParsed', s => { if (/\/s\//.test(s.url)) ours.add(s.scriptId); }); await cdp.send('Debugger.enable'); // Playwright has listeners of its own here
  const { result } = await cdp.send('Runtime.evaluate', { expression: 'window' }), { listeners } = await cdp.send('DOMDebugger.getEventListeners', { objectId: result.objectId });
  const mine = listeners.filter(l => ours.has(l.scriptId)), names = new Set(mine.map(l => l.type)), heard = await page.evaluate(() => ArenaRaw.heard);
  assert.ok(heard.window.length > 150, String(heard.window.length)); for (const t of heard.window) assert.ok(names.has(t), t);
  assert.ok(!names.has('unload') && !names.has('beforeunload'));
  for (const l of mine.filter(l => heard.window.includes(l.type) && l.useCapture)) assert.ok(l.passive, `${l.type} is not passive`);
  for (const other of ['visualViewport', 'screen.orientation', 'navigator.connection', 'document.fonts', 'navigator.getBattery()']) assert.ok(heard[other]?.length, `nothing hears ${other}`);
  for (const other of ['navigator.hid', 'navigator.serial', 'navigator.usb']) assert.equal(heard[other], undefined);
  assert.ok(!names.has('pointerrawupdate'), 'it would change how movements are merged');
  await page.goto(`${arena.origin}/start`); await page.waitForFunction(() => ArenaRaw.complete); assert.ok((await page.evaluate(() => ArenaRaw.heard.window)).includes('pointerrawupdate'));
});

test('the page behaves as it does without the record: movements, merging, scrolling, clicks', async t => {
  const seen = {};
  for (const without of [true, false, true, false]) {
    const { page } = await open({ without });
    await page.evaluate(() => { const n = window.__n = { pointermove: 0, mousemove: 0, merged: 0, click: 0, prevented: 0, wheel: 0 }; for (const type of ['pointermove', 'mousemove', 'click', 'wheel']) document.addEventListener(type, e => { n[type]++; if (type === 'pointermove') n.merged += e.getCoalescedEvents().length; n.prevented += e.defaultPrevented; }, { passive: true }); });
    const cdp = await page.context().newCDPSession(page);
    // Four movements within one frame, as a fast mouse makes them.
    for (let i = 0; i < 25; i++) { await Promise.all([0, 1, 2, 3].map(k => cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 200 + i * 8 + k * 2, y: 300 + k }))); await sleep(20); }
    await page.mouse.wheel(0, 300); await sleep(700); await page.mouse.click(600, 400); await sleep(100);
    (seen[without] ??= []).push(await page.evaluate(() => ({ ...window.__n, scroll: scrollY })));
  }
  t.diagnostic(JSON.stringify(seen));
  for (const list of Object.values(seen)) for (const s of list) { assert.equal(s.merged, 100 + 1, 'every movement arrives'); assert.equal(s.scroll, 300); assert.equal(s.click, 1); assert.equal(s.prevented, 0); assert.equal(s.pointermove, s.mousemove); }
  // How often they are merged also depends on when each movement reaches the browser: from run to run it differs by up to a seventh
  // on a busy computer. A listener that does harm (pointerrawupdate, measured on Chrome 159) makes a third fewer events.
  const mean = list => list.reduce((n, s) => n + s.pointermove, 0) / list.length, [bare, recorded] = [mean(seen.true), mean(seen.false)];
  assert.ok(Math.abs(bare - recorded) < .25 * Math.max(bare, recorded), `and they are merged as often: ${bare} events without the record, ${recorded} with it`);
});

test('the page is kept for the back button, and the record goes on afterwards', async () => {
  for (const without of [true, false]) {
    let page, id, state;
    // "masked" is a reason of the browser's own (it does so when the computer is short of memory), nothing a page could cause.
    for (let i = 0; i < 4 && (!state || state.reasons?.some(r => r.reason === 'masked')); i++) {
      ({ page, id } = await open({ without, storable: true }));
      await page.evaluate(() => { window.mark = 'the same document'; });
      await page.goto(`${arena.origin}/progress`); await page.evaluate(() => { setTimeout(() => history.back(), 0); }); await sleep(900);
      state = await page.evaluate(() => ({ mark: window.mark, reasons: performance.getEntriesByType('navigation')[0].notRestoredReasons?.reasons ?? null }));
    }
    assert.deepEqual(state, { mark: 'the same document', reasons: null }, without ? 'without raw.js' : 'with raw.js');
    if (without) continue;
    await page.mouse.move(300, 300); await page.mouse.move(320, 310); await sleep(2600);
    const raw = arena.raw(id).filter(r => r.page === '/tasks/read'), shown = raw.filter(r => r.type === 'pageshow' && r.persisted);
    assert.equal(shown.length, 1); assert.ok(raw.some(r => r.type === 'mousemove' && r.t > shown[0].t), 'events after coming back');
  }
});

test('a batch that did not get out is sent by the next page', async () => {
  const { page, id } = await open();
  await page.evaluate(() => { const real = window.fetch; window.fetch = (url, o) => (String(url).endsWith('/c/stream') ? Promise.reject(new TypeError('no line')) : real(url, o)); });
  await page.mouse.move(200, 200); await page.mouse.move(260, 240); await sleep(300); await page.goto(`${arena.origin}/mine`);
  assert.ok(!arena.raw(id).some(r => r.page === '/tasks/read' && r.type === 'pagehide')); await page.goto(`${arena.origin}/start`); await sleep(800);
  const raw = arena.raw(id).filter(r => r.page === '/tasks/read'); assert.equal(raw.filter(r => r.type === 'pagehide').length, 1); const numbers = raw.filter(r => r['#']).map(r => r['#']); assert.equal(new Set(numbers).size, Math.max(...numbers), 'all of it, and once');
  assert.deepEqual(await page.evaluate(() => Object.keys(sessionStorage).filter(k => k.startsWith('arena-unsent') && !k.includes(ArenaRecorder.pageLoad))), []);
});

test('what one event costs', async t => {
  const cost = {};
  for (const without of [true, false]) {
    const { page } = await open({ without });
    cost[without ? 'without' : 'with'] = await page.evaluate(() => { const el = document.querySelector('#app'), go = n => { const t = performance.now(); for (let i = 0; i < n; i++) el.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: i % 700, clientY: i % 500 })); return (performance.now() - t) / n * 1000; }; go(500); return [go(2000), go(2000)].map(Math.round); });
  }
  t.diagnostic(`microseconds for one event: ${JSON.stringify(cost)}`);
  assert.ok(Math.min(...cost.with) < 500, JSON.stringify(cost));
});
