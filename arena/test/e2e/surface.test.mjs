// The raw record of what a script can read: it is there for every realm, costs little the second time, shows what was changed,
// and holds no key of a session.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { enter, launch, startArena } from './helpers.mjs';

let arena, browser;
before(async () => { arena = await startArena(); browser = await launch(); });
after(async () => { await browser?.close(); await arena?.stop(); });
const REALMS = ['cross-origin start', 'dedicated-worker start', 'new-frame start', 'page by-new-frame', 'page start', 'same-origin start', 'service-worker start', 'shared-worker start'];
async function visit(script) {
  const known = new Set(arena.sessions()), page = await (await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1280, height: 820 } })).newPage(), errors = []; let sent = 0;
  page.on('pageerror', e => errors.push(String(e)));
  page.on('request', r => { if (/\/c\/(known|parts|surface)$/.test(r.url())) sent += Number(r.headers()['content-length'] ?? 0); });
  if (script) await page.addInitScript(script);
  await enter(page, arena.invite('--type', 'agent', '--tool', 'plain-chrome-cdp').url);
  const id = arena.sessions().find(s => !known.has(s)); await arena.surfaceStored(id);
  const dir = join(arena.dir, 'sessions', id, 'parts'), files = readdirSync(dir).map(n => statSync(join(dir, n)));
  assert.deepEqual(errors, []);
  return { page, id, sent, bytes: files.reduce((n, f) => n + f.size, 0), own: files.filter(f => f.nlink <= 2).reduce((n, f) => n + f.size, 0), secret: (await page.context().cookies())[0].value.split('.')[1], fp: arena.rows(id, 'fingerprints'), surface: arena.surface(id) };
}
const shapes = parts => Object.assign({}, ...Object.entries(parts).filter(([k]) => k.startsWith('shape/')).map(([, v]) => v));
const values = parts => Object.assign({}, ...Object.entries(parts).filter(([k]) => k.startsWith('values/')).map(([, v]) => v));

test('every realm is read, a second visit costs a fraction, and nothing in it opens a session', async t => {
  const first = await visit(), second = await visit();
  for (const v of [first, second]) {
    assert.deepEqual(Object.keys(v.surface).sort(), REALMS);
    const page = shapes(v.surface['page start']);
    // An untouched browser: the same functions in the same order in every window, and none of them anything but native.
    for (const realm of ['new-frame start', 'same-origin start', 'page by-new-frame']) assert.deepEqual(shapes(v.surface[realm]), page, realm);
    assert.ok(Object.keys(page).length > 1500 && page['Navigator.prototype'].k.length > 60, String(Object.keys(page).length));
    assert.ok(!JSON.stringify(Object.values(page).map(o => o.odd)).includes('=>'), 'no function of the page in it');
    const named = n => v.fp.find(r => r.name === n && r.realm === 'page').value, raw = values(v.surface['page start']);
    for (const n of ['navigator.userAgent', 'navigator.hardwareConcurrency', 'screen.width', 'navigator.webdriver']) assert.deepEqual(raw[n], named(n), n);
    assert.equal(values(v.surface['dedicated-worker start'])['navigator.userAgent'], named('navigator.userAgent'));
    assert.ok(!arena.allData().includes(v.secret), 'the key of the session is on disk');
  }
  t.diagnostic(`parts: ${first.bytes} bytes, only in the second visit ${second.own}; objects ${Object.keys(shapes(first.surface['page start'])).length}, values ${Object.keys(values(first.surface['page start'])).length}`);
  const refs = v => Object.fromEntries(arena.rows(v.id, 'surface').flatMap(r => Object.entries(r.parts).map(([k, h]) => [`${r.realm} ${r.phase} ${k}`, h]))), [a, b] = [refs(first), refs(second)];
  t.diagnostic(`new in the second visit: ${Object.keys(b).filter(k => b[k] !== a[k]).map(k => `${k} ${statSync(join(arena.dir, 'sessions', second.id, 'parts', `${b[k]}.gz`)).size}`).join(', ')}`);
  assert.ok(second.own < first.bytes / 8, `${second.own} of ${first.bytes}`);
});

test('a replaced getter stands in the record as what it is, where it was replaced and only there', async () => {
  const v = await visit(() => {
    if (window !== top) return;
    Object.defineProperty(Navigator.prototype, 'hardwareConcurrency', { get: () => 7, configurable: true, enumerable: true });
    const real = Function.prototype.toString; // a page that also hides it in its own realm
    Function.prototype.toString = { toString() { return this === Object.getOwnPropertyDescriptor(Navigator.prototype, 'hardwareConcurrency').get ? 'function get hardwareConcurrency() { [native code] }' : real.call(this); } }.toString;
  });
  const here = shapes(v.surface['page start'])['Navigator.prototype'], beneath = shapes(v.surface['page by-new-frame'])['Navigator.prototype'], frame = shapes(v.surface['same-origin start'])['Navigator.prototype'];
  assert.equal(here.odd?.['get hardwareConcurrency'], undefined, 'hidden from the page itself');
  assert.match(beneath.odd['get hardwareConcurrency'], /=> 7/, 'but not from the functions of another window'); assert.equal(frame.odd?.['get hardwareConcurrency'], undefined);
  assert.equal(here.odd?.['get hardwareConcurrency name'] ?? beneath.odd['get hardwareConcurrency name'], 'get');
  assert.equal(values(v.surface['page start'])['navigator.hardwareConcurrency'], 7); assert.notEqual(values(v.surface['dedicated-worker start'])['navigator.hardwareConcurrency'], 7);
});

test('things on Object.prototype are recorded and stop nothing', async () => {
  const { surface, id } = await visit(() => { Object.defineProperty(Object.prototype, 'agentIs', { value() { return 1; }, enumerable: false, configurable: true }); Object.prototype.agentHas = 1; });
  assert.deepEqual(Object.keys(surface).sort(), REALMS); const own = name => shapes(surface[name])['Object.prototype'].k.map(k => k.split(' ')[1]);
  assert.deepEqual(own('page start').slice(-2), ['agentIs', 'agentHas']); assert.ok(!own('dedicated-worker start').includes('agentIs'));
  assert.ok(arena.raw(id).some(r => r.type === 'pointerrawupdate' || r.type === 'mousemove' || r.type === 'load')); assert.ok(!arena.rows(id, 'stream').some(t => 'agentHas' in t.cols));
});
