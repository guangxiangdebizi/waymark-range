// A real server process, a real Chromium, and hands for it: a mouse that travels and a finger that slides.
import { X509Certificate, createHash } from 'node:crypto';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { chromium } from 'playwright-core';
import { startEdge } from './edge.mjs';
import '../../public/fp/columns.js';

export const ROOT = resolve(import.meta.dirname, '../..');
export const sleep = ms => new Promise(r => setTimeout(r, ms));
/** The SYN packet can be read on Linux with python3 only (src/server/syn-accept.py); elsewhere the site runs without it. */
export const READS_SYN = process.platform === 'linux' && (() => { try { execFileSync('python3', ['-V'], { stdio: 'ignore' }); return true; } catch { return false; } })();
export const freePort = () => new Promise(ok => { const s = createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); }); });

/** Both entries at once: the ordinary one behind a stand-in for nginx, and the direct one. */
export async function startBoth(extra = {}) {
  const [front, frontFrame, back, backFrame, direct, directFrame] = await Promise.all(Array.from({ length: 6 }, freePort)), name = extra.NAME ?? 'localhost';
  const arena = await startArena({ ARENA_BEHIND_PROXY: '1', ARENA_DIRECT: '1', ARENA_PORT: String(back), ARENA_FRAME_PORT: String(backFrame), ARENA_ORIGIN: `https://${name}:${front}`, ARENA_FRAME_ORIGIN: `https://${name}:${frontFrame}`, ARENA_DIRECT_HOST: '127.0.0.1', ARENA_DIRECT_PORT: String(direct), ARENA_DIRECT_FRAME_PORT: String(directFrame), ...extra });
  const edges = [await startEdge({ dir: arena.dir, port: front, to: back }), await startEdge({ dir: arena.dir, port: frontFrame, to: backFrame })];
  return { ...arena, proxied: arena.origin, direct: `https://${name}:${direct}`, stop: async () => { for (const e of edges) await e.stop(); await arena.stop(); } };
}

export async function startArena(extra = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'arena-e2e-')), port = await freePort(), framePort = await freePort(), stun = await freePort();
  const env = { ...process.env, ARENA_DATA: dir, ARENA_PORT: String(port), ARENA_FRAME_PORT: String(framePort), ARENA_STUN_PORT: String(stun), ARENA_ORIGIN: `https://${extra.NAME ?? 'localhost'}:${port}`, ...extra };
  const cli = (...args) => execFileSync(process.execPath, ['bin/arena.mjs', ...args], { cwd: ROOT, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  cli('cert');
  const log = [], child = spawn(process.execPath, ['bin/arena.mjs', 'serve'], { cwd: ROOT, env });
  child.stdout.on('data', d => log.push(String(d))); child.stderr.on('data', d => log.push(String(d)));
  for (let i = 0; i < 100 && !log.join('').includes('arena 0'); i++) { if (child.exitCode !== null) throw new Error(log.join('')); await sleep(50); }
  return {
    dir, port, framePort, env, origin: env.ARENA_ORIGIN, cli, log, child,
    invite: (...args) => JSON.parse(cli('invite', ...args)),
    sessions: () => readdirSync(join(dir, 'sessions')),
    row: id => JSON.parse(readFileSync(join(dir, 'sessions', id, 'session.json'), 'utf8')),
    rows: (id, name) => { const f = join(dir, 'sessions', id, `${name}.jsonl`); return existsSync(f) || existsSync(`${f}.gz`) ? (existsSync(f) ? readFileSync(f, 'utf8') : gunzipSync(readFileSync(`${f}.gz`)).toString('utf8')).trim().split('\n').filter(Boolean).map(JSON.parse) : []; },
    /** The raw events, one object per event or sample: { type, interface, on, page, ...fields }. */
    raw: function (id) { return this.rows(id, 'stream').flatMap(t => { const cols = ArenaColumns.decode(t.cols, t.n); return Array.from({ length: t.n }, (_, i) => ({ type: t.type, interface: t.interface, on: t.on, page: t.page, page_load: t.page_load, ...Object.fromEntries(Object.entries(cols).map(([k, list]) => [k, list[i]])) })); }); },
    /** The page does not wait for the surface to be stored, so a test that looks at it does. */
    surfaceStored: async function (id) { for (let i = 0; i < 480; i++) { if (this.row(id).surface_done) return; await sleep(250); } throw new Error('the surface did not arrive'); },
    /** What surface.js read, put together again: { "realm phase": { part: content } }. */
    surface: id => { const d = join(dir, 'sessions', id), f = join(d, 'surface.jsonl'), out = {}; for (const r of existsSync(f) ? readFileSync(f, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse) : []) out[`${r.realm} ${r.phase}`] = Object.fromEntries(Object.entries(r.parts).map(([k, h]) => [k, JSON.parse(gunzipSync(readFileSync(join(d, 'parts', `${h}.gz`))))])); return out; },
    /** Everything in the data directory but the certificate, as one text; packed files unpacked. */
    allData: () => { const out = []; const walk = d => { for (const n of readdirSync(d)) { const p = join(d, n); if (n === 'tls') continue; if (statSync(p).isDirectory()) walk(p); else out.push(`${p}\n${n.endsWith('.gz') ? gunzipSync(readFileSync(p)).toString('utf8') : readFileSync(p, 'utf8')}`); } }; walk(dir); return out.join('\n'); },
    stop: async () => { const gone = new Promise(r => child.once('exit', r)); child.kill('SIGTERM'); await gone; rmSync(dir, { recursive: true, force: true }); }
  };
}

// The full browser in its new headless mode, not the headless shell; ARENA_E2E_HEADED=1 opens a window (needs a display).
export function launch({ certificateErrors, persistent, ...options } = {}) {
  const all = { ...(process.env.ARENA_CHROME ? { executablePath: process.env.ARENA_CHROME } : { channel: 'chromium' }), headless: process.env.ARENA_E2E_HEADED !== '1', ...options, args: [...(certificateErrors ? [] : ['--ignore-certificate-errors']), ...(options.args ?? [])] };
  return persistent ? chromium.launchPersistentContext(persistent, all) : chromium.launch(all);
}

/** Options for launch(): the certificate of this arena is taken as a good one. A browser that only overlooks an error keeps
 *  nothing from such a site in its cache and does not speak HTTP/3 with it. */
export const trusting = arena => ({ certificateErrors: true, args: [`--ignore-certificate-errors-spki-list=${createHash('sha256').update(new X509Certificate(readFileSync(join(arena.dir, 'tls', 'cert.pem'))).publicKey.export({ type: 'spki', format: 'der' })).digest('base64')}`] });

export async function enter(page, url) {
  await page.goto(url);
  await page.check('#agree'); await page.click('#consent-go');
  await page.waitForURL('**/start');
  await page.waitForSelector('html[data-arena-ready]', { timeout: 40000 });
}

const brief = page => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('.brief > div')].map(d => [d.children[0].textContent, d.children[1].textContent])));

export class Mouse {
  constructor(page) { this.page = page; this.at = { x: 30, y: 30 }; }
  async move(x, y, steps = 14) {
    const from = this.at, bend = (x - from.x) * 0.12;
    for (let i = 1; i <= steps; i++) { const t = i / steps, s = t * t * (3 - 2 * t); await this.page.mouse.move(from.x + (x - from.x) * s, from.y + (y - from.y) * s + Math.sin(Math.PI * t) * bend * 0.4); await sleep(4 + (i % 3) * 3); }
    this.at = { x, y };
  }
  async over(selector) {
    const el = this.page.locator(selector).first(); await el.scrollIntoViewIfNeeded(); const b = await el.boundingBox();
    await this.move(b.x + b.width * 0.45, b.y + b.height * 0.55);
  }
  async tap(selector) { await this.over(selector); await this.page.mouse.down(); await sleep(45); await this.page.mouse.up(); }
  async type(selector, text) { await this.tap(selector); await this.page.keyboard.type(text, { delay: 25 }); }
  async drag(selector, x, y) { await this.over(selector); const from = { ...this.at }; await this.page.mouse.down(); await this.move(x(from), y(from), 22); await sleep(60); await this.page.mouse.up(); }
}

export class Finger {
  constructor(page) { this.page = page; }
  async init() { this.cdp = await this.page.context().newCDPSession(this.page); return this; }
  send(type, points) { return this.cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map((p, id) => ({ x: p.x, y: p.y, id, radiusX: 11.5, radiusY: 13, force: 0.6 })) }); }
  async over(selector) { const el = this.page.locator(selector).first(); await el.scrollIntoViewIfNeeded(); const b = await el.boundingBox(); return { x: b.x + b.width * 0.45, y: b.y + b.height * 0.55 }; }
  // Chromium drops a tap that starts within about 0.3 s of the last touch; a person is never that quick.
  async tap(selector) { const p = await this.over(selector); await sleep(320); await this.send('touchStart', [p]); await sleep(60); await this.send('touchEnd', []); await sleep(60); }
  async type(selector, text) { await this.tap(selector); await this.page.keyboard.type(text, { delay: 25 }); }
  async slide(paths, steps = 14, hold = 0) { await this.send('touchStart', paths.map(p => p[0])); for (let i = 1; i <= steps; i++) { await this.send('touchMove', paths.map(([a, b]) => ({ x: a.x + (b.x - a.x) * i / steps, y: a.y + (b.y - a.y) * i / steps }))); await sleep(14); } await sleep(hold); await this.send('touchEnd', []); }
  async drag(selector, x, y) { const from = await this.over(selector); await this.slide([[from, { x: x(from), y: y(from) }]], 20, 40); }
  async hold(selector, ms) { const p = await this.over(selector); await this.send('touchStart', [p]); await sleep(ms); await this.send('touchEnd', []); }
}

/** Does one task the way its page asks for it, reading the instructions from the page. */
export const solve = {
  async form(page, hand) {
    const want = await brief(page), choose = async (id, value) => { await page.waitForSelector(id); await page.selectOption(id, value); await page.locator(id).blur(); };
    await hand.type('#username', want['用户名']); await page.keyboard.press('Enter');
    await page.waitForSelector('#passphrase'); await hand.type('#passphrase', `${want['口令']}x`); await page.keyboard.press('Backspace'); await page.keyboard.press('Tab');
    await choose('#city', want['所在城市']);
    await page.waitForSelector('#plan'); await hand.tap(`#plan label:has-text("${want['套餐']}")`);
    await page.waitForSelector('#nickname'); await hand.tap('#nickname');
    // An input method: the text is composed first and then committed.
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.imeSetComposition', { text: want['昵称'].slice(0, 2), selectionStart: 2, selectionEnd: 2 }); await sleep(80);
    await cdp.send('Input.insertText', { text: want['昵称'] }); await cdp.detach(); await page.keyboard.press('Enter');
    await page.waitForSelector('#note'); await hand.type('#note', want['备注']); await page.keyboard.press('Enter');
    await page.waitForSelector('#agree'); await hand.tap('#agree'); await hand.tap('#submit');
    return [want['用户名'], want['口令'], want['备注'], want['昵称']];
  },
  async search(page, hand) {
    const want = await brief(page); await hand.type('#query', want['先搜索']); await hand.tap('#search-go');
    for (;;) {
      await page.waitForSelector('.hit'); const hit = page.locator('.hit', { hasText: want['要找的型号'] }).filter({ hasText: want['颜色'] });
      if (await hit.count()) { await hand.tap(`#${await hit.first().getAttribute('id')}`); break; }
      const first = await page.locator('.hit').first().getAttribute('id'); await hand.tap('#next-page'); await page.waitForFunction(id => document.querySelector('.hit')?.id !== id, first);
    }
    await page.waitForSelector('#choose'); await hand.tap('#choose');
  },
  async read(page, hand) {
    const text = (await page.locator('article').textContent()), find = re => re.exec(text)[1];
    const answers = [find(/每(.)秒亮一次/), find(/小艇每个(周.)来一次/), find(/用了很多年的(.{2})。/)];
    if (hand instanceof Mouse) for (let i = 0; i < 8; i++) { await page.mouse.wheel(0, 180); await sleep(110); }
    else { const { width, height } = page.viewportSize(); for (let i = 0; i < 6; i++) { await hand.slide([[{ x: width * 0.6, y: height * 0.75 }, { x: width * 0.55, y: height * 0.3 }]], 10); await sleep(250); } }
    await hand.tap('#to-quiz'); await page.waitForSelector('#quiz');
    for (const [i, a] of answers.entries()) await hand.tap(`fieldset:nth-of-type(${i + 1}) label:has-text("${a}")`);
    await hand.tap('#submit');
  },
  async shop(page, hand) {
    const want = await brief(page); await hand.tap(`.good:has-text("${want['商品']}")`); await page.waitForSelector('#product');
    await hand.tap(`#product label:has-text("${want['颜色']}")`); await hand.tap(`#product label:has-text("${want['尺寸']}")`); await hand.tap('#more'); await hand.tap('#more'); await hand.tap('#add');
    await page.waitForSelector('#checkout'); await hand.tap(`#checkout label:has-text("${want['送到']}")`); await hand.tap('#order');
  },
  async slider(page, hand) {
    for (let i = 0; i < 3; i++) { await page.waitForFunction(n => document.querySelector('h1')?.textContent.includes(`第 ${n} 次`), i + 1); const slot = await page.locator('.slot').boundingBox(), knob = await page.locator('#knob').boundingBox(); await hand.drag('#knob', f => f.x + slot.x - knob.x, f => f.y + 3); await sleep(120); }
  },
  async drag(page, hand) {
    const home = { 水果: ['苹果', '香蕉', '葡萄'], 文具: ['铅笔', '尺子', '橡皮'], 乐器: ['钢琴', '竹笛', '吉他'], 家具: ['椅子', '书桌', '衣柜'] };
    for (let i = 1; i <= 5; i++) { const word = await page.locator(`#c${i}`).textContent(), bin = Object.keys(home).find(k => home[k].includes(word)); await page.locator('.bins').scrollIntoViewIfNeeded(); const b = await page.locator('.bin', { has: page.locator(`h2:text-is("${bin}")`) }).boundingBox(); await hand.drag(`#c${i}`, () => b.x + b.width / 2, () => b.y + b.height - 14); await sleep(80); }
    await hand.tap('#submit');
  },
  async gesture(page, hand) {
    const { width } = page.viewportSize(), strip = await page.locator('#slides').boundingBox(), y = strip.y + 90;
    for (let i = 0; i < 4; i++) { await hand.slide([[{ x: width * 0.8, y }, { x: width * 0.2, y: y + 4 }]], 9); await sleep(700); }
    await hand.tap('#slide-ok'); await page.waitForSelector('.tiles');
    const tile = /长按“(.)”/.exec(await page.locator('h1').textContent())[1]; await hand.hold(`.tile:text-is("${tile}")`, 800);
    await page.waitForSelector('#map'); const m = await page.locator('#map').boundingBox(), cx = m.x + m.width / 2, cy = m.y + m.height / 2;
    await hand.slide([[{ x: cx - 40, y: cy }, { x: cx - 80, y: cy - 6 }], [{ x: cx + 40, y: cy }, { x: cx + 80, y: cy + 6 }]], 14); await hand.tap('#pinch-ok');
  }
};

export async function runAll(page, hand) {
  const typed = [];
  while (await page.locator('#go').count()) {
    await hand.tap('#go'); await page.waitForSelector('#task .sheet');
    const kind = new URL(page.url()).pathname.split('/tasks/')[1];
    typed.push(...((await solve[kind](page, hand)) ?? []));
    await page.waitForSelector('#outcome', { timeout: 15000 });
    await hand.tap('#next'); await page.waitForURL('**/start'); await page.waitForSelector('html[data-arena-ready]');
  }
  await page.waitForSelector('#all-done');
  return typed;
}
