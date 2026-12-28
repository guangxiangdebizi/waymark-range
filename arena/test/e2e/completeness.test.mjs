// The gate: what the installed browser offers is either in the record on disk or stands in public/fp/exclusions.js with its
// reason. The browser is asked by test/e2e/probe.js, not by the code that records. A new Chrome that brings something new
// fails here until somebody has looked at it.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, enter, launch, sleep, startArena } from './helpers.mjs';
import '../../public/fp/exclusions.js';

const rules = globalThis.ArenaRules, PROBE = readFileSync(join(ROOT, 'test/e2e/probe.js'), 'utf8');
let arena, browser, page, id, surface, offered, worker;
before(async () => {
  arena = await startArena(); browser = await launch();
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1280, height: 820 } }); page = await ctx.newPage();
  await enter(page, arena.invite('--type', 'agent', '--tool', 'plain-chrome-cdp').url); id = arena.sessions()[0]; await arena.surfaceStored(id); surface = arena.surface(id);
  // Asked in a page and in a worker of the same site; the worker's file is answered by the test.
  await ctx.route('**/s/probe.js', r => r.fulfill({ contentType: 'text/javascript', body: `${PROBE}\nif (typeof document === 'undefined') askBrowser().then(r => postMessage(r));` }));
  await page.evaluate(() => new Promise((ok, no) => { const s = document.createElement('script'); s.src = '/s/probe.js'; s.onload = ok; s.onerror = no; document.head.append(s); }));
  offered = await page.evaluate(() => askBrowser());
  worker = await page.evaluate(() => new Promise((ok, no) => { const w = new Worker('/s/probe.js'); w.onmessage = e => { w.terminate(); ok(e.data); }; w.onerror = e => no(new Error(e.message)); }));
});
after(async () => { await browser?.close(); await arena?.stop(); });

const part = (parts, prefix) => Object.assign({}, ...Object.entries(parts).filter(([k]) => k.startsWith(prefix)).map(([, v]) => v));
/** name -> where it stands. Two walks can meet the same object on different ways; ["same", path] in the record joins them. */
function finder(record) {
  const has = path => path in record;
  const goes = path => { const v = record[path]; return Array.isArray(v) && v[0] === 'same' ? v[1] : null; };
  return function find(path, hops = 0) {
    if (has(path)) return true;
    if (hops > 8) return false;
    const parts = path.split('.');
    for (let i = parts.length - 1; i > 0; i--) {
      const head = parts.slice(0, i).join('.'), other = goes(head);
      if (other !== null && find([other, ...parts.slice(i)].filter(Boolean).join('.'), hops + 1)) return true;
      // Recorded as a whole: a list of its length, an element by its name, a set with its entries.
      if (Array.isArray(record[head]) && ['list', 'element', 'style', 'entries', 'window', 'numbers'].includes(record[head][0])) return true;
    }
    return false;
  };
}
function report(t, what, all, missing, excluded) { t.diagnostic(`${what}: ${all - missing.length - Object.values(excluded).reduce((a, b) => a + b, 0)} of ${all} recorded${Object.keys(excluded).length ? `, left out ${JSON.stringify(excluded)}` : ''}, missing ${missing.length}`); assert.deepEqual(missing, [], `${what}: neither recorded nor excluded`); }
const sort = (list, isThere, rule) => { const missing = [], excluded = {}; for (const x of list) { if (isThere(x)) continue; const r = rule(x); if (r) excluded[r.kind] = (excluded[r.kind] ?? 0) + 1; else missing.push(x); } return [missing, excluded]; };

test('every reason names one of the kinds, and every rule is used', () => { for (const list of [rules.VALUES, rules.LENGTHS, rules.EVENTS, rules.EVENT_TARGETS, rules.FIELDS, rules.NOT_CALLED, rules.NO_OBJECT]) for (const [re, kind, why] of list) { assert.ok(re instanceof RegExp && rules.KINDS.includes(kind) && why.length > 10, String(re)); } });

for (const [realm, ask] of [['page start', () => offered], ['dedicated-worker start', () => worker]]) test(`${realm}: every value, every function and every constant`, t => {
  // What changed between the two readings is recorded with both answers; the first one counts here.
  const parts = surface[realm], drift = Object.fromEntries(Object.entries(parts.drift ?? {}).map(([k, [first]]) => [k, first])), live = finder({ ...part(parts, 'values/'), ...drift }), shapes = part(parts, 'shape/'), { values, functions } = ask();
  const [missing, excluded] = sort([...new Set(values)], live, p => rules.value(p));
  report(t, 'values', new Set(values).size, missing, excluded);
  // The shape: each member of each interface stands under its owner, or its owner is known by an earlier name.
  const keys = new Map(Object.entries(shapes).map(([path, o]) => [path, new Set(o.k.map(e => e.replace(/^\d\S* /, '').split(' ')[0]))])), alias = new Map(); for (const [path, o] of Object.entries(shapes)) for (const e of o.k) { const m = /^\d\S* (\S+) @(.*)$/.exec(e); if (m) alias.set(path === 'window' ? m[1] : `${path}.${m[1]}`, m[2]); }
  const place = owner => alias.get(owner) ?? owner, all = Object.entries(functions), there = member => { const at = member.lastIndexOf('.'), owner = member.slice(0, at), base = owner.endsWith('.prototype') ? `${place(owner.slice(0, -10))}.prototype` : place(owner); return keys.get(place(base))?.has(member.slice(at + 1)); };
  report(t, 'global names', all.length, all.map(([k]) => k).filter(k => !keys.get('window').has(k)), {});
  const members = all.flatMap(([, list]) => list ?? []); report(t, 'members of interfaces (order, flags, native or not, constants)', members.length, members.filter(m => !there(m)), {});
});

test('every getter of every interface: read on an object, or no such object can be had', async t => {
  await page.mouse.click(400, 300); await sleep(2600); // for the entries of the browser's own measuring
  const calls = part(surface['page start'], 'calls/'), read = new Set([...offered.objects, ...Object.keys(rules.READ_AS).filter(k => calls[rules.READ_AS[k]])]), raw = arena.raw(id), seen = JSON.stringify([part(surface['page start'], 'made/'), calls, part(surface['page start'], 'values/')]);
  for (const r of raw) read.add(r.interface);
  for (const m of seen.matchAll(/\["object","(\w+)"\]|interface":"(\w+)"|"new (\w+)\([\w, ]*\)":\["(?!throws)/g)) read.add(m[1] ?? m[2] ?? m[3]);
  // What an object has, its parents have as well.
  const names = Object.entries(offered.getters).filter(([, g]) => g.length), up = JSON.parse(JSON.stringify(part(surface['page start'], 'shape/')));
  for (const name of [...read]) for (let p = up[`${name}.prototype`]?.p, i = 0; p && i < 12; p = up[p]?.p, i++) read.add(p.replace(/\.prototype$/, ''));
  const [missing, excluded] = sort(names.map(([k]) => k), k => read.has(k), k => rules.noObject(k));
  t.diagnostic(`${names.length} interfaces have ${names.reduce((n, [, g]) => n + g.length, 0)} getters; read on an object: ${names.filter(([k]) => read.has(k)).reduce((n, [, g]) => n + g.length, 0)}`);
  report(t, 'interfaces with getters', names.length, missing, excluded);
});

test('every function that could answer by itself was asked, or stands in the list with a reason', t => {
  const asked = Object.keys(part(surface['page start'], 'calls/')).map(k => k.replace(/\(.*$/, '')), names = [...new Set(offered.methods)], acts = names.filter(k => !asked.includes(k) && !rules.call(k) && rules.acts(k));
  const [missing, excluded] = sort(names, k => asked.includes(k) || acts.includes(k), k => rules.call(k));
  t.diagnostic(`${acts.length} functions do something or work on what they are given; they have no answer of their own (exclusions.js, ACTS)`);
  report(t, 'functions of live objects and interfaces', names.length, missing, excluded);
});

test('every event of every object reaches the disk', async t => {
  await page.waitForFunction(() => ArenaRaw.complete);
  const heard = await page.evaluate(() => ArenaRaw.heard); assert.deepEqual(Object.keys(surface['page start'].events).sort(), Object.keys(heard).sort(), 'what is listened to is part of the record');
  // One event of every name at every object, made by the test and looked for on disk.
  await page.evaluate(async events => {
    const at = path => (path === 'window' ? document.body : // the tree, from the window down
       path.split('.').reduce((o, k) => o[k], window));
    for (const [path, names] of Object.entries(events)) for (const name of names) { try { at(path).dispatchEvent(new CustomEvent(name)); } catch { /* checked on disk */ } }
  }, offered.events);
  await sleep(2600);
  const rows = arena.rows(id, 'stream'), have = new Set(rows.map(r => `${r.on === 'document' ? 'window' : r.on} ${r.type}`)), all = Object.entries(offered.events).flatMap(([path, names]) => names.map(n => `${path} ${n}`));
  const [missing, excluded] = sort(all, k => have.has(k), k => rules.event(k.split(' ')[1]) ?? rules.target(k.split(' ')[0]));
  t.diagnostic(`${new Set(all.map(k => k.split(' ')[1])).size} names at ${Object.keys(offered.events).length} objects`); report(t, 'events', all.length, missing, excluded);
});

test('every field of every kind of event', async t => {
  const { made, cannot } = await page.evaluate(() => {
    const made = {}, cannot = [], tries = [{}, { key: 'k', changes: [], candidate: null, track: null }, { reason: 'x', promise: Promise.resolve() }];
    for (const name of Object.getOwnPropertyNames(window)) {
      const C = Object.getOwnPropertyDescriptor(window, name).value; if (typeof C !== 'function' || !/^[A-Z]\w*Event$/.test(name) || !(C.prototype instanceof Event)) continue;
      let e = null; for (const init of tries) { try { e = new C('click', { ...init, bubbles: true }); break; } catch { /* the next */ } }
      if (!e || e.type !== 'click') { cannot.push(name); continue; }
      const fields = {}; for (let q = Object.getPrototypeOf(e); q && q !== Object.prototype; q = Object.getPrototypeOf(q)) for (const k of Object.getOwnPropertyNames(q)) if (Object.getOwnPropertyDescriptor(q, k).get && !(k in fields)) fields[k] = `${q[Symbol.toStringTag]}.${k}`;
      made[e.constructor.name] = Object.values(fields); document.body.dispatchEvent(e);
    }
    return { made, cannot };
  });
  await sleep(2600);
  const cols = {}; for (const r of arena.rows(id, 'stream')) { const set = (cols[r.interface] ??= new Set()); for (const [k, v] of Object.entries(r.cols)) if (k === '=') for (const [, names] of v) names.split(' ').forEach(n => set.add(n)); else set.add(k); }
  const all = Object.entries(made).flatMap(([face, fields]) => fields.map(f => [face, f])), covered = ([face, f]) => { const k = f.split('.')[1]; return ['type', 'timeStamp'].includes(k) || [...(cols[face] ?? [])].some(c => c === k || c === `${k}@` || c.startsWith(`${k}.`)); };
  const [missing, excluded] = sort(all, covered, ([, f]) => rules.field(f));
  t.diagnostic(`${Object.keys(made).length} kinds of event made and found on disk; a script cannot make these, so their fields are not checked here: ${cannot.join(' ')}`); report(t, 'fields', all.length, missing.map(m => m.join(' ')), excluded);
});
