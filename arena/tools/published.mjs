#!/usr/bin/env node
// Can what published detectors use be computed from the record? In one visit the published code runs in the page next to the
// recorder; afterwards the analyzer builds the same values from the record alone and compares.
//
//   node tools/published.mjs --code <folder of the FP-Agent repository> --out <folder>
//   python -m range_analyzer published <folder>/export --theirs <folder>/theirs.json [--code <folder>]
//
// The published code is not part of this project (its licences do not allow that) and is only read from the folder given:
// honey_website/static_sites/honey_site/js/flib.js (FingerprintJS 4.6.2) and creep.min.js (CreepJS as FP-Agent uses it).
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { Mouse, enter, launch, runAll, sleep, startArena } from '../test/e2e/helpers.mjs';

const { values: o } = parseArgs({ options: { code: { type: 'string' }, out: { type: 'string' } } });
if (!o.code || !o.out) { console.error('say --code and --out'); process.exit(2); }
const js = join(resolve(o.code), 'honey_website/static_sites/honey_site/js'), out = resolve(o.out); mkdirSync(out, { recursive: true });

/** The events as FP-Agent's page writes them down: same listeners, same fields. Written from its description of the data. */
function frames() {
  if (window !== top) return;
  const list = [], now = () => performance.now(), path = e => { if (e === document || e === document.documentElement) return 'document'; if (e.id) return `#${e.id}`; const names = []; for (let n = e; n && n.nodeType === 1; n = n.parentElement) names.unshift(`${n.localName}:nth-child(${n.parentElement ? [...n.parentElement.children].indexOf(n) + 1 : 1})`); return names.join(' > '); };
  const add = f => { list.push(f); }, on = (at, type, f, capture = false) => at.addEventListener(type, e => add(f(e)), { passive: true, capture });
  on(window, 'mousemove', e => ['mm', path(e.target), e.x, e.y, now()]); for (const [type, k] of [['mousedown', 'md'], ['mouseup', 'mu']]) on(window, type, e => [k, path(e.target), e.button, e.x, e.y, now()]);
  // The key is replaced at once by what the features need of it, so that no text leaves the page here either.
  const keys = new Map(), name = k => (['Backspace', 'Delete'].includes(k) ? k : (keys.has(k) ? keys : keys.set(k, `k${keys.size}`)).get(k));
  for (const [type, k] of [['keydown', 'kd'], ['keyup', 'ku']]) on(window, type, e => [k, path(e.target), name(e.key), e.repeat, now()]);
  on(window, 'paste', e => ['p', path(e.target), '', now()]); on(window, 'input', e => ['i', path(e.target), e.inputType, '', now()]); on(window, 'change', e => ['c', path(e.target), '', now()]);
  for (const [type, k] of [['scroll', 'sc'], ['scrollend', 'se']]) on(document, type, e => { const d = path(e.target) === 'document'; return [k, path(e.target), d ? scrollX : e.target.scrollLeft, d ? scrollY : e.target.scrollTop, now()]; }, true);
  // A page that is left cannot send any more; the next one hands it over.
  const kept = sessionStorage.getItem('their-frames'); if (kept) { sessionStorage.removeItem('their-frames'); void window.theirFrames(...JSON.parse(kept)); }
  addEventListener('pagehide', () => { if (list.length && globalThis.ArenaRecorder) sessionStorage.setItem('their-frames', JSON.stringify([ArenaRecorder.pageLoad, location.pathname, list])); });
}

const arena = await startArena(), browser = await launch(); let failed = null;
try {
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1280, height: 820 } }), page = await context.newPage(), theirs = { frames: [] };
  await context.exposeFunction('theirFrames', (load, path, list) => { if (list.length) theirs.frames.push({ page_load: load, page: path, frames: list }); });
  for (const [name, file] of [['fpjs', 'flib.js'], ['creep', 'creep.min.js']]) await context.route(`**/s/theirs-${name}.js`, r => r.fulfill({ contentType: 'text/javascript', body: readFileSync(join(js, file)) }));
  await enter(page, arena.invite('--type', 'agent', '--tool', 'plain-chrome-cdp', '--participant', 'p_published', '--machine', 'm_published', '--tasks', 'form,search,read,shop').url);
  const id = arena.sessions()[0]; await arena.surfaceStored(id);
  theirs.fingerprintjs = await page.evaluate(async () => { const m = await import('/s/theirs-fpjs.js'), agent = await m.load({ monitoring: false }), { components } = await agent.get(); return JSON.parse(JSON.stringify(components, (k, v) => (v === undefined ? '(undefined)' : v))); });
  console.log('FingerprintJS:', Object.keys(theirs.fingerprintjs).length, 'sources');
  // CreepJS changes nothing it does not put back, but it may stop at the rules of this site for scripts and styles.
  theirs.creepjs = await page.evaluate(() => Promise.race([import('/s/theirs-creep.js').then(m => m.additionalCreep()).then(r => JSON.parse(JSON.stringify(r?.loose ?? null, (k, v) => (v === undefined ? '(undefined)' : v)))), new Promise(ok => setTimeout(() => ok({ failed: 'no answer in 60 s' }), 60000))]).catch(e => ({ failed: String(e) })));
  console.log('CreepJS:', theirs.creepjs?.failed ?? Object.keys(theirs.creepjs ?? {}).join(' '));
  await context.addInitScript(frames); await page.goto(`${arena.origin}/start`); await page.waitForSelector('html[data-arena-ready]');
  await runAll(page, new Mouse(page)); await page.evaluate(() => { const i = document.body.appendChild(document.createElement('input')); i.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, clipboardData: new DataTransfer() })); i.remove(); }); await sleep(2500);
  await page.goto(`${arena.origin}/start`); await sleep(2500); await context.close();
  rmSync(join(out, 'export'), { recursive: true, force: true }); console.log(arena.cli('export', '--out', join(out, 'export')).replace(/\s+/g, ' ').slice(0, 200));
  writeFileSync(join(out, 'theirs.json'), JSON.stringify(theirs)); console.log('their events:', theirs.frames.map(f => `${f.page} ${f.frames.length}`).join(', '));
} catch (e) { failed = e; console.error(e); }
await browser.close(); await arena.stop(); process.exit(failed ? 1 : 0);
