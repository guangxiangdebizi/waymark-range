// The second visit (public/fp/marks.js): what is still there, and that a deletion takes it away, whoever deletes.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { enter, launch, sleep, startArena, trusting } from './helpers.mjs';

const PLACES = ['cookie', 'localStorage', 'sessionStorage', 'indexedDB', 'cacheStorage', 'privateFiles', 'serviceWorker', 'httpCache'];
let arena, dir, ctx;
const browser = async () => { ctx = await launch({ persistent: dir, ...trusting(arena), viewport: { width: 1280, height: 820 } }); };
before(async () => { arena = await startArena(); dir = mkdtempSync(join(tmpdir(), 'arena-e2e-marks-')); await browser(); });
after(async () => { await ctx?.close(); await arena?.stop(); for (let i = 0; i < 20; i++) { try { rmSync(dir, { recursive: true, force: true }); break; } catch { await sleep(500); } } });
const link = participant => arena.invite('--type', 'agent', '--tool', 'plain-chrome-cdp', '--participant', participant).url;
async function visit(participant) {
  const known = new Set(arena.sessions()), page = await ctx.newPage(); await enter(page, link(participant));
  const id = arena.sessions().find(s => !known.has(s)), named = n => arena.rows(id, 'fingerprints').find(r => r.name === n)?.value; for (let i = 0; i < 40 && !named('marks.left'); i++) await sleep(250);
  return { page, id, found: named('marks.found'), left: named('marks.left') };
}
/** What this site still holds in the browser, asked without the site's own code. */
const holds = page => page.evaluate(async () => ({ cookies: document.cookie, local: localStorage.length, session: sessionStorage.getItem('arena-mark'), databases: (await indexedDB.databases()).map(d => d.name), caches: await caches.keys(), workers: (await navigator.serviceWorker.getRegistrations()).length, files: await (async () => { const all = []; for await (const k of (await navigator.storage.getDirectory()).keys()) all.push(k); return all; })(), http: await fetch('/c/mark', { cache: 'only-if-cached', mode: 'same-origin' }).then(r => r.ok, () => false) }));
const NOTHING = { cookies: '', local: 0, session: null, databases: [], caches: [], workers: 0, files: [], http: false };

test('a first visit finds nothing; the next one finds the mark, and so does one after the browser was closed', async t => {
  const first = await visit('p_one'); assert.deepEqual(first.found, { id: first.found.id, visit: 1, places: Object.fromEntries(PLACES.map(k => [k, null])) });
  assert.deepEqual(first.left, Object.fromEntries(PLACES.map(k => [k, true]))); assert.equal(arena.row(first.id).mark, first.found.id);
  assert.deepEqual(arena.rows(first.id, 'fingerprints').filter(r => r.name === 'headers.cookie').map(r => r.value.cookies).filter(n => n !== 1), [], 'the mark is not counted among the cookies');
  await sleep(1500);
  const seen = (v, visit, missing = []) => { t.diagnostic(`visit ${visit}: ${JSON.stringify(v.found.places)}`); assert.equal(v.found.id, first.found.id); assert.equal(v.found.visit, visit); for (const [k, m] of Object.entries(v.found.places)) if (missing.includes(k)) assert.equal(m, null, k); else if (k === 'serviceWorker') assert.deepEqual(m, { kept: true }); else assert.ok(m.same && m.visit === visit - 1 && m.age_s > 0 && !m.this_session, k); };
  const second = await visit('p_one'); seen(second, 2, ['sessionStorage']); // a new tab has a session storage of its own
  // In the surface only what belongs to the visit is different because of it.
  await arena.surfaceStored(second.id); await arena.surfaceStored(first.id); const [x, y] = [first.id, second.id].map(id => Object.fromEntries(arena.rows(id, 'surface').flatMap(r => Object.entries(r.parts).map(([k, h]) => [`${r.realm} ${r.phase} ${k}`, h]))));
  const other = Object.keys(y).filter(k => x[k] !== y[k] && !/moment|drift/.test(k)), at = (id, k) => { const [realm, phase, part] = k.split(' '); return arena.surface(id)[`${realm} ${phase}`][part]; };
  t.diagnostic(`other parts: ${other.map(k => { const [a, b] = [at(first.id, k), at(second.id, k)]; return `${k}: ${Object.keys({ ...a, ...b }).filter(p => JSON.stringify(a[p]) !== JSON.stringify(b[p])).slice(0, 6).map(p => `${p} ${JSON.stringify(a[p])?.slice(0, 80)} -> ${JSON.stringify(b[p])?.slice(0, 80)}`).join(' | ')}`; }).join('; ') || 'none but those of the moment'}`);
  // Chrome does not keep cookies over a restart where it has no access to the keys of the system (a shell without a desktop).
  await sleep(1500); await ctx.addCookies([{ name: 'probe', value: '1', url: arena.origin, expires: Date.now() / 1000 + 9999 }]); await ctx.close(); await browser();
  const cookies = (await ctx.cookies(arena.origin)).some(c => c.name === 'probe'); await ctx.clearCookies({ name: 'probe' }); if (!cookies) t.diagnostic('this Chrome keeps no cookies over a restart, whoever sets them; the mark in the cookie was only checked without one');
  seen(await visit('p_one'), 3, ['sessionStorage', ...(cookies ? [] : ['cookie'])]);
});

test('withdrawing leaves nothing in the browser, and the next visit is a first one', async () => {
  const [page] = ctx.pages().slice(-1); assert.notDeepEqual(await holds(page), NOTHING);
  await page.goto(`${arena.origin}/withdraw`); await page.check('#sure'); await page.click('#withdraw-go'); await page.waitForSelector('html[data-arena-forgotten]');
  assert.deepEqual(await holds(page), NOTHING); assert.deepEqual(arena.sessions(), []);
  const next = await visit('p_two'); assert.equal(next.found.visit, 1); assert.ok(PLACES.every(k => next.found.places[k] === null), JSON.stringify(next.found));
});

test('what was deleted on the server goes from the browser at the next page it opens', async () => {
  const [page] = ctx.pages().slice(-1); assert.ok((await holds(page)).databases.length);
  arena.cli('delete', '--participant', 'p_two', '--yes'); await page.goto(`${arena.origin}/`); await page.waitForSelector('html[data-arena-forgotten]');
  assert.deepEqual(await holds(page), NOTHING);
});

test('an older tab of the site that is still open holds up nothing', async () => {
  await ctx.close();
  const other = await launch(trusting(arena)), own = await other.newContext();
  try {
    for (let i = 0; i < 2; i++) { // the first tab stays open
      const known = new Set(arena.sessions()), page = await own.newPage(); await own.clearCookies(); await enter(page, link(`p_tab${i}`)); const id = arena.sessions().find(s => !known.has(s)); await arena.surfaceStored(id);
      assert.deepEqual(arena.rows(id, 'fingerprints').filter(r => r.name === 'context.failed').map(r => `${r.realm} ${r.value}`), []); assert.ok(arena.surface(id)['service-worker start']);
    }
  } finally { await other.close(); for (const i of [0, 1]) arena.cli('delete', '--participant', `p_tab${i}`, '--yes'); }
});
