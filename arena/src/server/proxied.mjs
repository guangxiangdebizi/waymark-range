// The listener for a site behind nginx, where port 443 is shared with other sites. nginx terminates TLS and reports what
// it saw in X-Range-* headers (deploy/nginx-range.conf). It sets every one of them itself, so a visitor cannot forge
// them, and we listen on loopback only. What cannot be seen from here is left out, never filled in: no JA3/JA4, no
// HTTP/2 frames.
import http from 'node:http';
import net from 'node:net';
import { randomBytes } from 'node:crypto';
import { dispatch } from './net.mjs';

const PREFIX = 'x-range-';
const MAX_CONNECTIONS_KNOWN = 5000;
/** Added or changed by nginx on the way: not the visitor's. */
const HOP = new Set(['connection', 'host']);

export class ProxiedListener {
  constructor({ handle, maxConnections = 500, limits = null, timeouts, log = () => {} }) {
    this.handle = handle; this.log = log; this.known = new Map(); this.limits = limits; this.timeouts = timeouts;
    this.server = http.createServer({ requestTimeout: 30_000, headersTimeout: 15_000 }, (req, res) => this.#on(req, res));
    this.server.maxConnections = maxConnections;
  }
  listen(port, host) { return new Promise((ok, fail) => { this.server.once('error', fail); this.server.listen(port, host, () => { this.server.off('error', fail); ok(this.server.address().port); }); }); }
  setCertificate() {}
  close() { this.server.closeAllConnections(); return new Promise(ok => this.server.close(() => ok())); }

  /** One visitor connection, as nginx numbers them; many requests come in on different connections of ours. */
  #connection(h) {
    // Only for finding the connection again. What is written down is a random id: this one holds the full address.
    const id = `${h[`${PREFIX}conn`]}@${h[`${PREFIX}addr`]}`;
    let conn = this.known.get(id);
    if (!conn) {
      const edge = Object.fromEntries(['protocol', 'cipher', 'ciphers', 'curve', 'curves', 'alpn', 'reused', 'rtt'].map(k => [k, h[`${PREFIX}${k}`] || null]));
      this.known.set(id, conn = { id: randomBytes(4).toString('hex'), address: net.isIP(h[`${PREFIX}addr`] ?? '') ? h[`${PREFIX}addr`] : '', requests: 0, acceptedAt: performance.now(), edge });
      if (this.known.size > MAX_CONNECTIONS_KNOWN) this.known.delete(this.known.keys().next().value);
    }
    return conn;
  }

  #on(req, res) {
    if (!req.headers[`${PREFIX}conn`]) { res.writeHead(400); res.end('no proxy headers'); return; }
    const conn = this.#connection(req.headers), rawHeaders = [], headers = {};
    for (let i = 0; i < req.rawHeaders.length; i += 2) {
      const name = req.rawHeaders[i].toLowerCase();
      if (!name.startsWith(PREFIX) && !HOP.has(name)) rawHeaders.push(req.rawHeaders[i], req.rawHeaders[i + 1]);
    }
    for (const [k, v] of Object.entries(req.headers)) if (!k.startsWith(PREFIX) && !HOP.has(k)) headers[k] = v;
    dispatch(this, {
      version: String(req.headers[`${PREFIX}http`] ?? '').replace(/^HTTP\//, '').replace(/\.0$/, '') || req.httpVersion, method: req.method, url: req.url, headers, rawHeaders, conn, stream: req, priority: () => null,
      respond: (status, out, body) => { if (res.headersSent) return; res.writeHead(status, out); res.end(req.method === 'HEAD' ? undefined : body); }
    });
  }
}

const list = text => (text ? text.split(':') : []);
/** What nginx knows of the handshake. The names differ from tls-parse.mjs because the values do. */
export function edgeObservations({ edge }) {
  return [
    ['tls.edge.negotiated', { protocol: edge.protocol, cipher: edge.cipher, curve: edge.curve, alpn: edge.alpn }],
    ['tls.edge.ciphers', list(edge.ciphers)], ['tls.edge.curves', list(edge.curves)],
    ['tls.edge.resumed', edge.reused === 'r'], ['tls.edge.rtt_ms', edge.rtt ? Number(edge.rtt) / 1000 : null]
  ];
}
