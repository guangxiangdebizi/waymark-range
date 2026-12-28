import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { ProxiedListener, edgeObservations } from '../../src/server/proxied.mjs';
import { headerObservations } from '../../src/server/ingest.mjs';
import { buildInvite } from '../../src/server/invites.mjs';

const EDGE = { 'X-Range-Conn': '41', 'X-Range-Addr': '203.0.113.77', 'X-Range-Http': 'HTTP/2.0', 'X-Range-Protocol': 'TLSv1.3', 'X-Range-Cipher': 'TLS_AES_128_GCM_SHA256', 'X-Range-Ciphers': '0x1a1a:TLS_AES_128_GCM_SHA256', 'X-Range-Curves': 'X25519:prime256v1', 'X-Range-Alpn': 'h2', 'X-Range-Reused': '.', 'X-Range-Rtt': '182500' };
const ask = (port, headers) => new Promise((ok, fail) => http.get({ port, host: '127.0.0.1', path: '/x?y=1', headers, agent: false }, res => { let t = ''; res.on('data', c => t += c); res.on('end', () => ok({ status: res.statusCode, text: t })); }).once('error', fail));

test('behind nginx: the visitor is what nginx reports, and none of its headers reach the data', async () => {
  const seen = [], listener = new ProxiedListener({ handle: req => { seen.push(req); req.respond(200, {}, 'fine'); } });
  const port = await listener.listen(0, '127.0.0.1');
  try {
    assert.equal((await ask(port, { ...EDGE, 'sec-ch-ua': '"Chromium";v="159"', accept: '*/*' })).text, 'fine');
    await ask(port, { ...EDGE, accept: '*/*' });
    await ask(port, { ...EDGE, 'X-Range-Conn': '42', accept: '*/*' });
    assert.equal(seen[0].conn, seen[1].conn); assert.notEqual(seen[0].conn, seen[2].conn);
    assert.equal(seen[0].conn.address, '203.0.113.77'); assert.equal(seen[0].path, '/x'); assert.equal(seen[0].version, '2');
    const rows = headerObservations(seen[0], 'main');
    assert.deepEqual(rows.find(r => r.name === 'headers.order').value, ['sec-ch-ua', 'accept']);
    assert.ok(!JSON.stringify(rows).includes('203.0.113')); assert.ok(!JSON.stringify(rows).toLowerCase().includes('x-range'));
    const tls = Object.fromEntries(edgeObservations(seen[0].conn));
    assert.deepEqual(tls['tls.edge.negotiated'], { protocol: 'TLSv1.3', cipher: 'TLS_AES_128_GCM_SHA256', curve: null, alpn: 'h2' });
    assert.deepEqual(tls['tls.edge.curves'], ['X25519', 'prime256v1']); assert.equal(tls['tls.edge.rtt_ms'], 182.5); assert.equal(tls['tls.edge.resumed'], false);
    assert.equal(tls['tls.ja4'], undefined);
  } finally { await listener.close(); }
});

test('a request that did not come through nginx is refused', async () => {
  const listener = new ProxiedListener({ handle: () => assert.fail('must not be handled') }), port = await listener.listen(0, '127.0.0.1');
  try { assert.equal((await ask(port, { accept: '*/*' })).status, 400); } finally { await listener.close(); }
});

test('an invite names the computer as machine_id', () => {
  assert.deepEqual(buildInvite({ type: 'agent', tool: 'waymark', config: '{"persona":true}', machine: 'm_demo' }).actor.config, { persona: true, machine_id: 'm_demo' });
  assert.throws(() => buildInvite({ type: 'human', machine: 'my laptop' }), /--machine/);
});
