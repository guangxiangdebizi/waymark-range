// Stands in for nginx in the tests: ends TLS on a port of its own and hands requests on over loopback HTTP with the
// X-Range-* headers of deploy/nginx-range.conf.
import http2 from 'node:http2';
import http from 'node:http';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export async function startEdge({ dir, port, to }) {
  let serial = 0;
  const server = http2.createSecureServer({ cert: readFileSync(join(dir, 'tls', 'cert.pem')), key: readFileSync(join(dir, 'tls', 'key.pem')), allowHTTP1: true }, (req, res) => {
    const socket = req.stream?.session?.socket ?? req.socket, headers = {};
    socket.arenaSerial ??= ++serial;
    for (const [k, v] of Object.entries(req.headers)) if (!k.startsWith(':') && !k.startsWith('x-range-') && k !== 'connection' && k !== 'upgrade') headers[k] = v;
    const out = http.request({ host: '127.0.0.1', port: to, method: req.method, path: req.url, headers: { ...headers, host: req.headers[':authority'] ?? req.headers.host ?? '', 'X-Range-Conn': String(socket.arenaSerial), 'X-Range-Addr': socket.remoteAddress ?? '127.0.0.1', 'X-Range-Http': req.httpVersion === '2.0' ? 'HTTP/2.0' : 'HTTP/1.1', 'X-Range-Protocol': 'TLSv1.3', 'X-Range-Cipher': 'TLS_AES_128_GCM_SHA256', 'X-Range-Ciphers': 'TLS_AES_128_GCM_SHA256', 'X-Range-Curves': 'X25519', 'X-Range-Alpn': 'h2', 'X-Range-Reused': '.', 'X-Range-Rtt': '400' } }, back => {
      const h = { ...back.headers }; for (const k of ['connection', 'keep-alive', 'transfer-encoding']) delete h[k];
      res.writeHead(back.statusCode, h); back.pipe(res);
    });
    out.on('error', () => { if (!res.headersSent) res.writeHead(502); res.end(); });
    req.pipe(out);
  });
  const sockets = new Set(); server.on('secureConnection', s => { sockets.add(s); s.on('close', () => sockets.delete(s)); s.on('error', () => {}); });
  server.on('sessionError', () => {});
  await new Promise(r => server.listen(port, '127.0.0.1', r));
  return { stop: () => { for (const s of sockets) s.destroy(); return new Promise(r => server.close(r)); } };
}
