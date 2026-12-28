// What a tool replaces on a page after it was opened, and puts back again (public/fp/watch.js).
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { enter, launch, sleep, startArena } from './helpers.mjs';

let arena, browser;
before(async () => { arena = await startArena(); browser = await launch(); });
after(async () => { await browser?.close(); await arena?.stop(); });
async function open() {
  const known = new Set(arena.sessions()), page = await (await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 390, height: 780 }, isMobile: true, hasTouch: true })).newPage(), errors = []; page.on('pageerror', e => errors.push(String(e)));
  await enter(page, arena.invite('--type', 'agent', '--tool', 'plain-chrome-cdp', '--device', 'phone', '--tasks', 'search').url); await page.goto(`${arena.origin}/tasks/search`); await page.waitForSelector('#query'); await sleep(800);
  return { page, errors, id: arena.sessions().find(s => !known.has(s)) };
}
/** Everything of one kind that the page has sent; leaving the page sends the rest. */
const told = async ({ page, id }, kind) => { await page.goto(`${arena.origin}/progress`); await sleep(900); return arena.raw(id).filter(r => r.type === `change/${kind}` && r.page === '/tasks/search'); };

test('a page that nobody touches shows no change, and looking costs little', async t => {
  const visit = await open(); await visit.page.tap('#query'); await visit.page.keyboard.type('abc'); await sleep(600);
  assert.deepEqual((await told(visit, 'member')).map(r => `${r.member} ${r.was} ${r.is} ${r.why}`), []); assert.deepEqual(visit.errors, []);
  const [cost] = arena.raw(visit.id).filter(r => r.type === 'change/cost' && r.page === '/tasks/search'); t.diagnostic(JSON.stringify(cost)); assert.ok(cost.members > 8000 && cost.looks >= 2); assert.ok(cost.longest < 16 && cost.remembering < 30, 'less than a frame');
});

// The way in which Waymark lets a phone's keyboard take its room: three getters behind a Proxy while a field has the focus, and
// a resize event of its own. In a normal Chrome the visible part never shrinks without a trusted event.
test('getters that are replaced while a field has the focus, with an event made by a script', async () => {
  const visit = await open(), { page } = visit; await page.tap('#query');
  await page.evaluate(() => {
    const V = visualViewport, proto = VisualViewport.prototype, own = {};
    for (const [name, change] of [['height', v => v - 300], ['offsetTop', v => v + 40], ['pageTop', v => v + 40]]) { own[name] = Object.getOwnPropertyDescriptor(proto, name); Object.defineProperty(proto, name, { ...own[name], get: new Proxy(own[name].get, { apply: (f, self, a) => change(Reflect.apply(f, self, a)) }) }); }
    window.arenaEnd = () => { for (const name in own) Object.defineProperty(proto, name, own[name]); V.dispatchEvent(new Event('resize')); }; V.dispatchEvent(new Event('resize'));
  });
  await sleep(300); await page.evaluate(() => window.arenaEnd()); await sleep(300); const rows = await told(visit, 'member'), seen = arena.raw(visit.id);
  for (const [name, less] of [['height', 300], ['offsetTop', -40], ['pageTop', -40]]) {
    const [there, back, ...more] = rows.filter(r => r.member === `VisualViewport.prototype.${name}`); assert.equal(more.length, 0);
    assert.deepEqual([there.part, there.was, there.is, there.why, there.as_at_first, there.focus_in_field], ['get', 'native', 'nameless', 'resize-untrusted', false, true]); assert.equal(there.original_says - there.says, less);
    assert.deepEqual([back.was, back.is, back.as_at_first], ['nameless', 'native', true]); assert.equal(back.says, back.original_says);
  }
  assert.deepEqual(seen.filter(r => r.type === 'resize' && r.on === 'visualViewport').map(r => r.trusted), [false, false]);
  const parts = seen.filter(r => r.type === 'change/viewport' && r.trusted === false); assert.equal(parts.length, 2); assert.equal(parts[0].original_height - parts[0].height, 300); assert.equal(parts[1].original_height, parts[1].height); assert.equal(parts[0].innerHeight, parts[1].innerHeight);
});

test('a function that is replaced for good, a new name on window and one that is gone', async () => {
  const visit = await open(); await visit.page.evaluate(() => { Element.prototype.scrollIntoView = function scrollIntoView() {}; window.helperOfATool = () => 1; window.a_value = 'secret words'; delete Navigator.prototype.vibrate; });
  await visit.page.tap('#query'); await sleep(700); const rows = Object.fromEntries((await told(visit, 'member')).map(r => [r.member, `${r.part}: ${r.was} -> ${r.is}`]));
  assert.deepEqual(rows, { 'Element.prototype.scrollIntoView': 'value: native -> script', helperOfATool: 'value: none -> script', a_value: 'value: none -> data', 'Navigator.prototype.vibrate': 'value: native -> none' });
  assert.ok(!arena.allData().includes('secret words'));
});

// With the code itself, where a copy of Waymark is at hand: ARENA_WAYMARK=<folder with src/browser/input/phoneKeyboard.ts>.
test('the keyboard of Waymark, by its own code', { skip: !process.env.ARENA_WAYMARK }, async t => {
  const code = /const VISUAL = compiled<.*?>\(`([\s\S]*?)`\);/.exec(readFileSync(`${process.env.ARENA_WAYMARK}/src/browser/input/phoneKeyboard.ts`, 'utf8'))[1], visit = await open(); await visit.page.tap('#query');
  const handle = await visit.page.evaluateHandle(`(${code})({ real: visualViewport.height })`); await handle.evaluate(v => v.set(310)); await sleep(500); await handle.evaluate(v => v.end()); await sleep(300);
  const rows = await told(visit, 'member'); t.diagnostic(rows.map(r => `${r.member} ${r.was} -> ${r.is} (${r.why}), says ${r.says}, the original ${r.original_says}`).join('; '));
  assert.deepEqual(rows.map(r => `${r.member.split('.').pop()} ${r.is}`), ['offsetTop nameless', 'pageTop nameless', 'height nameless', 'offsetTop native', 'pageTop native', 'height native'], 'in the order in which the interface names them');
  const [open_] = rows.filter(r => r.member.endsWith('.height')); assert.equal(open_.original_says - open_.says, 310);
});
