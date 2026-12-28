// The direct entry. It terminates TLS itself so that the raw ClientHello and the raw HTTP/2 frames can be read.
//
//   SYN helper -> TCP socket -> read ClientHello, put it back -> tls.Server -> (h2) Tap -> http2 session
//                                                                          -> (h1) http.Server
//
// Nothing here writes to disk. What a connection looked like stays in memory until a request on it carries a
// consented session; a visitor without one leaves no record.
//
// Every stage has a deadline of its own, because connections are handed on by hand and Node's own timers for HTTP/1 only
// run for servers that listen themselves.
import net from 'node:net';
import tls from 'node:tls';
import http from 'node:http';
import http2 from 'node:http2';
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { Duplex } from 'node:stream';
import { randomBytes } from 'node:crypto';
import { parseClientHello, helloLength } from './tls-parse.mjs';
import { H2Reader } from './h2-parse.mjs';
import { handshakeRtt, parseSyn } from './syn.mjs';
import { AddressLimits, Budget } from './limits.mjs';

const HELLO_MAX = 64 * 1024;
const BODY_MAX = 1024 * 1024;
const TIMEOUTS = { hello: 10_000, handshake: 15_000, head: 20_000, body: 25_000, h2Idle: 120_000, stream: 60_000 };
/** Request bodies in memory at once, over both entries. */
export const bodies = new Budget(48 * 1024 * 1024);

/** Passes bytes through both ways and shows the client's plaintext to `onBytes`. */
class Tap extends Duplex {
  constructor(socket, onBytes) {
    super({ allowHalfOpen: true });
    this.socket = socket;
    socket.on('data', chunk => { onBytes(chunk); if (!this.push(chunk)) socket.pause(); });
    socket.on('end', () => this.push(null));
    socket.on('error', err => this.destroy(err));
    socket.on('close', () => this.destroy());
  }
  _read() { this.socket.resume(); }
  _write(chunk, _enc, cb) { this.socket.write(chunk, cb); }
  _final(cb) { this.socket.end(cb); }
  _destroy(err, cb) { this.socket.destroy(); cb(err); }
}

/** PROXY protocol v1: "PROXY TCP4 <src> <dst> <sport> <dport>\r\n". Returns null until the line is complete. */
export function readProxyLine(buf) {
  const end = buf.indexOf('\r\n');
  if (end < 0) { if (buf.length > 107) throw new Error('PROXY line too long'); return null; }
  const parts = buf.subarray(0, end).toString('latin1').split(' ');
  if (parts[0] !== 'PROXY') throw new Error('PROXY line expected');
  return { address: parts[1] === 'UNKNOWN' ? undefined : parts[2], rest: buf.subarray(end + 2) };
}

export class ArenaListener {
  /** `handle(req)`: req = {method, path, query, headers, rawHeaders, conn, priority(), readBody(), respond(status, headers, body)} */
  constructor({ cert, key, handle, proxyProtocol = false, maxConnections = 500, limits = new AddressLimits(), syn = false, python = 'python3', timeouts = {}, log = () => {} }) {
    this.handle = handle; this.log = log; this.proxyProtocol = proxyProtocol; this.limits = limits; this.maxConnections = maxConnections;
    this.wantSyn = syn && process.platform === 'linux'; this.python = python; this.timeouts = { ...TIMEOUTS, ...timeouts };
    this.sockets = new Set();
    this.h1 = http.createServer({ keepAliveTimeout: 30_000 }, (req, res) => this.#onH1(req, res));
    this.h1.maxRequestsPerSocket = 1000;
    this.h1.on('upgrade', (req, socket) => this.#onUpgrade(req, socket));
    this.tls = tls.createServer({ cert, key, ALPNProtocols: ['h2', 'http/1.1'], handshakeTimeout: this.timeouts.handshake }, socket => this.#onSecure(socket));
    this.tls.on('tlsClientError', (_err, socket) => socket.destroy());
    this.tcp = net.createServer(socket => this.#onTcp(socket));
  }

  /** Whether the SYN packet of each connection is being read. */
  get readsSyn() { return Boolean(this.helper); }

  async listen(port, host) {
    if (this.wantSyn) { const at = await this.#listenThroughHelper(port, host); if (at) return at; }
    return this.#listenHere(port, host);
  }
  #listenHere(port, host) { return new Promise((ok, fail) => { this.tcp.once('error', fail); this.tcp.listen(port, host, () => { this.tcp.off('error', fail); ok(this.tcp.address().port); }); }); }

  /** Resolves to the port, or to null when the helper cannot run here; then the site listens itself, without SYN data. */
  #listenThroughHelper(port, host) {
    return new Promise(ok => {
      const child = spawn(this.python, ['-I', join(import.meta.dirname, 'syn-accept.py'), host, String(port)], { stdio: ['ignore', 'ignore', 'pipe', 'ipc'] });
      let settled = false, words = '', at = port;
      const give = (value, why) => { if (settled) return; settled = true; clearTimeout(timer); if (!value) { this.log(`TCP SYN data is off: ${why}`); child.kill(); } ok(value); };
      const timer = setTimeout(() => give(null, 'the helper did not answer'), 5000);
      child.stderr.on('data', d => { words = (words + d).slice(-400); });
      child.on('error', err => give(null, err.message));
      child.on('message', (m, handle) => {
        if (handle) { this.#onTcp(new net.Socket({ handle, readable: true, writable: true }), m); return; }
        if (m?.cmd === 'arena-listening') { this.helper = child; at = m.port; give(m.port); } else if (m?.cmd === 'arena-failed') give(null, m.error);
      });
      child.on('exit', () => {
        give(null, words.trim() || 'the helper ended');
        if (this.helper !== child || this.closing) return;
        // Better a site without SYN data than no site.
        this.helper = null; this.log('the SYN helper ended; listening without it');
        this.#listenHere(at, host).catch(err => this.log('cannot listen again:', err.message));
      });
    });
  }

  setCertificate(cert, key) { this.tls.setSecureContext({ cert, key }); }

  async close() {
    this.closing = true;
    if (this.helper) { const gone = new Promise(r => this.helper.once('exit', r)); this.helper.kill(); await gone; }
    for (const s of this.sockets) s.destroy();
    if (this.tcp.listening) await new Promise(ok => this.tcp.close(() => ok()));
  }

  #onTcp(socket, first = {}) {
    if (this.sockets.size >= this.maxConnections) { socket.destroy(); return; }
    this.sockets.add(socket);
    socket.on('error', () => socket.destroy());
    socket.setNoDelay(true);
    socket.setKeepAlive(true, 30_000); // finds visitors that vanished without a word
    const conn = { id: randomBytes(4).toString('hex'), address: socket.remoteAddress ?? '', acceptedAt: performance.now(), helloReads: 0, requests: 0, socket };
    if (first.syn) conn.syn = parseSyn(Buffer.from(first.syn, 'hex'));
    if (first.info) conn.tcpRtt = handshakeRtt(Buffer.from(first.info, 'hex'));
    let seen = Buffer.alloc(0), needProxyLine = this.proxyProtocol, counted = null;
    const count = () => { if (!this.limits.open(conn.address)) return false; counted = conn.address; return true; };
    socket.on('close', () => { this.sockets.delete(socket); if (counted !== null) this.limits.close(counted); });
    if (!needProxyLine && !count()) { socket.destroy(); return; }
    const timer = setTimeout(() => socket.destroy(), this.timeouts.hello);
    const done = () => { clearTimeout(timer); socket.off('readable', onReadable); };
    const onReadable = () => {
      let chunk;
      while ((chunk = socket.read()) !== null) { seen = Buffer.concat([seen, chunk]); conn.helloReads++; }
      try {
        if (needProxyLine) {
          const line = readProxyLine(seen);
          if (!line) return;
          needProxyLine = false; seen = line.rest;
          if (line.address && net.isIP(line.address)) conn.address = line.address;
          conn.syn = null; conn.tcpRtt = null; // those are the proxy's own
          if (!count()) throw new Error('too many connections');
        }
        if (seen.length > HELLO_MAX) throw new Error('hello too long');
        const need = helloLength(seen);
        if (need === null || seen.length < need) return;
        conn.hello = parseClientHello(seen.subarray(0, need));
        conn.hello.reads = conn.helloReads; conn.hello.raw = Buffer.from(seen.subarray(0, need));
        conn.helloAt = performance.now();
      } catch { done(); socket.destroy(); return; }
      done();
      socket.unshift(seen);
      socket.arenaConn = conn;
      this.tls.emit('connection', socket);
    };
    socket.on('readable', onReadable);
    socket.on('close', done);
  }

  #onSecure(socket) {
    // _parent is the TCP socket this TLS socket wraps; Node has no public name for it.
    const conn = socket._parent?.arenaConn;
    if (!conn) { socket.destroy(); return; }
    socket.on('error', () => socket.destroy());
    conn.secureAt = performance.now();
    conn.negotiated = { protocol: socket.getProtocol(), cipher: socket.getCipher()?.standardName ?? null, alpn: socket.alpnProtocol || null, resumed: socket.isSessionReused() };
    if (socket.alpnProtocol !== 'h2') { socket.arenaConn = conn; this.#awaitHead(socket); this.h1.emit('connection', socket); return; }
    const reader = new H2Reader();
    conn.h2 = reader.result;
    const session = http2.performServerHandshake(new Tap(socket, chunk => reader.push(chunk)), { settings: { maxConcurrentStreams: 100 }, maxSessionMemory: 8, maxHeaderListPairs: 100, maxSessionInvalidFrames: 50, maxSessionRejectedStreams: 50 });
    session.setTimeout(this.timeouts.h2Idle, () => session.close());
    session.on('error', () => session.destroy());
    session.on('close', () => socket.destroy());
    // A client that never asks for anything holds its place for no longer than one that is slow.
    const idle = setTimeout(() => { if (!conn.requests) session.destroy(); }, this.timeouts.head);
    session.on('close', () => clearTimeout(idle));
    session.on('stream', (stream, headers, _flags, rawHeaders) => this.#onH2(conn, stream, headers, rawHeaders, session));
  }

  /** An HTTP/1 client gets this long for a complete request head, however slowly it sends. */
  #awaitHead(socket) { clearTimeout(socket.arenaHead); socket.arenaHead = setTimeout(() => socket.destroy(), this.timeouts.head); socket.once('close', () => clearTimeout(socket.arenaHead)); }

  #onH1(req, res) {
    const { socket } = req, conn = socket.arenaConn;
    clearTimeout(socket.arenaHead);
    res.setTimeout(this.timeouts.stream, () => socket.destroy());
    res.on('finish', () => { if (!socket.destroyed) this.#awaitHead(socket); });
    dispatch(this, {
      version: '1.1', method: req.method, url: req.url, headers: req.headers, rawHeaders: req.rawHeaders, conn, stream: req, priority: () => null,
      respond: (status, headers, body) => { if (res.headersSent) return; res.writeHead(status, headers); res.end(req.method === 'HEAD' ? undefined : body); }
    });
  }

  /** A WebSocket request is looked at like any other and then declined: its headers are what there is to learn. */
  #onUpgrade(req, socket) {
    const conn = socket.arenaConn;
    clearTimeout(socket.arenaHead);
    let answered = false;
    dispatch(this, {
      version: '1.1', method: req.method, url: req.url, headers: req.headers, rawHeaders: req.rawHeaders, conn, stream: req, priority: () => null,
      respond: status => { if (answered) return; answered = true; socket.end(`HTTP/1.1 ${status === 200 ? 403 : status} ${http.STATUS_CODES[status === 200 ? 403 : status]}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`); }
    });
  }

  #onH2(conn, stream, headers, rawHeaders, session) {
    stream.on('error', () => {});
    stream.setTimeout(this.timeouts.stream, () => stream.close());
    dispatch(this, {
      version: '2', method: headers[':method'], url: headers[':path'], headers, rawHeaders, conn, stream, priority: () => conn.h2 && { h2: conn.h2, id: stream.id },
      respond: (status, out, body) => {
        if (status === 429 && ++conn.refused > 200) { session.destroy(); return; }
        if (stream.destroyed || stream.headersSent) return;
        stream.respond({ ':status': status, ...out }); stream.end(headers[':method'] === 'HEAD' ? undefined : body);
      }
    });
  }
}

/** Gives one request to the site and answers for what it throws. */
export function dispatch(listener, { url, stream, respond, ...req }) {
  // The moment its frame came in, where that is known; else now.
  const known = req.priority(), at = known?.h2.streams.get(known.id)?.at ?? performance.now();
  let parsed;
  try { parsed = new URL(url, 'https://arena.invalid'); } catch { respond(400, {}, 'bad request'); return; }
  req.conn.refused ??= 0;
  if (listener.limits && !listener.limits.request(req.conn.address)) { stream.resume?.(); respond(429, { 'content-type': 'text/plain; charset=utf-8', 'retry-after': '2' }, 'too many requests'); return; }
  req.conn.requests++;
  const fault = (message, status) => Object.assign(new Error(message), { status });
  const readBody = () => new Promise((ok, fail) => {
    const parts = []; let size = 0, over = false;
    const end = (fn, value) => { if (over) return; over = true; clearTimeout(timer); bodies.give(size); fn(value); };
    // A whole deadline, not a pause between bytes: a body that drips keeps memory and a stream busy.
    const timer = setTimeout(() => { end(fail, fault('the request took too long', 408)); stream.pause(); }, listener.timeouts?.body ?? TIMEOUTS.body);
    stream.on('data', c => {
      if (over) return;
      if (!bodies.take(c.length)) { end(fail, fault('busy', 503)); stream.pause(); return; }
      size += c.length;
      if (size > BODY_MAX) { end(fail, fault('body too large', 413)); stream.pause(); } else parts.push(c);
    });
    stream.on('end', () => end(ok, Buffer.concat(parts)));
    stream.on('error', err => end(fail, err));
    stream.on('close', () => end(fail, fault('closed', 499)));
  });
  Promise.resolve().then(() => listener.handle({ ...req, at, path: parsed.pathname, query: parsed.searchParams, readBody, respond })).catch(err => {
    const status = err?.status ?? 500;
    if (status === 500) listener.log('request failed:', req.method, parsed.pathname.replace(/^\/([ik])\/[^/]+/, '/$1/[token]'), err?.stack ?? err);
    respond(status, { 'content-type': 'text/plain; charset=utf-8' }, status === 500 ? 'internal error' : String(err.message));
  });
}
