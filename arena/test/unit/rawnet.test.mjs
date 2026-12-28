// The raw bytes of a connection: complete enough to work everything out again, and without what opens a session or names a person.
import test from 'node:test';
import { linuxSyn } from './packets.mjs';
import assert from 'node:assert/strict';
import { maskBlock } from '../../src/server/hpack-mask.mjs';
import { H2Reader, h2Observations } from '../../src/server/h2-parse.mjs';
import { parseSyn, synObservations } from '../../src/server/syn.mjs';
import { parseClientHello, helloLength } from '../../src/server/tls-parse.mjs';
import { requestRow } from '../../src/server/ingest.mjs';

const frame = (type, flags, stream, body) => { const h = Buffer.alloc(9); h.writeUIntBE(body.length, 0, 3); h[3] = type; h[4] = flags; h.writeUInt32BE(stream, 5); return Buffer.concat([h, body]); };
const word = (text, packed = false) => Buffer.concat([Buffer.from([(packed ? 128 : 0) | text.length]), Buffer.from(text)]);
const SECRET = 's_0123456789abcdef.SECRET';
/** As Chrome writes them: from the table, with names from the table, written out; path and cookie among them. */
const BLOCK = Buffer.concat([Buffer.from([0x82, 0x41]), word('example.org'), Buffer.from([0x87, 0x04]), word(`/k/${SECRET}/start`), Buffer.from([0x40]), word('sec-ch-ua'), word('"Chromium";v="159"'), Buffer.from([0x7a]), word('Mozilla/5.0'), Buffer.from([0x0f, 0x11]), word(`arena_session=${SECRET}`), Buffer.from([0x3f, 0xe1, 0x1f])]);

test('header block: the way it is written stays, path, cookie and unknown values do not', () => {
  const m = maskBlock(BLOCK), text = m.bytes.toString('latin1');
  assert.equal(m.bytes.length, BLOCK.length); assert.ok(!/SECRET|arena_session/.test(text)); for (const kept of ['example.org', 'Mozilla/5.0', 'sec-ch-ua']) assert.ok(text.includes(kept), kept);
  assert.equal(m.blanked.length, 3); for (const [at, n] of m.blanked) assert.ok(m.bytes.subarray(at, at + n).every(b => b === 0));
  let same = 0; for (let i = 0; i < BLOCK.length; i++) if (m.bytes[i] === BLOCK[i]) same++; assert.equal(BLOCK.length - same, m.blanked.reduce((n, [at, k]) => n + [...BLOCK.subarray(at, at + k)].filter(b => b).length, 0), 'nothing else was touched');
});
test('a block that does not read as headers is given up as a whole', () => {
  for (const bad of [[0x04, 0x50, 0x41], [0x7f, 0xff, 0xff, 0xff, 0xff, 0xff], [0x40], [0x44]]) assert.equal(maskBlock(Buffer.from(bad)), null);
  for (let i = 0, seed = 5; i < 300; i++) { const b = Buffer.from(Array.from({ length: 40 }, () => (seed = seed * 48271 % 2147483647) & 255)); const m = maskBlock(b); if (m) assert.equal(m.bytes.length, 40); }
});
test('HTTP/2: the first frames byte for byte, in whatever pieces they arrive', () => {
  const start = Buffer.from('PRI * HTTP/2.0\r\n\r\nSM\r\n\r\n'), settings = Buffer.from('000100010000000400600000', 'hex'), window = Buffer.from('00ef0001', 'hex'), priority = Buffer.from('80000000ff', 'hex');
  const wire = Buffer.concat([start, frame(4, 0, 0, settings), frame(8, 0, 0, window), frame(1, 0x25, 1, Buffer.concat([priority, BLOCK])), frame(1, 5, 3, BLOCK)]);
  for (const size of [1, 7, 4096]) {
    const r = new H2Reader(); for (let i = 0; i < wire.length; i += size) r.push(wire.subarray(i, i + size));
    const raw = Object.fromEntries(h2Observations(r.result, [':method', 'GET']))['http2.raw'], bytes = Buffer.from(raw.base64, 'base64');
    assert.equal(bytes.length, 9 * 3 + settings.length + window.length + priority.length + BLOCK.length, 'up to and with the first request'); assert.deepEqual(bytes.subarray(0, 21), frame(4, 0, 0, settings).subarray(0, 21));
    assert.ok(bytes.includes(priority)); assert.ok(!bytes.toString('latin1').includes('SECRET')); for (const [at, n] of raw.blanked) assert.ok(n > 0 && bytes.subarray(at, at + n).every(b => b === 0));
    assert.ok(r.result.streams.get(1).at > 0);
  }
  const cut = new H2Reader(); cut.push(Buffer.concat([start, frame(4, 0, 0, settings), frame(1, 0, 1, BLOCK)])); assert.ok(!Buffer.concat(cut.result.raw).toString('latin1').includes('SECRET'), 'a block that goes on in the next frame is blanked as a whole'); assert.ok(!Buffer.concat(cut.result.raw).includes('Mozilla'));
});
test('SYN: the packet without addresses, ports, checksums, sequence number and the value of its clock', () => {
  const v4 = Buffer.from('450000340a1b400077061234cb007109c6336401c35001bb0a0b0c0d000000008002faf0abcd0000020405b40103030801010402', 'hex'), v6 = Buffer.from('6005a3c200200639' + '20010db8000000000000000000000001' + '20010db8000000000000000000000002' + 'c35001bb0a0b0c0d000000008002ffffabcd00000204058c0103030801010402', 'hex');
  for (const [packet, secrets] of [[v4, ['cb007109', 'c6336401', 'c350', '0a0b0c0d', 'abcd', '1234']], [v6, ['20010db8', 'c350', '0a0b0c0d', 'abcd']], [linuxSyn, ['cb007109', '11223344', '01020304', '1234', 'abcd', '9001']]]) {
    const o = Object.fromEntries(synObservations({ syn: parseSyn(packet) })), hex = Buffer.from(o['tcp.syn_raw'].base64, 'base64').toString('hex'); assert.equal(hex.length, packet.length * 2);
    for (const s of secrets) assert.ok(!hex.includes(s), s);
    const again = parseSyn(Buffer.from(hex, 'hex')); assert.deepEqual([again.tcp.window, again.tcp.scale, again.tcp.mss, again.tcp.options, again.ip.ttl], [o['tcp.window'], o['tcp.window_scale'], o['tcp.mss'], o['tcp.options'], o['tcp.ttl'].observed], 'all the values can be read again from it');
  }
  assert.equal(Object.fromEntries(synObservations({ syn: parseSyn(v4) }))['tcp.port_range'], '49152-65535'); assert.equal(Object.fromEntries(synObservations({ syn: parseSyn(linuxSyn) }))['tcp.port_range'], '32768-49151');
});
test('a line for every request: order of the names once, then by its number, and no address of a session', () => {
  const conn = { id: 'c1', requests: 1, acceptedAt: 100 }, known = new Set(), req = (path, names, at) => ({ conn, path, at, method: 'GET', version: '2', headers: { 'sec-fetch-dest': 'empty', 'sec-fetch-mode': 'cors', 'content-length': '12' }, rawHeaders: names.flatMap(n => [n, 'v']), priority: () => ({ id: 5 }) });
  const a = requestRow(req('/start', [':method', 'User-Agent'], 130.5), 'main', undefined, known); conn.lastAt = 130.5; const b = requestRow(req('/start', [':method', 'User-Agent'], 131), 'worker', 'x', known), c = requestRow(req('/s_private', ['User-Agent', ':method'], 132), 'main', undefined, known);
  assert.deepEqual(a.names, [':method', 'User-Agent']); assert.equal(b.names, undefined); assert.equal(b.order, a.order); assert.notEqual(c.order, a.order); assert.deepEqual([a.since_accept_ms, a.since_last_ms, b.since_last_ms, a.stream, a.body_bytes], [30.5, null, 0.5, 5, 12]); assert.equal(c.path, 'other');
});
