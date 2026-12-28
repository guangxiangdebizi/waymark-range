import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AsnTable, redactIps, redactIpsDeep, truncateIp, zoneFitsCountry } from '../../src/server/ip.mjs';
import { cleanEvents, cleanFingerprints, headerObservations } from '../../src/server/ingest.mjs';
import { buildInvite } from '../../src/server/invites.mjs';
import { Store } from '../../src/server/store.mjs';
import { exportAll } from '../../src/server/export.mjs';

test('addresses are cut to /24 and /48', () => {
  assert.equal(truncateIp('203.0.113.77'), '203.0.113.0/24');
  assert.equal(truncateIp('::ffff:203.0.113.77'), '203.0.113.0/24');
  assert.equal(truncateIp('2001:db8:abcd:12::1'), '2001:db8:abcd::/48');
  assert.equal(truncateIp('2001:db8::1'), '2001:db8:0::/48');
  assert.equal(truncateIp('nonsense'), null);
});
test('addresses inside text are cut, version numbers and times are not', () => {
  assert.equal(redactIps('for=203.0.113.77, 2001:db8:abcd:12::1'), 'for=203.0.113.0/24, 2001:db8:abcd::/48');
  assert.equal(redactIps('Chrome/159.0.8154.112 at 12:30:45'), 'Chrome/159.0.8154.112 at 12:30:45');
  assert.equal(redactIps('Chrome/143.0.0.0 Not/A)Brand 8.0.0.0'), 'Chrome/143.0.0.0 Not/A)Brand 8.0.0.0');
  assert.deepEqual(redactIpsDeep({ a: ['10.1.2.3'] }), { a: ['10.1.2.0/24'] });
});
test('ASN table and time zone check', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'arena-')), file = join(dir, 'asn.tsv');
  await writeFile(file, '203.0.113.0\t203.0.113.255\t64500\tSG\tEXAMPLE\n198.51.100.0\t198.51.100.255\t0\tNone\tNot routed\n2001:db8::\t2001:db8:ffff:ffff:ffff:ffff:ffff:ffff\t64501\tJP\tSIX\n');
  const t = await AsnTable.load(file);
  assert.deepEqual(t.lookup('203.0.113.9'), { asn: 64500, country: 'SG', name: 'EXAMPLE' });
  assert.equal(t.lookup('2001:db8:1::5').asn, 64501);
  assert.equal(t.lookup('198.51.100.1'), null);
  assert.equal(zoneFitsCountry('Asia/Singapore', 'SG'), true);
  assert.equal(zoneFitsCountry('America/New_York', 'SG'), false);
});

const batch = events => ({ page_load: '0a1b2c3d', page: '/tasks/form', task_id: 't_form_1_ab', batch: 1, events });
test('typed text cannot get in, whatever the page sends', () => {
  const { events, ext, rejected } = cleanEvents(batch([
    { seq: 1, t_ms: 5, type: 'keydown', trusted: true, data: { key_class: 'letter', key: 'a', code: 'KeyA', press_id: 1 } },
    { seq: 2, t_ms: 6, type: 'input', trusted: true, data: { inputType: 'insertText', data: 'secret', inserted_length: 6, target: '#x' } },
    { seq: 3, t_ms: 7, type: 'keydown', trusted: true, data: { key_class: 'q' } },
    { seq: 4, t_ms: 8, type: 'reveal', trusted: true, data: { target: '#x' } }, { seq: 5, t_ms: 9, type: 'made-up', data: {} }
  ]));
  assert.deepEqual(events[0].data, { key_class: 'letter', press_id: 1 });
  assert.deepEqual(events[1].data, { inputType: 'insertText', inserted_length: 6, target: '#x' });
  assert.deepEqual(events[2].data, {});
  assert.equal(ext.length, 1); assert.equal(rejected, 1);
});
test('a page cannot claim to be the server, and long values are cut', () => {
  const rows = cleanFingerprints({ items: [{ source: 'tls', category: 'tls', name: 'x', value: 'y'.repeat(50000), context: 'main', t_ms: 1 }, { category: 'nope', name: 'x', value: 1, context: 'main', t_ms: 1 }] });
  assert.equal(rows.length, 1); assert.equal(rows[0].source, 'js'); assert.equal(rows[0].value.truncated, true);
});
test('headers are kept in order, without cookie values, tokens or full addresses', () => {
  const raw = ['Host', 'a', 'Cookie', 'arena_session=s.secret; b=2', 'Referer', 'https://a/i/TOKEN?x=1', 'X-Forwarded-For', '203.0.113.77'];
  const headers = Object.fromEntries([[0, 1], [2, 3], [4, 5], [6, 7]].map(([k, v]) => [raw[k].toLowerCase(), raw[v]]));
  const rows = headerObservations({ rawHeaders: raw, headers, method: 'GET', version: '1.1' }, 'main'), text = JSON.stringify(rows);
  assert.deepEqual(rows[0].value, ['Host', 'Cookie', 'Referer', 'X-Forwarded-For']);
  assert.ok(!/secret|TOKEN|203\.0\.113\.77/.test(text), text);
});

test('invites: the actor is checked and an agent needs a tool', () => {
  assert.throws(() => buildInvite({ type: 'agent' }), /--tool/);
  assert.throws(() => buildInvite({ type: 'human', participant: 'Zhang San' }), /code, not a name/);
  assert.throws(() => buildInvite({ type: 'human', reps: '0' }), /--reps/);
  const i = buildInvite({ type: 'agent', tool: 'waymark', config: '{"persona":true}', device: 'phone' });
  assert.equal(i.actor.config.persona, true); assert.ok(i.tasks.includes('gesture'));
  assert.ok(!buildInvite({ type: 'human' }).tasks.includes('gesture'));
});

async function filled() {
  const store = await new Store(await mkdtemp(join(tmpdir(), 'arena-'))).init(), made = [];
  for (const participant_id of ['p_a', 'p_b']) {
    const s = await store.createSession({ participant_id, run_id: 'r_1', started_at: new Date().toISOString(), actor: { type: 'human' }, tasks: [], reps: 1 });
    const entry = await store.sessionByCookie(s.cookie);
    await store.append(entry, 'events', [{ page_load: 'b', seq: 1, t_ms: 20, type: 'click' }, { page_load: 'a', seq: 2, t_ms: 10, type: 'click' }]);
    await store.append(entry, 'events_ext', [{ page_load: 'a', seq: 1, t_ms: 9, type: 'page' }]);
    made.push({ ...s, entry });
  }
  return { store, made };
}
test('deleting a participant reaches exports and blocks late data', async () => {
  const { store, made: [a, b] } = await filled(), out = join(store.dir, 'exports', 'one');
  await exportAll(store, out);
  const before = await readFile(join(out, 'events.jsonl'), 'utf8');
  assert.deepEqual(before.trim().split('\n').map(JSON.parse).filter(e => e.session_id === a.row.session_id).map(e => [e.seq, e.t_ms]), [[2, 10], [3, 20]]);
  assert.ok(!(await readFile(join(out, 'sessions.jsonl'), 'utf8')).includes('secret_hash'));
  const done = await store.deleteParticipant('p_a', 'withdrawn');
  assert.equal(done.sessions, 1);
  for (const f of ['sessions.jsonl', 'events.jsonl', 'extra/events_ext.jsonl']) { const t = await readFile(join(out, f), 'utf8'); assert.ok(!t.includes(a.row.session_id)); assert.ok(t.includes(b.row.session_id)); }
  assert.equal(await store.append(a.entry, 'events', [{ type: 'click' }]), false);
  assert.ok(!existsSync(join(store.sessions, a.row.session_id)));
  assert.equal(await store.sessionByCookie(a.cookie), null);
  assert.ok(await store.sessionByCookie(b.cookie));
  assert.ok(!(await readFile(join(store.dir, 'deletions.jsonl'), 'utf8')).includes('p_a'));
});
test('cookies: a wrong secret opens nothing', async () => {
  const { store, made: [a] } = await filled();
  assert.equal(await store.sessionByCookie(`${a.row.session_id}.wrong`), null);
  assert.equal(await store.sessionByCookie('../../etc.x'), null);
});
test('retention deletes only what is old enough', async () => {
  const { store } = await filled();
  assert.equal((await store.purgeOlderThan(30)).sessions, 0);
  assert.equal((await store.purgeOlderThan(30, Date.now() + 31 * 86_400_000)).sessions, 2);
});
test('a full session takes no more', async () => {
  const { store, made: [a] } = await filled();
  assert.equal(await store.append(a.entry, 'events', [{ type: 'click' }], 10), false);
});
