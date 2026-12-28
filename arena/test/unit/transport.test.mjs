// Below TLS: the SYN packet, QUIC Initial packets, HTTP/2 priorities.
import test from 'node:test';
import assert from 'node:assert/strict';
import { initialPair, linuxSyn } from './packets.mjs';
import { handshakeRtt, parseSyn, synObservations, synSignature } from '../../src/server/syn.mjs';
import { QuicProbe, assemble, clientKeys, openInitial, readFrames, transportParameters, versionNegotiation } from '../../src/server/quic.mjs';
import { H2Reader, requestPriority } from '../../src/server/h2-parse.mjs';

const syn = (ip, tcp) => parseSyn(Buffer.from(ip + tcp, 'hex'));
test('synthetic Linux SYN', () => {
  const s = parseSyn(linuxSyn);
  assert.equal(synSignature(s), '4:64:0:65495:65495,10:mss,sok,ts,nop,ws:df,id+:0');
  const o = Object.fromEntries(synObservations({ syn: s, tcpRtt: 0.014 }));
  assert.deepEqual(o['tcp.ttl'], { observed: 64, start: 64, hops: 0 }); assert.deepEqual(o['tcp.options'], [2, 4, 8, 1, 3]);
  assert.ok(!JSON.stringify(o).includes('11223344') && !JSON.stringify(o).includes('287454020'), 'the timestamp value is not told');
  assert.ok(!JSON.stringify(o).includes('203.0.113'));
});
test('SYN of Windows after nine hops, and one over IPv6', () => {
  // Windows 10/11: window 64240, mss 1460, scale 8, options mss nop ws nop nop sok.
  const w = syn('450000340a1b40007706' + '0000' + 'cb007109' + 'c6336401', 'c35001bb0a0b0c0d00000000' + '8002faf0' + '00000000' + '020405b40103030801010402');
  assert.equal(synSignature(w), '4:128:0:1460:64240,8:mss,nop,ws,nop,nop,sok:df,id+:0');
  assert.deepEqual(Object.fromEntries(synObservations({ syn: w }))['tcp.ttl'], { observed: 119, start: 128, hops: 9 });
  const six = syn('6005a3c2002006' + '39' + '20010db8000000000000000000000001' + '20010db8000000000000000000000002', 'c35001bb0a0b0c0d00000000' + '8002ffff' + '00000000' + '0204058c0103030801010402');
  assert.equal(synSignature(six), '6:64:0:1420:65535,8:mss,nop,ws,nop,nop,sok:flow:0');
});
test('what is not a SYN, or is cut or broken, does no harm', () => {
  assert.equal(parseSyn(Buffer.alloc(0)), null); assert.equal(parseSyn(Buffer.alloc(60)), null);
  assert.equal(syn('450000280a1b400040060000cb007109c6336401', 'c35001bb0a0b0c0d000000005012faf000000000'), null, 'a SYN-ACK');
  const broken = syn('4500002c0a1b400040060000cb007109c6336401', 'c35001bb0a0b0c0d000000006002faf000000000' + '02ff0101');
  assert.equal(broken.tcp.malformed, true); assert.match(synSignature(broken), /bad/);
  assert.equal(handshakeRtt(Buffer.alloc(10)), null); assert.deepEqual(synObservations({}), []);
});

// RFC 9001, appendix A.1 and A.2.
const DCID = Buffer.from('8394c8f03e515708', 'hex');
test('QUIC keys of RFC 9001, and of version 2 in RFC 9369', () => {
  const k = clientKeys(1, DCID); assert.equal(k.key.toString('hex'), '1f369613dd76d5467730efcbe3b1a22d'); assert.equal(k.iv.toString('hex'), 'fa044b2f42a3fd3b46fb255c'); assert.equal(k.hp.toString('hex'), '9f50449e04a0e810283a1e9933adedd2');
  assert.equal(clientKeys(0x6b3343cf, DCID).key.toString('hex'), '8b1a0bc121284290a29e0971b5cd045d');
});
const packets = initialPair(DCID);
test('two Initial packets give the ClientHello and transport parameters', () => {
  const got = [], sent = [], probe = new QuicProbe({ onHello: (a, o) => got.push([a, Object.fromEntries(o)]) });
  probe.socket = { send: (...a) => sent.push(a) };
  for (const d of packets) probe.receive(d, { address: '203.0.113.9', port: 5000 });
  assert.equal(got.length, 1); const [address, o] = got[0]; assert.equal(address, '203.0.113.9');
  assert.match(o['quic.ja4'], /^q13[di]\d{4}h3_[0-9a-f]{12}_[0-9a-f]{12}$/); assert.deepEqual(o['quic.alpn'], ['h3']);
  assert.equal(o['quic.initial'].version, 'v1'); assert.equal(o['quic.initial'].packets, 2); assert.deepEqual(o['quic.initial'].datagram_sizes, [1250, 1250]);
  assert.equal(o['quic.transport_parameters'].initial_max_data, 15728640); assert.equal(o['quic.transport_parameters'].max_idle_timeout, 30000);
  assert.ok(o['quic.transport_parameter_order'].includes('GREASE')); assert.deepEqual(o['quic.transport_parameters'].initial_source_connection_id, { length: 0 });
  assert.equal(sent.length, 1); assert.ok(sent[0][0].length < 60); assert.equal(sent[0][0].readUInt32BE(1), 0);
  probe.receive(packets[0], { address: '203.0.113.9', port: 5000 }); assert.equal(got.length, 1, 'once per attempt');
});
test('packets in the other order, damaged, short or foreign', () => {
  const run = list => { let n = 0; const sent = [], p = new QuicProbe({ onHello: () => n++ }); p.socket = { send: (...a) => sent.push(a) }; for (const d of list) p.receive(d, { address: '1', port: 1 }); return [n, sent.length]; };
  assert.deepEqual(run([...packets].reverse()), [1, 1]);
  const bad = Buffer.from(packets[0]); bad[600] ^= 1; assert.equal(openInitial(bad), null);
  assert.deepEqual(run([bad, Buffer.alloc(1250), packets[0].subarray(0, 600)]), [0, 0]);
  const other = Buffer.from(packets[0]); other.writeUInt32BE(0xff00001d, 1); assert.deepEqual(run([other]), [0, 0]);
  assert.equal(assemble([[5, Buffer.from('x')]]), null); assert.throws(() => readFrames(Buffer.from('06', 'hex')));
  assert.throws(() => transportParameters(Buffer.from('0110', 'hex')));
});
test('Version Negotiation answers with the connection ids turned round', () => {
  const v = versionNegotiation({ scid: Buffer.from('aabb', 'hex'), dcid: DCID }); assert.equal(v.subarray(1).toString('hex'), '00000000' + '02aabb' + '08' + DCID.toString('hex') + '1a2a3a4a');
});

test('HTTP/2: the priority of every request, without holding bodies', () => {
  const frame = (type, flags, stream, body) => { const h = Buffer.alloc(9); h.writeUIntBE(body.length, 0, 3); h[3] = type; h[4] = flags; h.writeUInt32BE(stream, 5); return Buffer.concat([h, body]); };
  const wire = Buffer.concat([Buffer.from('PRI * HTTP/2.0\r\n\r\nSM\r\n\r\n'), frame(4, 0, 0, Buffer.from('000100010000', 'hex')), frame(1, 0x25, 1, Buffer.from('80000000ff' + '82'.repeat(40), 'hex')), frame(0, 0, 1, Buffer.alloc(16000)), frame(1, 0x25, 3, Buffer.from('80000000db82', 'hex')), frame(16, 0, 0, Buffer.concat([Buffer.from('00000003', 'hex'), Buffer.from('u=1, i')])), frame(1, 0x5, 5, Buffer.from('82', 'hex'))]);
  for (const size of [1, 7, 1000, wire.length]) {
    const r = new H2Reader(); let most = 0;
    for (let i = 0; i < wire.length; i += size) { r.push(wire.subarray(i, i + size)); most = Math.max(most, r.buf.length); }
    assert.deepEqual(requestPriority(r.result, 1), { weight: 256, exclusive: 1, depends_on: 'root', update: null }, `in pieces of ${size}`);
    assert.deepEqual(requestPriority(r.result, 3), { weight: 220, exclusive: 1, depends_on: 'root', update: 'u=1, i' });
    assert.deepEqual(requestPriority(r.result, 5), { weight: null, exclusive: null, depends_on: null, update: null }); assert.equal(requestPriority(r.result, 9), null);
    assert.deepEqual(r.result.frames, ['SETTINGS', 'HEADERS']); assert.ok(most < 300, `held ${most} bytes`);
  }
});
