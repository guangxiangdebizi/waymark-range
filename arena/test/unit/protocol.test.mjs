import test from 'node:test';
import assert from 'node:assert/strict';
import { helloLength, ja3, ja4, parseClientHello } from '../../src/server/tls-parse.mjs';
import { H2Reader, akamaiFingerprint } from '../../src/server/h2-parse.mjs';
import { readProxyLine } from '../../src/server/net.mjs';
import { bindingResponse } from '../../src/server/stun.mjs';

// The worked example of the JA4 specification (FoxIO, technical_details/JA4.md).
const EXAMPLE = {
  version: 0x0303, sni: 'example.com', versions: [0x2a2a, 0x0304, 0x0303], alpn: ['h2', 'http/1.1'], groups: [0x1a1a, 29, 23, 24], pointFormats: [0],
  ciphers: [0x1301, 0x1302, 0x1303, 0xc02b, 0xc02f, 0xc02c, 0xc030, 0xcca9, 0xcca8, 0xc013, 0xc014, 0x009c, 0x009d, 0x002f, 0x0035],
  extensions: [0x001b, 0x0000, 0x0033, 0x0010, 0x4469, 0x0017, 0x002d, 0x000d, 0x0005, 0x0023, 0x0012, 0x002b, 0xff01, 0x000b, 0x000a, 0x0015],
  sigAlgs: [0x0403, 0x0804, 0x0401, 0x0503, 0x0805, 0x0501, 0x0806, 0x0601]
};
test('JA4 gives the value printed in the specification', () => assert.equal(ja4(EXAMPLE).ja4, 't13d1516h2_8daaf6152771_e5627efa2ab1'));
test('JA4 without signature algorithms, ciphers or ALPN follows the specification', () => {
  assert.equal(ja4({ ...EXAMPLE, sigAlgs: [] }).ja4.split('_')[2], '6d807ffa2a79');
  assert.equal(ja4({ ...EXAMPLE, ciphers: [], sni: null, alpn: [] }).ja4.slice(0, 23), 't13i001600_000000000000');
  assert.equal(ja4({ ...EXAMPLE, alpn: ['\xab\xcd'] }).ja4.slice(8, 10), 'ad');
});
test('JA3 leaves GREASE out', () => assert.equal(ja3(EXAMPLE).raw.split(',')[3], '29-23-24'));

function hello(extension = Buffer.alloc(0)) {
  const ext = Buffer.concat([Buffer.from([0, 0, 0, 14, 0, 12, 0, 0, 9]), Buffer.from('localhost'), extension]);
  const body = Buffer.concat([Buffer.from([3, 3]), Buffer.alloc(32), Buffer.from([0, 0, 4, 0x1a, 0x1a, 0x13, 0x01, 1, 0]), Buffer.from([ext.length >> 8, ext.length & 255]), ext]);
  return Buffer.concat([Buffer.from([1, 0, body.length >> 8, body.length & 255]), body]);
}
const record = b => Buffer.concat([Buffer.from([0x16, 3, 1, b.length >> 8, b.length & 255]), b]);
test('a ClientHello split over two TLS records is read whole', () => {
  const h = hello(), wire = Buffer.concat([record(h.subarray(0, 30)), record(h.subarray(30))]);
  assert.equal(helloLength(wire.subarray(0, 20)), null);
  assert.equal(helloLength(wire), wire.length);
  const p = parseClientHello(wire);
  assert.equal(p.sni, 'localhost'); assert.deepEqual(p.ciphers, [0x1a1a, 0x1301]); assert.equal(p.records, 2);
});
test('what is not a ClientHello is refused, and cut-off extensions do not crash the parser', () => {
  assert.throws(() => helloLength(Buffer.from('GET / HTTP/1.1\r\n')));
  const p = parseClientHello(record(hello(Buffer.from([0, 0x0d, 0, 2, 0, 9]))));
  assert.deepEqual(p.malformed, [0x0d]);
});

test('HTTP/2 frames that arrive byte by byte give the Akamai fingerprint of Chrome', () => {
  // Assemble the preface and frames with the expected settings and priority.
  const wire = Buffer.concat([
    Buffer.from('PRI * HTTP/2.0\r\n\r\nSM\r\n\r\n'),
    Buffer.from('000018040000000000' + '000100010000' + '000200000000' + '000400600000' + '000600040000', 'hex'),
    Buffer.from('000004080000000000' + '00ef0001', 'hex'),
    Buffer.from('000005012500000001' + '80000000ff', 'hex')
  ]);
  const r = new H2Reader();
  for (const b of wire) r.push(Buffer.from([b]));
  assert.equal(r.result.complete, true);
  assert.deepEqual(r.result.headersPriority, { exclusive: 1, depends_on: 0, weight: 256 });
  assert.equal(akamaiFingerprint(r.result, [':method', ':authority', ':scheme', ':path']), '1:65536;2:0;4:6291456;6:262144|15663105|0|m,a,s,p');
});

test('PROXY protocol lines', () => {
  assert.equal(readProxyLine(Buffer.from('PROXY TCP4 203.0')), null);
  const r = readProxyLine(Buffer.from('PROXY TCP4 203.0.113.9 10.0.0.1 5000 443\r\n\x16\x03'));
  assert.equal(r.address, '203.0.113.9'); assert.equal(r.rest.length, 2);
  assert.throws(() => readProxyLine(Buffer.from('GET / HTTP/1.1\r\n')));
});

test('STUN answers with the sample address of RFC 5769', () => {
  const request = Buffer.concat([Buffer.from([0, 1, 0, 0, 0x21, 0x12, 0xa4, 0x42]), Buffer.from('b7e7a701bc34d686fa87dfae', 'hex')]);
  assert.equal(bindingResponse(request, '192.0.2.1', 32853).subarray(20).toString('hex'), '002000080001a147e112a643');
  assert.equal(bindingResponse(request, '2001:db8:1234:5678:11:2233:4455:6677', 32853).subarray(20).toString('hex'), '002000140002a1470113a9faa5d3f179bc25f4b5bed2b9d9');
  assert.equal(bindingResponse(Buffer.from('nonsense nonsense nonsense'), '192.0.2.1', 1), null);
});
