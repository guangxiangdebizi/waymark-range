// Do the detectors tell a difference that is known to be there? Each case has its control.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { enter, launch, sleep, startArena } from './helpers.mjs';

let arena;
before(async () => { arena = await startArena(); });
after(async () => { await arena?.stop(); });
const newest = seen => { const id = arena.sessions().find(s => !seen.has(s)); return { id, get: (n, realm = 'page') => arena.rows(id, 'fingerprints').find(r => r.name === n && (r.realm ?? 'page') === realm)?.value }; };

/** A DevTools client that sends only what it is told: no Runtime.enable, no Playwright. */
async function rawChrome() {
  const fixedPort = process.env.ARENA_TEST_CDP_PORT;
  const dir = mkdtempSync(join(tmpdir(), 'raw-')), child = spawn(process.env.ARENA_CHROME ?? chromium.executablePath(), ['--headless=new', `--remote-debugging-port=${fixedPort ?? 0}`, `--user-data-dir=${dir}`, '--ignore-certificate-errors', '--no-first-run', '--no-sandbox', '--window-size=1200,900', 'about:blank'], { stdio: 'ignore' });
  const portFile = join(dir, 'DevToolsActivePort');
  let targets;
  for (let i = 0; i < 200; i++) {
    const port = fixedPort || (existsSync(portFile) && readFileSync(portFile, 'utf8').split('\n')[0]);
    if (port) targets = await fetch(`http://127.0.0.1:${port}/json`).then(r => r.json()).catch(() => null);
    if (targets?.some(t => t.type === 'page')) break;
    await sleep(50);
  }
  if (!targets?.some(t => t.type === 'page')) {
    child.kill();
    throw new Error('Chrome did not expose a page on its debugging port');
  }
  const ws = new WebSocket(targets.find(t => t.type === 'page').webSocketDebuggerUrl); await new Promise(r => { ws.onopen = r; });
  let n = 0; const waiting = new Map(); ws.onmessage = m => { const d = JSON.parse(m.data); waiting.get(d.id)?.(d.result); waiting.delete(d.id); };
  const send = (method, params = {}) => new Promise(r => { waiting.set(++n, r); ws.send(JSON.stringify({ id: n, method, params })); });
  const click = async (x, y) => { for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x, y, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: 1 }); };
  return { send, click, close: async () => {
    const gone = new Promise(r => child.once('exit', r)); void send('Browser.close'); await Promise.race([gone, sleep(5000)]); if (child.exitCode === null && child.signalCode === null) { child.kill('SIGKILL'); await gone; } ws.close();
    // Helper processes outlive the main one for a moment and still write here; rmSync's own retries do not cover that.
    for (let i = 0; i < 50; i++) { try { rmSync(dir, { recursive: true, force: true }); return; } catch { await sleep(100); } }
  } };
}
const center = async (c, selector) => { const { root } = await c.send('DOM.getDocument'), { nodeId } = await c.send('DOM.querySelector', { nodeId: root.nodeId, selector }); await c.send('DOM.scrollIntoViewIfNeeded', { nodeId }); const { model } = await c.send('DOM.getBoxModel', { nodeId }), q = model.content; return [(q[0] + q[4]) / 2, (q[1] + q[5]) / 2]; };

test('Runtime.enable shows with Playwright and not with a client that leaves it off', async t => {
  let seen = new Set(arena.sessions());
  const browser = await launch(); try { await enter(await (await browser.newContext({ ignoreHTTPSErrors: true })).newPage(), arena.invite('--type', 'agent', '--tool', 'plain-chrome-cdp').url); } finally { await browser.close(); }
  const withRuntime = newest(seen);
  seen = new Set(arena.sessions());
  const raw = await rawChrome();
  try {
    await raw.send('Page.navigate', { url: arena.invite('--type', 'agent', '--tool', 'plain-chrome-cdp').url }); await sleep(1200);
    await raw.click(...await center(raw, '#agree')); await raw.click(...await center(raw, '#consent-go'));
    for (let i = 0; i < 100; i++) { await sleep(200); const id = arena.sessions().find(s => !seen.has(s)); if (id && JSON.parse(readFileSync(join(arena.dir, 'sessions', id, 'session.json'), 'utf8')).fingerprint_done) break; }
  } finally { await raw.close(); }
  const without = newest(seen), a = withRuntime.get('automation.inspector'), b = without.get('automation.inspector');
  t.diagnostic(`with Runtime.enable ${JSON.stringify(a)}; without ${JSON.stringify(b)}; webdriver ${withRuntime.get('navigator.webdriver')} / ${without.get('navigator.webdriver')}`);
  assert.ok(a.prepare_stack_trace > b.prepare_stack_trace); assert.ok(a.name_getter > b.name_getter); assert.equal(b.prepare_stack_trace, 0);
});

test('replaced functions, injected nodes and left-over globals are found and named', async t => {
  const seen = new Set(arena.sessions()), browser = await launch();
  try {
    const page = await (await browser.newContext({ ignoreHTTPSErrors: true })).newPage();
    await page.addInitScript(() => {
      // Three common ways to change an answer: a value on the object, a new getter, a Proxy around the native function.
      // The first two only in the page itself, as a script that forgets about frames would.
      if (window === top) {
        Object.defineProperty(navigator, 'platform', { get: () => 'Win32', configurable: true });
        Object.defineProperty(Navigator.prototype, 'hardwareConcurrency', { get: () => 7, configurable: true, enumerable: true });
      }
      const own = Object.getOwnPropertyDescriptor(WebGLRenderingContext.prototype, 'getParameter');
      own.value = new Proxy(own.value, { apply: (f, self, args) => { const v = Reflect.apply(f, self, args); return typeof v === 'string' && v.startsWith('ANGLE (') ? 'ANGLE (Made up)' : v; } });
      Object.defineProperty(WebGLRenderingContext.prototype, 'getParameter', own);
      window.__agentHelper = 1;
    });
    await enter(page, arena.invite('--type', 'agent', '--tool', 'other').url); await page.goto(`${arena.origin}/tasks/search`);
    await page.evaluate(() => { const dot = document.createElement('div'); dot.id = 'agent-pointer'; dot.style.cssText = 'position:fixed;z-index:2147483647'; document.body.append(dot); document.getElementById('query').setAttribute('data-agent-ref', 'e12'); }); await sleep(1500);
  } finally { await browser.close(); }
  const { id, get } = newest(seen), lies = get('lies.findings'); t.diagnostic(JSON.stringify(lies));
  assert.ok(lies['Navigator.hardwareConcurrency'].includes('tostring_not_native')); assert.ok(lies['Navigator.hardwareConcurrency'].includes('accepts_wrong_receiver'));
  assert.ok(lies['WebGLRenderingContext.getParameter'].includes('tostring_nameless') && lies['WebGLRenderingContext.getParameter'].includes('accepts_prototype_cycle'), 'a Proxy');
  assert.deepEqual(Object.keys(lies).sort(), ['Navigator.hardwareConcurrency', 'WebGLRenderingContext.getParameter'], 'and nothing else');
  assert.ok(get('lies.own_properties').navigator.includes('platform'));
  assert.equal(get('lies.other_realm_reads')['Navigator.hardwareConcurrency'].here, '7'); assert.notEqual(get('lies.other_realm_reads')['Navigator.hardwareConcurrency'].beneath, '7');
  assert.notEqual(get('navigator.hardwareConcurrency', 'dedicated-worker'), 7, 'the worker still tells the truth');
  assert.deepEqual(get('automation.globals').extra, ['__agentHelper']);
  const injected = arena.rows(id, 'events_ext').filter(e => e.type === 'injected').map(e => e.data);
  assert.ok(injected.some(d => d.node_id === 'agent-pointer' && d.position === 'fixed') && injected.some(d => d.attribute === 'data-agent-ref'));
  assert.match(arena.cli('report', '--session', id), /differs {2}navigator\.hardwareConcurrency/);
});

test('events made by a script are marked as such', async () => {
  const seen = new Set(arena.sessions()), browser = await launch();
  try {
    const page = await (await browser.newContext({ ignoreHTTPSErrors: true })).newPage(); await enter(page, arena.invite('--type', 'agent', '--tool', 'other').url); await page.goto(`${arena.origin}/tasks/shop`);
    await page.evaluate(() => { const el = document.getElementById('g3'); el.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 5, clientY: 5 })); el.click(); }); await sleep(1500);
  } finally { await browser.close(); }
  const ev = arena.rows(newest(seen).id, 'events');
  assert.equal(ev.find(e => e.type === 'click' && !e.trusted).data.caller, 'playwright', 'and the caller is named'); assert.ok(ev.filter(e => e.trusted && e.type === 'mousemove').every(e => e.data.caller === undefined));
  assert.ok(ev.some(e => e.type === 'click' && !e.trusted && e.data.target.startsWith('#g3'))); assert.ok(ev.some(e => e.type === 'mousemove' && !e.trusted && e.data.coalesced === 0));
});

test('an answer changed in one place is contradicted by another: media queries, sound, canvas text', async () => {
  const seen = new Set(arena.sessions()), browser = await launch();
  try {
    const page = await (await browser.newContext({ ignoreHTTPSErrors: true })).newPage();
    await page.addInitScript(() => {
      if (window !== top) return;
      const real = window.matchMedia; window.matchMedia = q => (/prefers-color-scheme: dark/.test(q) ? { matches: true, media: q } : real.call(window, q));
      const read = AudioBuffer.prototype.getChannelData; AudioBuffer.prototype.getChannelData = function (n) { const d = read.call(this, n); for (let i = 0; i < d.length; i += 100) d[i] += 1e-7; return d; };
      Object.defineProperty(Navigator.prototype, 'deviceMemory', { get: () => 32, configurable: true, enumerable: true });
    });
    await enter(page, arena.invite('--type', 'agent', '--tool', 'other').url);
  } finally { await browser.close(); }
  const { get } = newest(seen); assert.deepEqual(get('media.stylesheet_agrees').differ, ['(prefers-color-scheme: dark)']); assert.ok(get('audio.silence_errors') >= 20);
  assert.ok(get('lies.navigator_getters').deviceMemory.includes('tostring')); assert.deepEqual(get('lies.navigator_getters', 'dedicated-worker'), {});
});
