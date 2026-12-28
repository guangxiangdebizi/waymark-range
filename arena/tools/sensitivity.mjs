#!/usr/bin/env node
// Does the record show a change that is known to be there? One thing is changed at a time in an ordinary Chrome (a start
// option, one DevTools command, one function replaced by a script), the site is visited, and the record is compared with
// that of an unchanged Chrome. What differs between visits of the unchanged one does not count.
//
//   node tools/sensitivity.mjs --out <folder> [--only text] [--plain 6] [--runs 2] [--list] [--fresh]
//
// Writes <folder>/sensitivity.json and prints a table; called again it goes on where it ended, --fresh begins anew. The browser is the installed Chrome (or ARENA_CHROME), moved by a bare
// DevTools connection that turns nothing on, against a server of its own on this machine. Each start option gets a new Chrome
// in a new empty profile; the other cases share one Chrome and get a new context each, with an unchanged Chrome in the same
// situation to compare with.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { sleep, startArena } from '../test/e2e/helpers.mjs';
import { CASES } from './sensitivity-cases.mjs';

const { values: o } = parseArgs({ options: { out: { type: 'string' }, only: { type: 'string' }, plain: { type: 'string', default: '6' }, runs: { type: 'string', default: '2' }, list: { type: 'boolean' }, fresh: { type: 'boolean' } } });
const cases = CASES.filter(c => !o.only || new RegExp(o.only, 'i').test(`${c.kind} ${c.name}`));
if (o.list) { for (const c of cases) console.log(`${c.kind}\t${c.name}`); process.exit(0); }
const out = resolve(o.out ?? join(tmpdir(), 'arena-sensitivity')); mkdirSync(out, { recursive: true });
const CHROME = process.env.ARENA_CHROME ?? { win32: 'C:/Program Files/Google/Chrome/Application/chrome.exe', darwin: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' }[process.platform] ?? 'google-chrome';

/** Profiles of earlier visits; the browser's helpers hold on to their files for a moment after its end. */
const left = new Set(), tidy = () => { for (const d of left) { try { rmSync(d, { recursive: true, force: true }); left.delete(d); } catch { /* the next time */ } } };

/** A Chrome of its own in a new empty profile. */
async function open(change = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'arena-sens-')), args = ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${dir}`, '--no-first-run', '--no-default-browser-check', '--ignore-certificate-errors', '--window-size=1280,900', ...(change.args ?? []), 'about:blank'];
  const child = spawn(CHROME, args, { stdio: 'ignore', env: { ...process.env, ...change.env } }), file = join(dir, 'DevToolsActivePort'), close = () => { child.kill('SIGKILL'); left.add(dir); tidy(); };
  try {
    for (let i = 0; i < 1200 && !(existsSync(file) && /^\d+\n/.test(readFileSync(file, 'utf8'))); i++) await sleep(50);
    return { port: Number(readFileSync(file, 'utf8').split('\n')[0]), child, close };
  } catch (e) { close(); throw e; }
}

const socket = async url => { const ws = new WebSocket(url); await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = () => no(new Error('no DevTools connection')); }); return ws; };
/** One command on a connection of its own to the browser, not to a page. */
async function ask(ws, id, method, params = {}) { return new Promise((ok, no) => { const on = m => { const d = JSON.parse(m.data); if (d.id !== id) return; ws.removeEventListener('message', on); if (d.error) no(new Error(`${method}: ${d.error.message}`)); else ok(d.result); }; ws.addEventListener('message', on); ws.send(JSON.stringify({ id, method, params })); setTimeout(() => no(new Error(`${method}: no answer`)), 20000).unref(); }); }

/** One visit; the change is made before the first page. A start option needs a Chrome of its own; anything else is done in
 *  `shared`, one Chrome for all, in a new context that lives in memory and is thrown away. */
async function visit(arena, change = {}, shared = null) {
  const began = Date.now(), step = what => { if (process.env.ARENA_SENS_TIMES) console.error(`  ${((Date.now() - began) / 1000).toFixed(1)} s ${what}`); };
  let own, ws, top, context;
  try {
    if (shared) {
      top = await socket((await (await fetch(`http://127.0.0.1:${shared.port}/json/version`)).json()).webSocketDebuggerUrl);
      context = (await ask(top, 1, 'Target.createBrowserContext')).browserContextId;
      const { targetId } = await ask(top, 2, 'Target.createTarget', { url: 'about:blank', browserContextId: context, width: 1280, height: 900 }); ws = await socket(`ws://127.0.0.1:${shared.port}/devtools/page/${targetId}`);
    } else { own = await open(change); await sleep(200); ws = await socket((await (await fetch(`http://127.0.0.1:${own.port}/json`)).json()).find(t => t.type === 'page').webSocketDebuggerUrl); }
    let n = 0; const waiting = new Map(), heard = {}; ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id) { waiting.get(d.id)?.(d); waiting.delete(d.id); } else heard[d.method]?.(d.params); };
    const send = (method, params = {}) => new Promise((ok, no) => { waiting.set(++n, d => (d.error ? no(new Error(`${method}: ${d.error.message}`)) : ok(d.result))); ws.send(JSON.stringify({ id: n, method, params })); setTimeout(() => no(new Error(`${method}: no answer`)), 20000).unref(); });
    step('browser is up');
    if (change.script) { await send('Page.enable'); await send('Page.addScriptToEvaluateOnNewDocument', { source: `(${change.script})()` }); }
    if (change.cdp) await change.cdp(send, heard, context);
    const middle = async selector => { for (let i = 0; i < 100; i++) { const { root } = await send('DOM.getDocument'), { nodeId } = await send('DOM.querySelector', { nodeId: root.nodeId, selector }); if (nodeId) { await send('DOM.scrollIntoViewIfNeeded', { nodeId }).catch(() => {}); const box = await send('DOM.getBoxModel', { nodeId }).catch(() => null); if (box) { const q = box.model.content; return [(q[0] + q[4]) / 2, (q[1] + q[5]) / 2]; } } await sleep(100); } throw new Error(`no ${selector}`); };
    let at = [300, 300]; const move = async (x, y) => { for (let i = 1; i <= 12; i++) { await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: at[0] + (x - at[0]) * i / 12, y: at[1] + (y - at[1]) * i / 12 }); await sleep(8); } at = [x, y]; };
    const click = async selector => { const [x, y] = await middle(selector); await move(x, y); for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 }); };
    const known = new Set(arena.sessions());
    await send('Page.navigate', { url: arena.invite('--type', 'agent', '--tool', 'plain-chrome-cdp', '--tasks', 'search').url }); await sleep(400);
    await click('#agree'); await click('#consent-go');
    let id; const row = () => { try { return arena.row(id); } catch { return {}; } }; // its folder is there a moment before its file
    for (let i = 0; i < 600; i++) { id = arena.sessions().find(s => !known.has(s)); if (id && row().surface_done && row().fingerprint_done) break; await sleep(100); }
    // The first round of timings ends before the page is ready to go on.
    for (let i = 0; i < 60 && !arena.raw(id).some(r => r.type === 'sample/cost' && r.part === 'sound'); i++) await sleep(150);
    step('record is there');
    if (!id || !row().surface_done) throw new Error('the record did not arrive');
    await send('Page.navigate', { url: `${arena.origin}/tasks/search` }); await click('#query');
    for (const k of 'QK') { for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key: k, code: `Key${k}`, windowsVirtualKeyCode: k.charCodeAt(0), ...(type === 'keyDown' ? { text: k } : {}) }); await sleep(30); }
    await move(500, 500); await send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 500, y: 500, deltaX: 0, deltaY: 120 });
    // The page sends every two seconds; what it saw has to be here, or a busy computer looks like a browser without events.
    for (let i = 0; i < 80 && !arena.raw(id).some(r => r.type === 'wheel' && r.page === '/tasks/search'); i++) await sleep(150);
    if (!arena.raw(id).some(r => r.type === 'keyup')) throw new Error('the events did not arrive');
    await sleep(300);
    step('done'); const all = flatten(arena, id); step('read');
    return all;
  } finally { ws?.close(); if (context) await ask(top, 3, 'Target.disposeBrowserContext', { browserContextId: context }).catch(() => {}); top?.close(); own?.close(); }
}

/** The whole record as name -> JSON text. */
function flatten(arena, id) {
  // The server has another port at every call of this tool.
  const all = {}, set = (k, v) => { const t = JSON.stringify(v)?.replace(/(localhost|127\.0\.0\.1):\d+/g, '$1') ?? 'undefined'; (all[k] ??= new Set()).add(t); };
  for (const r of arena.rows(id, 'fingerprints')) if (r.name === 'js.stack_depth') all['timing: depth of the stack'] = new Set([r.value.depth]); else if (!/_raw$|\.raw$/.test(r.name)) set(`${r.name} | ${r.realm ?? r.context}${r.request ? ` | ${r.request}` : ''}`, r.name === 'webrtc.candidates' ? { ...r.value, candidates: r.value.candidates?.map(c => JSON.stringify(c)).sort() } : r.value);
  for (const [realm, parts] of Object.entries(arena.surface(id))) for (const [part, content] of Object.entries(parts)) for (const [path, v] of Object.entries(content)) set(`${part.split('/')[0]}: ${path} | ${realm}`, part === 'drift' ? 'drifts' : v);
  const seen = {}; for (const r of arena.raw(id)) { if (r.type === 'change/member' && !r.as_at_first) set(`changed later: ${r.member} ${r.part}`, `${r.was} to ${r.is}${r.says === r.original_says ? '' : ', another value'}`); if (/^(sample|change)\//.test(r.type)) continue; const t = (seen[r.type] ??= { n: 0, cols: {} }); t.n++; for (const [k, v] of Object.entries(r)) if (!['type', 'page', 'page_load', '#', 't', 'of', 'on'].includes(k)) (t.cols[k] ??= new Set()).add(JSON.stringify(v)); }
  for (const [type, { cols }] of Object.entries(seen)) { set(`event: ${type}`, 'came'); for (const [k, vs] of Object.entries(cols)) set(`event: ${type}.${k}`, vs.size === 1 ? JSON.parse([...vs][0]) : 'varies'); }
  // Times: the middle one of each kind of sample that keeps the page or the card busy, or that waits for the event loop.
  // And how many events the same movement and the same turn of the wheel make.
  for (const type of ['pointermove', 'pointermove/coalesced', 'scroll']) all[`timing: number of ${type} on the page of the task`] = new Set([arena.raw(id).filter(r => r.type === type && r.page === '/tasks/search').length]);
  const took = {}; for (const r of arena.raw(id)) if (/^sample\/(script|wasm|graphics|loop|worker)$/.test(r.type) && r.took > 0) (took[`timing: ${r.type.slice(7)} ${r.work ?? ''}`] ??= []).push(r.took);
  for (const [k, list] of Object.entries(took)) if (list.length > 3) all[k] = new Set([list.sort((a, b) => a - b)[list.length >> 1]]);
  for (const r of arena.rows(id, 'requests')) set(`request: ${r.request} | ${r.realm ?? r.context} | ${r.path}`, r.order);
  return { ...Object.fromEntries(Object.entries(all).map(([k, s]) => [k, [...s].sort().join(' / ')])), realms: Object.keys(arena.surface(id)).sort().join(', ') };
}

/** A small forwarding proxy, for the case that asks for one; it counts, so that a change nobody sees is known to have happened. */
let through = 0;
const proxy = await new Promise(ok => { const s = createServer(c => { c.once('data', d => { const [, host, port] = /^CONNECT ([^:]+):(\d+)/.exec(String(d)) ?? []; if (!host) { c.destroy(); return; } through++; const up = connect(Number(port), '127.0.0.1', () => { c.write('HTTP/1.1 200 OK\r\n\r\n'); c.pipe(up); up.pipe(c); }); up.on('error', () => c.destroy()); c.on('error', () => up.destroy()); }); c.on('error', () => {}); }).listen(0, '127.0.0.1', () => ok(s)); });
process.env.ARENA_SENS_PROXY = `127.0.0.1:${proxy.address().port}`;

const arena = await startArena(), tried = async (change, shared) => {
  // A frame or worker that did not answer in time is missing as a whole: thousands of differences that say how busy the computer
  // was. Such a visit is made again; what is missing three times is missing because of the change.
  let last = null;
  for (let i = 0; i < 3; i++) {
    try { if (shared) await shared.ready(); last = await visit(arena, change, shared); if (last.realms.split(', ').length === REALMS) return last; } catch (e) { last ??= { failed: String(e.message) }; await sleep(3000); }
  }
  return last;
}, REALMS = 8;
/** The one Chrome for all that needs no start option; started again should it be gone. */
const common = { port: 0, now: null, async ready() { if (this.now && this.now.child.exitCode === null && this.now.child.signalCode === null) return; this.now = await open(); this.port = this.now.port; }, close() { this.now?.close(); this.now = null; } };
// Kept on disk are all answers of the unchanged Chrome and, for each case, all that was different; the table is worked out from
// these at the end, so that a visit of the unchanged one that comes later still counts for the cases before it.
const at = name => join(out, name.replace(/[^\w=.-]+/g, '_').slice(0, 110)), load = f => (existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : null);
if (o.fresh) for (const f of readdirSync(out)) if (/^(plain|case)-.*\.json$/.test(f)) rmSync(join(out, f));
const SERIES = [['one browser', common, c => c.kind !== 'option'], ['a browser each', null, c => c.kind === 'option']], EVERY = 12;
/** Changes with the hour, the line or the order in which answers come, whoever asks; it came up in cases that cannot cause it. */
const DRIFT = /rtt|downlink|request_priority|storage\.estimate|queryUsageAndQuota|isSessionSupported|persistentDeviceId|\.lag$|interactionId|longanimationframe\.|lastModified|performance\/(event|paint)\./;
/** What is the same in all visits of the unchanged Chrome, and what is not. */
const TIMING = /^timing: /, span = vs => vs.filter(v => v !== '(none)').map(Number);
/** Times are never the same twice; they count as different when they lie far outside of what the unchanged Chrome needed. */
const unlike = (k, was, is) => { if (!TIMING.test(k)) return was !== is; if (was === '(none)' || is === '(none)') return was !== is; const [least, most] = was.split(' to ').map(Number); return Number(is) < least / 1.8 || Number(is) > most * 1.8; };
function settle(plain) { const names = new Set(plain.flatMap(p => Object.keys(p))), firm = {}, noise = new Set(); for (const k of names) { if (DRIFT.test(k)) { noise.add(k); continue; } const vs = new Set(plain.map(p => p[k] ?? '(none)')); if (TIMING.test(k)) { const n = span([...vs]); if (vs.has('(none)') || Math.max(...n) > 4 * Math.min(...n)) noise.add(k); else firm[k] = `${Math.min(...n)} to ${Math.max(...n)}`; } else if (vs.size === 1) firm[k] = plain[0][k]; else noise.add(k); } return { firm, noise }; }
try {
  for (const [series, shared, belongs] of SERIES) {
    const mine = cases.filter(belongs), kept = at(`plain-${series}.json`), plain = load(kept) ?? [];
    if (!mine.length) continue;
    const again = async () => { const r = await tried({}, shared); if (r.failed) throw new Error(`the unchanged Chrome failed: ${r.failed}`); plain.push(r); writeFileSync(kept, JSON.stringify(plain)); console.error(`${series}, unchanged ${plain.length}: ${Object.keys(r).length} entries, ${settle(plain).noise.size} not always the same`); };
    while (plain.length < Number(o.plain)) await again();
    let since = 0;
    for (const c of mine) {
      const file = at(`case-${c.kind}-${c.name}.json`); if (load(file)?.runs.length) continue;
      if (since++ % EVERY === EVERY - 1) await again(); // what drifts while the browser runs is no answer to a change
      const change = typeof c.make === 'function' ? { ...c, ...c.make() } : c, runs = []; let failed;
      for (let i = 0; i < Number(o.runs); i++) {
        const { firm, noise } = settle(plain), r = await tried(change, shared); if (r.failed) { failed = r.failed; break; }
        const differ = Object.fromEntries(Object.keys({ ...firm, ...r }).filter(k => !noise.has(k) && !DRIFT.test(k) && unlike(k, firm[k] ?? '(none)', r[k] ?? '(none)')).map(k => [k, [firm[k] ?? '(none)', r[k] ?? '(none)']])); runs.push(differ);
        // What differs has to come again: one kind of event that did not come is 40 differences by itself. Many hundreds cannot be chance.
        const n = Object.keys(differ).length; if (n === 0 || n >= 400) break;
      }
      writeFileSync(file, JSON.stringify({ kind: c.kind, name: c.name, series, failed, runs })); console.error(`${c.kind} ${c.name}: ${failed ?? runs.map(r => Object.keys(r).length).join(', ')}`);
    }
    await again();
    common.close();
  }
} finally { common.close(); await arena.stop().catch(() => {}); proxy.close(); }

const results = [], about = {};
for (const [series, , belongs] of SERIES) {
  const plain = load(at(`plain-${series}.json`)); if (!plain) continue;
  // The last visit of the unchanged Chrome judges the others: how much would show although nothing was changed.
  const { firm, noise } = settle(plain), { firm: f, noise: n } = settle(plain.slice(0, -1)); about[series] = { visits: plain.length, the_same: Object.keys(firm).length, not_the_same: noise.size, shown_by_the_last_unchanged_one: Object.keys(f).filter(k => !n.has(k) && unlike(k, f[k], plain.at(-1)[k] ?? '(none)')) };
  for (const c of CASES.filter(belongs)) {
    const kept = load(at(`case-${c.kind}-${c.name}.json`)); if (!kept) continue;
    const runs = kept.runs.map(r => Object.keys(r).filter(k => !noise.has(k) && !DRIFT.test(k) && unlike(k, firm[k] ?? '(none)', r[k][1]))), both = runs.length ? runs[0].filter(k => runs.every(r => r.includes(k))) : [], where = {};
    for (const k of both) (where[/^\w+: /.test(k) ? k.split(':')[0] : 'named'] ??= []).push(k);
    results.push({ kind: c.kind, name: c.name, visible: runs.length ? both.length > 0 : null, count: both.length, ...(kept.failed ? { failed: kept.failed } : {}), where: Object.fromEntries(Object.entries(where).map(([k, list]) => [k, { n: list.length, some: list.slice(0, 8).map(n => ({ name: n, was: kept.runs[0][n][0].slice(0, 160), is: kept.runs[0][n][1].slice(0, 160) })) }])) });
  }
}
writeFileSync(join(out, 'sensitivity.json'), JSON.stringify({ at: new Date().toISOString(), unchanged: about, results }, null, 1));
for (const r of results) console.log([r.visible === null ? 'failed' : r.visible ? 'shows' : 'NOT SEEN', r.kind, r.name, r.visible === null ? r.failed : `${r.count}: ${Object.values(r.where).flatMap(w => w.some.map(s => s.name)).sort((a, b) => /^shape/.test(a) - /^shape/.test(b)).slice(0, 3).join('; ')}`].join('\t'));
if (through) console.log(`\n${through} connections went through the proxy`);
console.log(`\n${JSON.stringify(about)}\n${results.filter(r => r.visible).length} of ${results.filter(r => r.visible !== null).length} changes show; not seen: ${results.filter(r => r.visible === false).map(r => `${r.kind} ${r.name}`).join(', ') || 'none'}`);
tidy(); await sleep(5000); tidy();
process.exit(0);
