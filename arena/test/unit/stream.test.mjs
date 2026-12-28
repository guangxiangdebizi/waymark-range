// Raw events in columns: every form comes back as it was, and nothing that could be typed text gets past the server.
import test from 'node:test';
import assert from 'node:assert/strict';
import { appendFile, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import '../../public/fp/columns.js';
import { cleanStream } from '../../src/server/ingest.mjs';
import { Store, readLines } from '../../src/server/store.mjs';

const { encode, decode } = globalThis.ArenaColumns, back = cols => decode(JSON.parse(JSON.stringify(encode(cols))), Object.values(cols)[0].length);
test('columns come back as they were, whatever is in them', () => {
  let seed = 7; const random = () => (seed = seed * 48271 % 2147483647) / 2147483647;
  const x = Array.from({ length: 200 }, () => Math.round(random() * 1e7) / 1e4), cases = {
    x, page: x.map(v => Math.round((v + 97.25) * 1e4) / 1e4), t: x.map((_, i) => Math.round(i * 8000 + random() * 500) / 1000), none: x.map(() => null), yes: x.map(() => true), zero: x.map(() => 0), no: x.map(() => false),
    runs: x.map((_, i) => (i < 90 ? '#a' : i < 150 ? null : '#b')), mixed: x.map((v, i) => (i % 3 ? v : null)), words: x.map((_, i) => `w${i % 7}`), tiny: x.map(v => v / 3e7), big: x.map((_, i) => 1.7e12 + i)
  };
  assert.deepEqual(back(cases), cases);
  for (const n of [1, 2, 3]) { const small = Object.fromEntries(Object.entries(cases).map(([k, v]) => [k, v.slice(0, n)])); assert.deepEqual(back(small), small); }
  const packed = JSON.stringify(encode(cases)); assert.ok(packed.includes('"page":{"s":"x","o":97.25}'), 'a shifted copy is a reference');
});
test('forms that do not fit together are refused, not guessed', () => {
  for (const bad of [{ a: { d: [1] } }, { a: { v: [1, 2, 3] } }, { a: { r: [[1, 1e9]] } }, { a: { r: [[1, -1], [2, 3]] } }, { a: { s: 'b', o: 1 } }, { a: { d: [1, 2], x: 7 } }, { a: null }, { '=': 3 }]) assert.throws(() => decode(bad, 2), JSON.stringify(bad));
  assert.throws(() => decode({ '=': [[1, Array.from({ length: 300 }, (_, i) => `c${i}`).join(' ')]] }, 4000, 200), 'a few letters must not become a gigabyte');
});

const batch = tables => ({ page_load: '0a1b2c3d', page: '/tasks/form', task_id: 't_form_1_ab', batch: 1, tables }), table = cols => ({ type: 'keydown', interface: 'KeyboardEvent', on: 'window', n: 2, cols });
test('typed text cannot get in through any column', () => {
  const [row] = cleanStream(batch([table({ key: { v: ['a', 'b'] }, code: { v: ['KeyA', 'KeyB'] }, keyCode: { v: [65, 66] }, which: { v: [65, 66] }, data: { v: ['x', 'y'] }, note: { v: ['hunter2', 'q'] }, 'a.key': { v: [1, 2] }, 'target@': { v: ['my password', 'body'] }, key_class: { v: ['letter', 'hunter2'] }, pointerType: { v: ['a b', 'c'] }, 'data.length': { v: [1, 2] }, x: { d: [1, 2] }, '=': [['hunter2', 'any other'], [true, 'trusted']] })]));
  assert.deepEqual(Object.keys(decode(row.cols, 2)).sort(), ['data.length', 'trusted', 'x']); assert.ok(!/hunter2|password|KeyA/.test(JSON.stringify(row)));
  const [kept] = cleanStream(batch([table({ 'target@': { v: ['#username', '#task>section:nth-child(1)>div:nth-child(2)'] }, key_class: { v: ['letter', 'digit'] }, pointerType: { v: ['mouse', ''] } })])); assert.equal(Object.keys(decode(kept.cols, 2)).length, 3);
});
test('tables that are not tables are dropped, a batch that is none is refused', () => {
  assert.deepEqual(cleanStream(batch([null, {}, table(null), { ...table({}), n: 1e9 }, { ...table({ x: { d: [1, 2] } }), type: '<b>' }, { ...table({ x: { d: [1, 2] } }), on: '"><' }])), []);
  for (const bad of [{}, { ...batch([]), page: 'x' }, { ...batch([]), batch: 'x' }, { ...batch([]), tables: 5 }]) assert.throws(() => cleanStream(bad), { status: 400 });
});
test('the packed file is added to batch by batch, read as one, and survives a cut end', async () => {
  const store = await new Store(await mkdtemp(join(tmpdir(), 'arena-'))).init(), { cookie, row } = await store.createSession({ participant_id: 'p_a', run_id: 'r_1', started_at: new Date().toISOString(), actor: { type: 'human' }, tasks: [], reps: 1 }), entry = await store.sessionByCookie(cookie);
  for (let i = 0; i < 3; i++) assert.equal(await store.append(entry, 'stream', [{ batch: i }]), true);
  const file = join(store.sessions, row.session_id, 'stream.jsonl'), read = async () => { const out = []; for await (const r of readLines(file)) out.push(r.batch); return out; };
  assert.deepEqual(await read(), [0, 1, 2]); await appendFile(`${file}.gz`, Buffer.from([0x1f, 0x8b, 8, 0, 0])); assert.deepEqual(await read(), [0, 1, 2]);
});
