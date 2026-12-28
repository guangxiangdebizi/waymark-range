// Parts that are stored once per content: sharing, deleting, limits, and what a page may not put into them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { Store } from '../../src/server/store.mjs';
import { exportAll } from '../../src/server/export.mjs';
import { cleanPart, cleanSurface, partHash } from '../../src/server/parts.mjs';

const SHARED = JSON.stringify({ a: 'the same in every visit', n: 1 }), row = participant_id => ({ participant_id, run_id: 'r_1', started_at: new Date().toISOString(), actor: { type: 'human' }, tasks: [], reps: 1 });
async function two() {
  const store = await new Store(await mkdtemp(join(tmpdir(), 'arena-'))).init(), made = [];
  for (const p of ['p_a', 'p_b']) {
    const s = await store.createSession(row(p)), entry = await store.sessionByCookie(s.cookie), own = JSON.stringify({ only: p });
    const missing = await store.takeParts(entry, [partHash(SHARED), partHash(own)]), texts = [SHARED, own].filter(t => missing.includes(partHash(t)));
    const hashes = await store.addParts(entry, texts);
    await store.append(entry, 'surface', [{ realm: 'page', context: 'main', phase: 'start', t_ms: 1, parts: { shared: partHash(SHARED), own: partHash(own) } }]);
    made.push({ ...s, entry, own: partHash(own), sent: hashes.length });
  }
  return { store, made };
}
const names = async dir => (await readdir(dir)).sort(), gz = h => `${h}.gz`;

test('a part is sent and stored once, and every session has it', async () => {
  const { store, made: [a, b] } = await two();
  assert.deepEqual([a.sent, b.sent], [2, 1], 'the second visit sends only what is new');
  assert.deepEqual(await names(store.parts.pool), [partHash(SHARED), a.own, b.own].map(gz).sort());
  for (const s of [a, b]) assert.equal(gunzipSync(await readFile(join(store.sessions, s.row.session_id, 'parts', gz(partHash(SHARED))))).toString(), SHARED);
  assert.equal(partHash('abc'), 'ba7816bf8f01cfea414140de5dae2223', 'the first half of SHA-256, as the page computes it');
});

test('deleting one participant leaves what others share and nothing that was only theirs', async () => {
  const { store, made: [a, b] } = await two(), out = join(store.dir, 'exports', 'one');
  await exportAll(store, out);
  assert.equal((await names(join(out, 'extra', 'parts'))).length, 3);
  await store.deleteParticipant('p_a', 'withdrawn');
  assert.deepEqual(await names(store.parts.pool), [partHash(SHARED), b.own].map(gz).sort());
  assert.deepEqual(await names(join(out, 'extra', 'parts')), [partHash(SHARED), b.own].map(gz).sort(), 'the export too');
  assert.ok(!(await readFile(join(out, 'extra', 'surface.jsonl'), 'utf8')).includes(a.row.session_id));
  assert.ok(existsSync(join(store.sessions, b.row.session_id, 'parts', gz(partHash(SHARED)))));
  // The tab of the deleted session is still open.
  assert.equal(await store.addParts(a.entry, ['{"late":1}']), false); assert.deepEqual(await store.takeParts(a.entry, [b.own]), [b.own]);
  await store.deleteParticipant('p_b', 'withdrawn');
  assert.deepEqual(await names(store.parts.pool), []); assert.deepEqual(await names(join(out, 'extra', 'parts')), []);
});

test('a second export into the same folder drops parts that are no longer in it', async () => {
  const { store, made: [a] } = await two(), out = join(store.dir, 'exports', 'again'); await exportAll(store, out);
  await store.deleteSessions(r => r.session_id === a.row.session_id, 'x'); await exportAll(store, out);
  assert.equal((await names(join(out, 'extra', 'parts'))).length, 2);
});

test('after a restart a session still knows its parts, and its size counts them', async () => {
  const { store, made: [a] } = await two(), before = a.entry.bytes, again = await new Store(store.dir).init(), entry = await again.sessionByCookie(a.cookie);
  assert.deepEqual([...entry.held].sort(), [partHash(SHARED), a.own].sort()); assert.equal(entry.bytes, before);
  assert.deepEqual(await again.takeParts(entry, [a.own]), []);
});

test('a full session takes no more parts, and shared parts are counted once on disk', async () => {
  const { store, made: [a] } = await two(); assert.equal(await store.addParts(a.entry, ['{"more":1}'], 10), false); assert.equal(a.entry.full, true);
  const sizes = await Promise.all((await names(store.parts.pool)).map(async n => (await readFile(join(store.parts.pool, n))).length));
  assert.equal(await store.parts.size(), sizes.reduce((x, y) => x + y, 0));
});

test('without hard links every session gets a copy and nothing is lost', async () => {
  const { store, made: [a, b] } = await two(); store.parts.links = false;
  const [hash] = await store.addParts(a.entry, ['{"copied":true}']);
  assert.ok(!existsSync(store.parts.file(hash))); assert.deepEqual(await store.takeParts(b.entry, [hash]), [hash], 'the other has to send it');
});

test('what a page sends as a part is cleaned: addresses, keys, and anything that is not an object', () => {
  const key = 's_0123456789abcdef.' + 'A'.repeat(32), text = cleanPart(JSON.stringify({ url: `https://a/k/${key}/start`, [`/i/${'T'.repeat(32)}`]: 1, ip: '203.0.113.77', cookie: key, ua: 'Chrome/159.0.8154.112' }));
  assert.ok(!/AAAAA|TTTT|113\.77/.test(text), text); assert.ok(text.includes('159.0.8154.112'));
  for (const bad of ['x', '[]', '3', 'null', undefined, `{"a":"${'y'.repeat(3e6)}"}`]) assert.throws(() => cleanPart(bad), { status: 400 });
  const ok = JSON.stringify({ a: ['number', '-0'], b: 0.1, c: null }); assert.equal(cleanPart(ok), ok, 'an ordinary part keeps its hash');
});

test('a row names only parts that the session has', () => {
  const have = partHash('x'), contexts = new Set(['main']), realm = { realm: 'page', context: 'main', phase: 'start', t_ms: 5, parts: { 'shape/A': have, 'shape/B': partHash('y'), '../x': have } };
  assert.deepEqual(cleanSurface({ realms: [realm, { ...realm, context: 'moon' }, { ...realm, realm: 'a b' }, null] }, new Set([have]), contexts), [{ context: 'main', realm: 'page', phase: 'start', t_ms: 5, parts: { 'shape/A': have } }]);
  assert.throws(() => cleanSurface({}, new Set(), contexts), { status: 400 });
});
