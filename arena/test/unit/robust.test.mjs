// Slow, half-open, greedy and vanished visitors; a full disk; a renewed certificate. All against real sockets and files.
import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import tls from 'node:tls';
import http2 from 'node:http2';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ArenaListener, bodies } from '../../src/server/net.mjs';
import { AddressLimits, Budget } from '../../src/server/limits.mjs';
import { AsnTable } from '../../src/server/ip.mjs';
import { Store } from '../../src/server/store.mjs';
import { ArenaApp } from '../../src/server/app.mjs';
import { loadConfig } from '../../src/server/config.mjs';
import { buildInvite, inviteLinks } from '../../src/server/invites.mjs';
import { automationTraces, kindOf, progress } from '../../src/server/progress.mjs';
import { exportAll } from '../../src/server/export.mjs';

const ROOT = join(import.meta.dirname, '../..'), temp = () => mkdtempSync(join(tmpdir(), 'arena-robust-')), sleep = ms => new Promise(r => setTimeout(r, ms));
function pair(dir, cn = 'localhost') { mkdirSync(dir, { recursive: true }); execFileSync('openssl', ['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:P-256', '-nodes', '-days', '5', '-subj', `/CN=${cn}`, '-keyout', join(dir, 'key.pem'), '-out', join(dir, 'cert.pem')], { stdio: 'ignore' }); return { cert: readFileSync(join(dir, 'cert.pem')), key: readFileSync(join(dir, 'key.pem')) }; }
const PAIR = pair(temp());
async function listener(options = {}, handle = async req => { if (req.method === 'POST') await req.readBody(); req.respond(200, {}, 'fine'); }) { const l = new ArenaListener({ ...PAIR, handle, ...options }); return { l, port: await l.listen(0, '127.0.0.1') }; }
const closed = socket => { const t0 = performance.now(); return new Promise(r => { socket.on('error', () => {}); socket.on('close', () => r(performance.now() - t0)); socket.resume(); }); };
const secure = (port, options = {}) => new Promise((ok, no) => { const s = tls.connect({ port, host: '127.0.0.1', rejectUnauthorized: false, ...options }, () => ok(s)); s.once('error', no); });
const QUICK = { hello: 300, handshake: 400, head: 500, body: 500, h2Idle: 700, stream: 900 };

for (const syn of [false, true]) test(`every slow or half-open connection ends by itself (${syn ? 'through the SYN helper' : 'own listener'})`, async t => {
  const { l, port } = await listener({ syn, timeouts: QUICK });
  if (syn && !l.readsSyn) { await l.close(); t.skip('no python3 or not Linux'); return; }
  try {
    const plain = () => net.connect(port, '127.0.0.1'), ms = {};
    const silent = plain(); ms.silent = await closed(silent);
    const garbage = plain(); garbage.write('GET / HTTP/1.1\r\n\r\n'); ms.garbage = await closed(garbage);
    const half = plain(); half.write(Buffer.from('160301020001', 'hex')); ms.half_hello = await closed(half); // announces 512 bytes, sends one
    const h1 = await secure(port, { ALPNProtocols: ['http/1.1'] }); ms.h1_silent = await closed(h1);
    const drip = await secure(port, { ALPNProtocols: ['http/1.1'] }); const timer = setInterval(() => drip.write('X-a: b\r\n'), 60); drip.write('GET / HTTP/1.1\r\n'); ms.h1_dripping_head = await closed(drip); clearInterval(timer);
    const h2 = await secure(port, { ALPNProtocols: ['h2'] }); h2.write('PRI * HTTP/2.0\r\n\r\nSM\r\n\r\n'); h2.write(Buffer.from('000000040000000000', 'hex')); ms.h2_without_request = await closed(h2);
    assert.ok(Object.values(ms).every(v => v < 1500), JSON.stringify(ms)); await sleep(50); assert.equal(l.sockets.size, 0, 'and nothing of them is left');
    t.diagnostic(JSON.stringify(Object.fromEntries(Object.entries(ms).map(([k, v]) => [k, Math.round(v)]))));
  } finally { await l.close(); }
});

test('a body that drips is given up with 408 and gives its memory back; one that is too large gets 413', async () => {
  const { l, port } = await listener({ timeouts: QUICK }), session = http2.connect(`https://127.0.0.1:${port}`, { rejectUnauthorized: false });
  const post = feed => new Promise((ok, no) => { const s = session.request({ ':method': 'POST', ':path': '/c/events' }); s.on('response', h => { ok(h[':status']); s.close(); }); s.on('error', () => {}); setTimeout(() => no(new Error('no answer')), 3000); feed(s); });
  try {
    let timer; assert.equal(await post(s => { timer = setInterval(() => s.destroyed || s.write('x'), 50); }), 408); clearInterval(timer);
    assert.equal(await post(s => { const block = Buffer.alloc(64 * 1024); for (let i = 0; i < 20; i++) s.write(block); s.end(); }), 413);
    assert.equal(await post(s => s.end('{}')), 200); await sleep(30); assert.equal(bodies.used, 0);
  } finally { session.destroy(); await l.close(); }
});

test('limits: connections and requests per address, and the memory for bodies', async () => {
  const { l, port } = await listener({ limits: new AddressLimits({ connections: 3, perSecond: 5, burst: 10 }), timeouts: { ...QUICK, head: 5000, h2Idle: 5000 } });
  try {
    const three = await Promise.all([1, 2, 3].map(() => secure(port, { ALPNProtocols: ['http/1.1'] }))), fourth = net.connect(port, '127.0.0.1'); assert.ok(await closed(fourth) < 200); three.forEach(s => s.destroy()); await sleep(50);
    const session = http2.connect(`https://127.0.0.1:${port}`, { rejectUnauthorized: false }), ask = () => new Promise(r => { const s = session.request({ ':path': '/' }); s.on('response', h => r(h[':status'])); s.resume(); s.end(); });
    const got = await Promise.all(Array.from({ length: 25 }, ask)); assert.equal(got.filter(s => s === 200).length, 10); assert.equal(got.filter(s => s === 429).length, 15);
    await sleep(450); assert.equal(await ask(), 200, 'and it recovers'); session.destroy();
  } finally { await l.close(); }
  let now = 0; const a = new AddressLimits({ connections: 1, perSecond: 1, burst: 1 }, () => now);
  assert.ok(a.open('2001:db8:1:2::1')); assert.ok(!a.open('2001:db8:1:2:ffff::9'), 'an IPv6 household is one address'); assert.ok(a.open('2001:db8:1:3::1')); assert.ok(a.open('::ffff:10.0.0.1')); assert.ok(!a.open('10.0.0.1'), 'both spellings of IPv4');
  a.close('10.0.0.1'); now = 200_000; a.sweep(); assert.equal(a.known.size, 2);
  const b = new Budget(10); assert.ok(b.take(8)); assert.ok(!b.take(3)); b.give(8); assert.ok(b.take(10));
});

test('when the SYN helper dies the site goes on listening; without python it starts anyway', async t => {
  const said = [], { l, port } = await listener({ syn: true, log: (...a) => said.push(a.join(' ')) });
  try {
    if (!l.readsSyn) { t.skip('no python3 or not Linux'); return; }
    const before = await secure(port); l.helper.kill('SIGKILL'); await sleep(400);
    assert.ok(!l.readsSyn); assert.match(said.join(), /SYN helper ended/); assert.ok(!before.destroyed, 'open connections stay'); (await secure(port)).destroy(); before.destroy();
  } finally { await l.close(); }
  const none = await listener({ syn: true, python: '/no/such/python', log: (...a) => said.push(a.join(' ')) }); assert.match(said.join(), /SYN data is off/); (await secure(none.port)).destroy(); await none.l.close();
});

test('settings: one entry, both entries, and what cannot work together', () => {
  const at = env => { const keep = { ...process.env }; for (const k of Object.keys(process.env)) if (k.startsWith('ARENA_')) delete process.env[k]; Object.assign(process.env, env); try { return loadConfig(); } finally { for (const k of Object.keys(process.env)) if (!(k in keep)) delete process.env[k]; Object.assign(process.env, keep); } };
  assert.deepEqual(Object.keys(at({}).entries), ['direct']); const old = at({ ARENA_BEHIND_PROXY: '1', ARENA_ORIGIN: 'https://a.example', ARENA_FRAME_ORIGIN: 'https://b.example', ARENA_PORT: '8447', ARENA_FRAME_PORT: '8448' }); assert.deepEqual(Object.keys(old.entries), ['proxied'], 'the settings of 0.2.1 give what they gave'); assert.equal(old.quicPort, 0);
  const both = at({ ARENA_BEHIND_PROXY: '1', ARENA_DIRECT: '1', ARENA_ORIGIN: 'https://a.example', ARENA_FRAME_ORIGIN: 'https://b.example', ARENA_PORT: '8447', ARENA_FRAME_PORT: '8448' });
  assert.equal(both.entries.proxied.origin, 'https://a.example'); assert.equal(both.entries.direct.origin, 'https://a.example:8443'); assert.equal(both.entries.direct.frameOrigin, 'https://b.example:8444'); assert.equal(both.quicPort, 8443);
  assert.throws(() => at({ ARENA_BEHIND_PROXY: '1', ARENA_DIRECT: '1' }), /ports of its own/);
  assert.deepEqual(inviteLinks(both.entries, 'T', 'direct'), { url: 'https://a.example:8443/i/T', fallback_url: 'https://a.example/i/T', entry: 'direct' }); assert.deepEqual(inviteLinks(both.entries, 'T', 'auto'), { url: 'https://a.example/i/T', direct_url: 'https://a.example:8443/i/T', entry: 'auto' }); assert.deepEqual(inviteLinks(old.entries, 'T', 'direct'), { url: 'https://a.example/i/T', entry: 'proxied' });
  assert.equal(buildInvite({ type: 'agent', tool: 'waymark' }).entry, 'direct'); assert.equal(buildInvite({ type: 'human' }).entry, 'auto'); assert.throws(() => buildInvite({ type: 'agent', tool: 'waymark', shared: true }), /--shared/); assert.throws(() => buildInvite({ type: 'human', entry: 'x' }), /--entry/);
});

test('a missing certificate stops only the direct entry; once it is there a reload starts it, and a wrong pair changes nothing', async () => {
  const dir = temp(), free = async () => { const s = net.createServer().listen(0, '127.0.0.1'); await new Promise(r => s.on('listening', r)); const { port } = s.address(); await new Promise(r => s.close(r)); return port; }, [a, b, c, d] = [await free(), await free(), await free(), await free()], said = [];
  const app = await new ArenaApp({ dataDir: join(dir, 'data'), entries: { proxied: { name: 'proxied', host: '127.0.0.1', port: a, framePort: b, origin: 'https://x.example', frameOrigin: 'https://y.example' }, direct: { name: 'direct', host: '127.0.0.1', port: c, framePort: d, origin: `https://localhost:${c}`, frameOrigin: `https://localhost:${d}` } }, certFile: join(dir, 'tls', 'cert.pem'), keyFile: join(dir, 'tls', 'key.pem'), retentionDays: 90, sessionMaxBytes: 1e7, maxConnections: 50, stunPort: 0, quicPort: 0, syn: false, limits: {} }, (...x) => said.push(x.join(' '))).start();
  try {
    assert.deepEqual(Object.keys(app.entries), ['proxied']); assert.match(said.join(), /direct entry is off/);
    pair(join(dir, 'tls'), 'first'); await app.reloadCertificate(); const cn = async () => { const s = await secure(c), n = s.getPeerCertificate().subject.CN; s.destroy(); return n; }; assert.equal(await cn(), 'first');
    // Half of a renewal: the new certificate is there, the old key still in place.
    const next = join(dir, 'next'); pair(next, 'second'); copyFileSync(join(next, 'cert.pem'), join(dir, 'tls', 'cert.pem')); utimesSync(join(dir, 'tls', 'cert.pem'), new Date(), new Date(Date.now() + 5000)); await app.reloadCertificate(); assert.equal(await cn(), 'first'); assert.match(said.at(-1), /old one stays/);
    copyFileSync(join(next, 'key.pem'), join(dir, 'tls', 'key.pem')); await app.reloadCertificate(); assert.equal(await cn(), 'second');
  } finally { await app.stop(); }
});

test('the renewal hook copies the right certificate, safely, and only that', { skip: process.platform === 'win32' && 'a shell script for the server, which is Linux' }, () => {
  const dir = temp(), lineage = join(dir, 'live', 'range'), target = join(dir, 'tls'), mark = join(dir, 'reloaded'); pair(lineage, 'range'); copyFileSync(join(lineage, 'cert.pem'), join(lineage, 'fullchain.pem')); copyFileSync(join(lineage, 'key.pem'), join(lineage, 'privkey.pem'));
  const run = renewed => spawnSync('sh', [join(ROOT, 'deploy', 'arena-cert-hook.sh')], { encoding: 'utf8', env: { PATH: process.env.PATH, RENEWED_LINEAGE: renewed, ARENA_LINEAGE: lineage, ARENA_TLS_DIR: target, ARENA_TLS_OWNER: `${process.getuid()}:${process.getgid()}`, ARENA_RELOAD: `touch ${mark}` } });
  assert.equal(run('/etc/letsencrypt/live/other').status, 0); assert.ok(!existsSync(target) && !existsSync(mark), 'another site was renewed');
  const r = run(lineage); assert.equal(r.status, 0, r.stderr); assert.ok(existsSync(mark)); assert.equal(readFileSync(join(target, 'cert.pem'), 'utf8'), readFileSync(join(lineage, 'fullchain.pem'), 'utf8')); assert.equal(readFileSync(join(target, 'key.pem'), 'utf8'), readFileSync(join(lineage, 'privkey.pem'), 'utf8'));
  assert.equal(statSync(join(target, 'key.pem')).mode & 0o777, 0o600); assert.equal(statSync(target).mode & 0o777, 0o700);
  const before = readFileSync(join(target, 'key.pem'), 'utf8'); pair(join(dir, 'other')); chmodSync(join(lineage, 'privkey.pem'), 0o600); copyFileSync(join(dir, 'other', 'key.pem'), join(lineage, 'privkey.pem')); assert.equal(run(lineage).status, 1); assert.equal(readFileSync(join(target, 'key.pem'), 'utf8'), before);
});

test('the store: size limits, a list that is not read twice, idle sessions leave the memory', async () => {
  const dir = temp(), store = await new Store(dir, { maxBytes: 3000 }).init(), row = { run_id: 'r_x', participant_id: 'p_x', started_at: new Date().toISOString(), actor: { type: 'human', tool: 'plain-chrome', tool_version: '', config: {} }, tasks: ['form'], reps: 1 };
  assert.equal((await store.room()).ok, true); const { cookie } = await store.createSession(row), entry = await store.sessionByCookie(cookie);
  assert.equal(await store.append(entry, 'events', [{ a: 'x'.repeat(4000) }]), true); store.measured = null; const full = await store.room(); assert.equal(full.ok, false); assert.match(full.reason, /limit/); assert.equal(store.isFull, true); assert.equal(await store.append(entry, 'events', [{ a: 1 }]), false);
  store.minFree = Number.MAX_SAFE_INTEGER; store.maxBytes = Infinity; store.measured = null; assert.match((await store.room()).reason, /free on the disk/); store.minFree = 0; store.measured = null; await store.room();
  const one = (await store.listSessions())[0]; assert.equal((await store.listSessions())[0], one, 'the same object: not read again'); await store.updateSession(entry, { done: ['t_x'] }); assert.deepEqual((await store.listSessions())[0].done, ['t_x']);
  store.evictIdle(0, Date.now() + 1); assert.equal(store.live.size, 0); assert.ok(await store.sessionByCookie(cookie), 'and come back when needed');
});

test('data of 0.2.1: full addresses are taken out of sessions and exports, connection by connection', async () => {
  const dir = temp(), store = await new Store(dir).init(), row = { run_id: 'r_x', participant_id: 'p_x', started_at: new Date().toISOString(), consent_version: '2', network_note: '', device_class: 'desktop', actor: { type: 'human', tool: 'plain-chrome', tool_version: '', config: {} }, tasks: ['form'], reps: 1 };
  const entry = await store.sessionByCookie((await store.createSession(row)).cookie); await store.append(entry, 'fingerprints', ['7@203.0.113.77', '7@203.0.113.77', '9@203.0.113.77', 'ab12cd34'].map((connection, i) => ({ source: 'tls', category: 'tls', name: `n${i}`, value: 1, context: 'main', t_ms: 1, connection })));
  const out = join(dir, 'out'); await exportAll(store, out); assert.ok(readFileSync(join(out, 'fingerprints.jsonl'), 'utf8').includes('203.0.113.77'));
  const r = await store.redactConnections(); assert.deepEqual([r.files, r.rows], [2, 6]);
  for (const file of [join(store.sessions, entry.row.session_id, 'fingerprints.jsonl'), join(out, 'fingerprints.jsonl')]) { const ids = readFileSync(file, 'utf8').trim().split('\n').map(l => JSON.parse(l).connection); assert.ok(!ids.join().includes('203.0')); assert.equal(ids[0], ids[1]); assert.notEqual(ids[0], ids[2]); assert.equal(ids[3], 'ab12cd34'); }
  assert.equal((await store.redactConnections()).rows, 0);
});

test('progress: people count once each and only without automation traces, agents per finished session', () => {
  const s = (type, tool, participant_id, extra = {}, config = {}) => ({ session_id: `s_${Math.random()}`, participant_id, device_class: 'desktop', actor: { type, tool, tool_version: '1', config }, tasks: ['form'], reps: 1, done: ['t'], fingerprint_done: true, entry: 'direct', ...extra });
  const list = progress([s('human', 'plain-chrome', 'p_a'), s('human', 'plain-chrome', 'p_a'), s('human', 'plain-chrome', 'p_b', { automation_traces: ['webdriver'] }), s('human', 'plain-chrome', 'p_c', { done: [] }), ...Array.from({ length: 21 }, () => s('agent', 'waymark', 'p_w', {}, { arm: 'waymark', persona: true, machine_id: 'm_1' }))]);
  const [desk, phone, agent] = list; assert.deepEqual([desk.kind, desk.sessions, desk.complete, desk.excluded, desk.groups, desk.missing], ['human/plain-chrome', 4, 3, 1, 1, 19]); assert.deepEqual([phone.device_class, phone.missing], ['phone', 20]); assert.deepEqual([agent.kind, agent.groups, agent.missing, agent.machines], ['agent/waymark 1 waymark', 21, 0, 1]);
  assert.equal(kindOf(s('agent', 'waymark', 'p', {}, { b: 1, a: 2, machine_id: 'm_1' })), 'agent/waymark 1 {"a":2,"b":1}');
  assert.deepEqual(automationTraces([{ name: 'navigator.webdriver', value: true }, { name: 'automation.inspector', context: 'main', value: { prepare_stack_trace: 2 } }, { name: 'automation.globals', value: { known: [] } }]), ['devtools_client', 'webdriver']);
});

test('the network table stays small and answers as before', async () => {
  const file = join(temp(), 'asn.tsv'), lines = []; for (let i = 0; i < 60000; i++) { const a = i * 256 + 16777216; lines.push(`${a >>> 24}.${a >> 16 & 255}.${a >> 8 & 255}.0\t${a >>> 24}.${a >> 16 & 255}.${a >> 8 & 255}.255\t${64500 + i % 300}\tSG\tNET-${i % 300}`); }
  lines.push('2001:db8::\t2001:db8:ffff:ffff:ffff:ffff:ffff:ffff\t64999\tDE\tSIX', '0.0.0.0\t0.0.0.255\t7\tUS\tOUT-OF-ORDER'); writeFileSync(file, lines.join('\n'));
  const table = await AsnTable.load(file); assert.equal(table.size, 60002); assert.equal(table.info.length, 302); assert.deepEqual(table.lookup('1.0.5.9'), { asn: 64505, country: 'SG', name: 'NET-5' }); assert.equal(table.lookup('::ffff:1.0.5.9').asn, 64505); assert.equal(table.lookup('2001:db8:9::1').name, 'SIX'); assert.equal(table.lookup('0.0.0.9').name, 'OUT-OF-ORDER'); assert.equal(table.lookup('9.9.9.9'), null); assert.equal(table.lookup('x'), null);
});
