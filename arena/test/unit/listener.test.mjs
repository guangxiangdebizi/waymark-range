import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import tls from 'node:tls';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ArenaListener } from '../../src/server/net.mjs';
import { tlsObservations } from '../../src/server/tls-parse.mjs';

test('a real TLS connection behind PROXY protocol: address, ClientHello and header order over HTTP/1.1', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'arena-')), key = join(dir, 'k.pem'), cert = join(dir, 'c.pem');
  execFileSync('openssl', ['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:P-256', '-nodes', '-days', '1', '-subj', '/CN=localhost', '-keyout', key, '-out', cert], { stdio: 'ignore' });
  const seen = [], listener = new ArenaListener({ cert: readFileSync(cert), key: readFileSync(key), proxyProtocol: true, handle: req => { seen.push(req); req.respond(200, { 'content-type': 'text/plain' }, 'fine'); } });
  const port = await listener.listen(0, '127.0.0.1');
  try {
    const raw = net.connect(port, '127.0.0.1'); await new Promise(r => raw.once('connect', r));
    raw.write('PROXY TCP4 203.0.113.77 127.0.0.1 40000 443\r\n');
    const secure = tls.connect({ socket: raw, rejectUnauthorized: false, ALPNProtocols: ['http/1.1'], servername: 'localhost' });
    await new Promise((ok, no) => { secure.once('secureConnect', ok); secure.once('error', no); });
    secure.write('GET /x?y=1 HTTP/1.1\r\nHost: localhost\r\nX-Zed: 1\r\nAccept: */*\r\nConnection: close\r\n\r\n');
    let text = ''; for await (const c of secure) text += c;
    assert.match(text, /200 OK[\s\S]*fine/);
    const [req] = seen, values = Object.fromEntries(tlsObservations(req.conn));
    assert.equal(req.conn.address, '203.0.113.77'); assert.equal(req.path, '/x');
    assert.deepEqual(req.rawHeaders.filter((_, i) => i % 2 === 0), ['Host', 'X-Zed', 'Accept', 'Connection']);
    assert.match(values['tls.ja4'], /^t13d\d{4}h1_/); assert.equal(values['tls.negotiated'].alpn, 'http/1.1'); assert.equal(values['tls.grease'], false);
    // Without the PROXY line the connection is dropped, not taken at face value.
    await new Promise(r => { const s = tls.connect({ port, host: '127.0.0.1', rejectUnauthorized: false }); s.once('error', r); s.once('close', r); });
    assert.equal(seen.length, 1);
  } finally { await listener.close(); }
});
