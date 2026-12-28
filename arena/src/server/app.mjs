// Routes. The rule that everything hangs on: rows are written only for a request that carries the cookie of a session,
// a session exists only after consent, and consent needs a valid invite. Everything else is answered and forgotten.
import { readFile } from 'node:fs/promises';
import { statSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { createSecureContext } from 'node:tls';
import { join, extname, resolve, sep } from 'node:path';
import { promisify } from 'node:util';
import { gunzip } from 'node:zlib';
import { ArenaListener } from './net.mjs';
import { ProxiedListener, edgeObservations } from './proxied.mjs';
import { tlsObservations } from './tls-parse.mjs';
import { h2Observations, requestPriority } from './h2-parse.mjs';
import { synObservations } from './syn.mjs';
import { QuicProbe } from './quic.mjs';
import { AddressLimits } from './limits.mjs';
import { plainIp } from './ip.mjs';
import { automationTraces, progress, standing } from './progress.mjs';
import { AsnTable, ipScope, truncateIp, zoneFitsCountry } from './ip.mjs';
import { startStun } from './stun.mjs';
import { Store, sha256 } from './store.mjs';
import { cleanPart, cleanSurface, isHash } from './parts.mjs';
import { CONTEXTS, cleanEvents, cleanFingerprints, cleanStream, contextOf, headerObservations, requestLabel, requestRow } from './ingest.mjs';
import { expired } from './invites.mjs';
import { grade, make, plan, search } from '../tasks/index.mjs';
import { CONSENT_VERSION, VERSION, agreedToRaw } from './config.mjs';
import { everything, rawSummary, summarize } from './summary.mjs';
import { pagesFor } from './pages.mjs';
import { texts, validLang, visitLang } from '../../i18n/index.mjs';

const pages = { en: pagesFor('en'), zh: pagesFor('zh') };
const invitePath = form => `/i/${form.token}${form.lang ? `?lang=${form.lang}` : ''}`;

const unpack = promisify(gunzip), UNPACKED_MAX = 8 * 1024 * 1024;
const PUBLIC = resolve(import.meta.dirname, '../../public');
const TYPES = { '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml' };
/** Sent as one file, so that no event falls between two of them. */
const MARK = /^[0-9a-f]{16}$/;
const BUNDLES = { '/record.js': ['/fp/exclusions.js', '/fp/columns.js', '/recorder.js', '/raw.js', '/fp/watch.js'] };
const COOKIE = 'arena_session';
/** How long a session that was started and never opened keeps its place on the link: two clicks at once are one start. */
const ENTER_MS = 20_000;
const HINTS = 'Sec-CH-UA-Full-Version-List, Sec-CH-UA-Platform-Version, Sec-CH-UA-Arch, Sec-CH-UA-Bitness, Sec-CH-UA-Model, Sec-CH-UA-WoW64, Sec-CH-UA-Form-Factors, Sec-CH-Device-Memory, Sec-CH-DPR, Sec-CH-Viewport-Width, Sec-CH-Prefers-Color-Scheme, Device-Memory, Downlink, RTT, ECT';

/** How long after our answer a QUIC packet from the same address is taken to come from that session. */
const OFFER_MS = 60_000;
/** What is only taken from sessions that agreed to the raw record. */
const RAW_PATHS = new Set(['/c/stream', '/c/known', '/c/parts', '/c/surface']);
const RAW_NAMES = new Set(['tls.hello_raw', 'http2.raw', 'tcp.syn_raw', 'tcp.port_range', 'quic.hello_raw']);
/** All that the test frame of the other origin needs. */
const FRAME_FILES = new Set(['/s/fp/env.js', '/s/fp/exclusions.js', '/s/fp/surface.js', '/s/fp/frame.js']);
/** Connections described per session; a browser uses fewer than ten. */
const CONNECTIONS_MAX = 24;

export class ArenaApp {
  constructor(config, log = (...a) => console.log(new Date().toISOString(), ...a)) {
    this.config = config; this.log = log; this.store = new Store(config.dataDir, { maxBytes: config.dataMaxBytes, minFree: config.diskFreeMinBytes });
    this.limits = new AddressLimits(config.limits);
    this.entries = {}; // those that are running
    this.offers = new Map(); // address -> sessions that were told of our UDP port a moment ago
    this.frameKeys = new Map(); // one-time key of a cross-origin frame -> session
  }

  async start() {
    const c = this.config;
    await this.store.init();
    if (c.entries.proxied && !['127.0.0.1', '::1'].includes(c.entries.proxied.host)) throw new Error('ARENA_BEHIND_PROXY needs ARENA_HOST=127.0.0.1: the headers of the proxy must not come from anyone else');
    this.asn = c.asnDb ? await AsnTable.load(c.asnDb) : null;
    if (c.entries.proxied) await this.open(c.entries.proxied, o => new ProxiedListener(o));
    if (c.entries.direct) await this.startDirect().catch(err => { if (!c.entries.proxied) throw err; this.log('the direct entry is off, the proxied one is running:', err.message); });
    const first = c.entries.direct ?? c.entries.proxied;
    if (c.stunPort) this.stun = await startStun(c.stunPort, first.host).catch(err => { this.log('STUN is off:', err.message); return null; });
    await this.sweep();
    this.timers = [setInterval(() => this.sweep().catch(e => this.log('retention sweep failed:', e.message)), 6 * 3600_000), setInterval(() => this.reloadCertificate(), 3600_000), setInterval(() => this.tidy(), 60_000)];
    const names = Object.values(this.entries).map(e => `${e.name} ${e.origin} (${e.host}:${e.port}, frame port ${e.framePort})`).join(' and ');
    this.log(`arena ${VERSION}: ${names}; SYN data ${this.entries.direct?.listener.readsSyn ? 'on' : 'off'}, QUIC ${this.quic ? `on UDP ${c.quicPort}` : 'off'}, STUN ${this.stun ? c.stunPort : 'off'}; data in ${this.store.dir}, kept ${c.retentionDays || 'without limit'} days`);
    return this;
  }

  async open(settings, make) {
    const entry = { ...settings }, common = { maxConnections: this.config.maxConnections, limits: this.limits, log: this.log };
    entry.listener = make({ ...common, handle: req => { req.entry = entry; return this.handle(req); } });
    // A second port is a second origin: its frame shows what a cross-origin iframe sees.
    entry.frameListener = make({ ...common, handle: req => { req.entry = entry; return this.handleFrame(req); } });
    await entry.listener.listen(entry.port, entry.host);
    try { await entry.frameListener.listen(entry.framePort, entry.host); } catch (err) { await entry.listener.close(); throw err; }
    this.entries[entry.name] = entry;
  }

  async certificate() {
    const { certFile, keyFile } = this.config;
    let pair;
    try { pair = { cert: await readFile(certFile), key: await readFile(keyFile) }; } catch (err) { throw new Error(err.code === 'ENOENT' ? `no certificate at ${certFile}; run "arena cert" or set ARENA_TLS_CERT and ARENA_TLS_KEY` : `cannot read the certificate: ${err.message}`); }
    createSecureContext(pair); // throws when the two do not belong together, as in the middle of a renewal
    return pair;
  }

  async startDirect() {
    const c = this.config, at = statSync(c.certFile, { throwIfNoEntry: false })?.mtimeMs, pair = await this.certificate();
    await this.open(c.entries.direct, o => new ArenaListener({ ...o, ...pair, proxyProtocol: c.proxyProtocol, syn: c.syn, python: c.python }));
    this.certTime = at;
    if (!c.quicPort) return;
    const quic = new QuicProbe({ limits: this.limits, onHello: (address, rows) => this.onQuic(address, rows) });
    try { await quic.listen(c.quicPort, c.entries.direct.host); this.quic = quic; } catch (err) { this.log('QUIC is off:', err.message); }
  }

  async stop() {
    for (const t of this.timers ?? []) clearInterval(t);
    this.stun?.close(); this.quic?.close();
    await Promise.all(Object.values(this.entries).flatMap(e => [e.listener.close(), e.frameListener.close()]));
    await Promise.all([...this.store.live.values()].map(e => e.queue));
  }

  /** Also at the start: a version that did not know the pool may have deleted sessions meanwhile. */
  async sweep() { const r = await this.store.purgeOlderThan(this.config.retentionDays); if (r.sessions) this.log(`retention: deleted ${r.sessions} sessions`); await this.store.parts.sweep(); }
  /** Forgets what is only held for a moment. */
  tidy() {
    const now = Date.now();
    this.limits.sweep(); this.store.evictIdle();
    for (const [k, list] of this.offers) { const left = list.filter(o => now - o.at < OFFER_MS); if (left.length) this.offers.set(k, left); else this.offers.delete(k); }
    for (const [k, f] of this.frameKeys) if (now - f.at > 60_000) this.frameKeys.delete(k);
  }

  /** Renewed certificates are picked up without a restart; a pair that does not fit leaves the old one in place. */
  async reloadCertificate() {
    if (!this.config.entries.direct) return;
    try {
      if (!this.entries.direct) { await this.startDirect(); this.log('the direct entry is running now'); return; }
      const at = statSync(this.config.certFile).mtimeMs;
      if (at === this.certTime) return;
      const { cert, key } = await this.certificate();
      this.entries.direct.listener.setCertificate(cert, key); this.entries.direct.frameListener.setCertificate(cert, key);
      this.certTime = at; this.log('certificate reloaded');
    } catch (err) { this.log('certificate not reloaded, the old one stays:', err.message); }
  }

  // ---- answers ----
  headers(req, extra = {}, { reach, wasm } = {}) {
    return {
      'x-robots-tag': 'noindex, nofollow, noarchive', 'referrer-policy': 'same-origin', 'x-content-type-options': 'nosniff', 'cache-control': 'no-store', 'strict-transport-security': 'max-age=86400',
      'content-security-policy': `default-src 'none'; script-src 'self'${wasm ? " 'wasm-unsafe-eval'" : ''}; style-src 'self'; img-src 'self' data:; connect-src 'self'${reach ? ` ${reach}` : ''}; font-src 'self'; media-src 'self'; worker-src 'self'; frame-src 'self' ${req.entry.frameOrigin}; form-action 'self'${Object.values(this.entries).filter(e => e !== req.entry).map(e => ` ${e.origin}`).join('')}; base-uri 'none'; frame-ancestors 'self'`,
      ...(req.offer ? { 'alt-svc': req.offer } : {}), ...extra
    };
  }
  html(req, status, body, extra, options) { if (req.base) body = body.replace(/(\s(?:href|action)=")\/(?!s\/|k\/|\/)/g, `$1${req.base}/`); req.respond(status, this.headers(req, { 'content-type': 'text/html; charset=utf-8', 'accept-ch': HINTS, ...extra }, options), body); }
  json(req, status, value) { req.respond(status, this.headers(req, { 'content-type': 'application/json; charset=utf-8' }), JSON.stringify(value)); }
  redirect(req, to, extra) { req.respond(303, this.headers(req, { location: `${req.base ?? ''}${to}`, ...extra }), ''); }

  async asset(req, name) {
    const files = (BUNDLES[name] ?? [name]).map(n => resolve(PUBLIC, `.${n}`)), [file] = files;
    if (!file.startsWith(PUBLIC + sep) || !TYPES[extname(file)]) return req.respond(404, this.headers(req), 'not found');
    const body = await Promise.all(files.map(f => readFile(f))).then(list => (list.length > 1 ? Buffer.concat(list.flatMap(b => [b, Buffer.from('\n')])) : list[0]), () => null);
    if (!body) return req.respond(404, this.headers(req), 'not found');
    req.respond(200, this.headers(req, { 'content-type': TYPES[extname(file)], ...(name === '/sw.js' ? { 'service-worker-allowed': '/' } : {}) }), body);
  }

  /** The entry a session should use: the one its link asks for, if that is running here. */
  wanted(row, here) {
    const name = row.entry_wanted === 'proxied' ? 'proxied' : row.entry_wanted ? 'direct' : here;
    return this.entries[name] ? name : here;
  }
  /** Sends a visitor to the direct entry if it can be reached from there, and lets them stay here if not. */
  routePage(req, key, path) {
    const to = this.entries.direct;
    this.html(req, 200, pages[req.lang].route({ ping: `${to.origin}/ping`, to: `${to.origin}/k/${key}${path}`, here: `/k/${key}/entry` }), {}, { reach: to.origin });
  }

  cookie(req) { for (const part of String(req.headers.cookie ?? '').split(';')) { const [k, v] = part.trim().split('='); if (k === COOKIE) return v; } return null; }
  /** The mark an earlier visit has left (public/fp/marks.js), as its cookie says it. */
  mark(req) {
    const given = String(req.headers.cookie ?? '').split(';').map(c => c.trim()).find(c => c.startsWith('arena-mark='));
    try { const text = decodeURIComponent(given.slice(11)), { id } = JSON.parse(text); return MARK.test(id) && text.length < 300 ? { id, text } : null; } catch { return null; }
  }
  keepDays() { return Math.min(this.config.retentionDays || 365, 365); }
  /** The data that belongs to this browser's mark is no longer here: the mark has to go as well. */
  async orphaned(req) { const mark = this.mark(req); return Boolean(mark) && !(await this.store.listSessions()).some(s => s.mark === mark.id); }
  /** Posts from other sites are refused. */
  assertSameSite(req) {
    const site = req.headers['sec-fetch-site'], origin = req.headers.origin;
    if ((site && site !== 'same-origin') || (origin && origin !== 'null' && origin !== req.entry.origin)) throw Object.assign(new Error('cross-site request refused'), { status: 403 });
  }
  async readForm(req) {
    const form = Object.fromEntries(new URLSearchParams((await req.readBody()).toString('utf8')));
    if (form.lang !== undefined) {
      if (!validLang(form.lang)) return null;
      req.lang = form.lang;
    }
    return form;
  }
  /** Large bodies come packed; what comes out of a small one is limited as well. */
  async readJson(req) {
    const body = await req.readBody();
    try { return JSON.parse((req.headers['content-type'] === 'application/gzip' ? await unpack(body, { maxOutputLength: UNPACKED_MAX }) : body).toString('utf8')); } catch { throw Object.assign(new Error('bad JSON'), { status: 400 }); }
  }

  // ---- what the server sees by itself ----
  observe(entry, req, { context = contextOf(req), realm } = {}) {
    entry.seen ??= new Set(); entry.connections ??= new Set();
    const t_ms = Math.max(0, Date.now() - Date.parse(entry.row.started_at)), rows = [], conn = req.conn;
    // Which entry a row came from only needs saying in a session that changed over.
    const more = { ...(realm ? { realm } : {}), ...(entry.row.entry_changed ? { entry: req.entry.name } : {}) };
    // The bytes themselves, and a line for every request, belong to consent version 4.
    const agreed = agreedToRaw(entry.row), kept = ([name]) => agreed || !RAW_NAMES.has(name);
    if (agreed) { void this.store.append(entry, 'requests', [{ t_ms, ...requestRow(req, context, realm, entry.orders ??= new Set()), ...(entry.row.entry_changed ? { entry: req.entry.name } : {}) }], this.config.sessionMaxBytes); conn.lastAt = req.at; }
    const add = (row, once) => { const key = sha256(JSON.stringify(once)); if (entry.seen.has(key) || entry.seen.size > 5000) return; entry.seen.add(key); rows.push({ ...row, t_ms, ...more }); };
    for (const o of headerObservations(req, context)) add({ ...o, connection: conn.id }, [o.context, o.name, o.value, o.request, realm]);
    const asked = req.priority(), priority = asked && requestPriority(asked.h2, asked.id);
    if (priority) { const request = requestLabel(req); add({ source: 'http', category: 'other', name: 'http2.request_priority', value: priority, context, request, connection: conn.id }, [context, request, priority]); }
    if (!entry.connections.has(conn.id) && entry.connections.size < CONNECTIONS_MAX) {
      // The first connection is the page's. Later ones belong to whoever asked first on them: workers, frames, sockets.
      const where = entry.connections.size ? context : 'main';
      entry.connections.add(conn.id);
      const about = { context: where, t_ms, connection: conn.id, ...more, request: requestLabel(req) };
      for (const [name, value] of (conn.hello ? tlsObservations(conn) : conn.edge ? edgeObservations(conn) : []).filter(kept)) rows.push({ source: 'tls', category: 'tls', name, value, ...about });
      for (const [name, value] of synObservations(conn).filter(kept)) rows.push({ source: 'tls', category: 'other', name, value, ...about });
      if (conn.h2) for (const [name, value] of h2Observations(conn.h2, req.rawHeaders).filter(kept)) rows.push({ source: 'http', category: 'other', name, value, ...about });
      const network = this.asn?.lookup(conn.address) ?? null;
      entry.country = network?.country ?? null;
      for (const [name, value] of [['ip.prefix', truncateIp(conn.address)], ['ip.scope', ipScope(conn.address)], ['ip.asn', network?.asn ?? null], ['ip.as_name', network?.name ?? null], ['ip.country', network?.country ?? null]]) add({ source: 'http', category: 'other', name, value, context: 'main' }, [name, value]);
    }
    return this.store.append(entry, 'fingerprints', rows, this.config.sessionMaxBytes);
  }

  /** Tells a browser of our UDP port, so that it shows its QUIC side, and remembers for a minute whom we told. */
  offerQuic(entry, req) {
    if (!this.quic || req.entry.name !== 'direct' || entry.quic || entry.row.quic_seen) return;
    req.offer = `h3=":${this.config.quicPort}"; ma=600`;
    const address = plainIp(req.conn.address), list = (this.offers.get(address) ?? []).filter(o => o.entry !== entry && Date.now() - o.at < OFFER_MS);
    this.offers.set(address, [...list, { entry, at: Date.now() }]);
  }
  /** A QUIC packet carries no session. It is kept only when exactly one session at that address can have sent it. */
  onQuic(address, observations) {
    const list = (this.offers.get(plainIp(address)) ?? []).filter(o => Date.now() - o.at < OFFER_MS);
    if (list.length !== 1) return;
    const { entry } = list[0], t_ms = Math.max(0, Date.now() - Date.parse(entry.row.started_at)), connection = randomBytes(4).toString('hex');
    if (entry.quic) return;
    entry.quic = true;
    void this.store.append(entry, 'fingerprints', observations.filter(([name]) => agreedToRaw(entry.row) || !RAW_NAMES.has(name)).map(([name, value]) => ({ source: 'tls', category: 'tls', name, value, context: 'main', t_ms, connection, request: 'QUIC' })), this.config.sessionMaxBytes)
      .then(saved => saved && this.store.updateSession(entry, { quic_seen: true })).catch(err => this.log('QUIC data not saved:', err.message));
  }

  // ---- routing ----
  async handleFrame(req) {
    if (req.path === '/frame') {
      // On another site this frame has no cookie. The page that made it names the session with a key that works once.
      const key = req.query.get('k'), known = key && this.frameKeys.get(key);
      if (known && this.store.live.get(known.entry.row.session_id) === known.entry && known.entry.row.entry === req.entry.name) { this.frameKeys.delete(key); await this.observe(known.entry, req, { context: 'iframe', realm: 'cross-origin' }); }
      return req.respond(200, { 'content-type': 'text/html; charset=utf-8', 'x-robots-tag': 'noindex', 'cache-control': 'no-store', 'content-security-policy': `default-src 'none'; script-src 'self'; frame-ancestors ${req.entry.origin}` }, pages[visitLang(known?.entry.row)].framePage(req.entry.origin));
    }
    if (FRAME_FILES.has(req.path)) return this.asset(req, req.path.slice(2));
    req.respond(404, {}, 'not found');
  }

  async handle(req) {
    // Some browsers inside apps keep no cookies. There the key of the session stands in the address, in front of every path.
    const keyed = /^\/k\/(s_[0-9a-f]{16}\.[\w-]{32})(\/.*)$/.exec(req.path), key = keyed?.[1];
    if (keyed) { req.path = keyed[2]; req.base = `/k/${key}`; }
    const { path, method } = req;
    if (method !== 'GET' && method !== 'HEAD' && method !== 'POST') return req.respond(405, this.headers(req), 'method not allowed');
    if (method === 'POST') this.assertSameSite(req);
    if (path === '/robots.txt') return req.respond(200, this.headers(req, { 'content-type': 'text/plain' }), 'User-agent: *\nDisallow: /\n');
    if (path === '/favicon.ico') return req.respond(204, this.headers(req), '');

    // Asked by routePage from the other entry, before the visitor is sent over here. Nothing is recorded.
    if (path === '/ping') return req.respond(204, this.headers(req, this.entries.proxied ? { 'access-control-allow-origin': this.entries.proxied.origin } : {}), '');

    const given = key ?? this.cookie(req), entry = await this.store.sessionByCookie(given), here = req.entry.name;
    req.key = entry ? given : null;
    req.lang = visitLang(entry?.row);
    if (method === 'GET' && path.startsWith('/i/')) {
      const lang = req.query.get('lang') ?? req.lang;
      if (!validLang(lang)) return this.html(req, 400, pages[req.lang].problem('language'));
      req.lang = lang;
      return this.invitePage(req, path.slice(3), entry);
    }
    if (method === 'POST' && path === '/consent') return this.consent(req);
    if (key && method === 'GET' && path === '/enter') {
      // The first page after consent: from here on by cookie where there is one, else by address.
      if (this.cookie(req) === key) req.base = '';
      if (!entry) return this.html(req, 403, pages[req.lang].problem('gone'));
      if (!entry.row.entry && this.wanted(entry.row, here) !== here) return this.changeEntry(req, given, '/enter');
      await this.settle(entry, here, { cookies: !req.base });
      return this.redirect(req, '/start');
    }
    if (method === 'POST' && path === '/withdraw') return this.withdraw(req, entry);
    if (entry && method === 'POST' && path === '/entry') { await this.settle(entry, here, { cookies: this.cookie(req) === given }); if (this.cookie(req) === given) req.base = ''; return this.redirect(req, '/start'); }
    // Sessions begun before 0.3 belong to the entry on which they go on.
    if (entry && !entry.row.entry) {
      // Not settled yet: the page that chooses the entry is still open, and its files are no reason to choose this one.
      if (entry.row.entered === false && this.wanted(entry.row, here) !== here) return path.startsWith('/s/') ? this.asset(req, path.slice(2)) : method === 'GET' ? this.changeEntry(req, given, '/enter') : this.json(req, 410, { error: 'this session uses the other entry' });
      await this.settle(entry, here, { cookies: !key });
    }
    // What a session shows is written through one entry only, so that the two never mix in it.
    if (entry && entry.row.entry !== here) {
      if (method === 'POST') return this.json(req, 410, { error: 'this session uses the other entry' });
      if (!['/withdraw', '/mine', '/mine/data', '/progress'].includes(path) && !path.startsWith('/s/')) return path.startsWith('/c/') ? this.json(req, 410, { error: 'this session uses the other entry' }) : this.changeEntry(req, given, path === '/' ? '/start' : path);
    } else if (entry) { this.offerQuic(entry, req); await this.observe(entry, req); if (path.startsWith('/c/probe/')) return this.probe(req, path.slice(9)); }
    if (method !== 'POST' && (path.startsWith('/s/') || path === '/sw.js')) return this.asset(req, path === '/sw.js' ? path : path.slice(2));
    if (!entry) {
      if (path.startsWith('/c/')) return this.json(req, 401, { error: 'no session' });
      if (path === '/') { const forget = await this.orphaned(req); return this.html(req, 200, pages[req.lang].landing(forget), forget ? { 'clear-site-data': '"cookies", "storage"' } : {}); }
      return this.html(req, 403, pages[req.lang].problem('required'));
    }
    if (method === 'POST') return this.post(req, entry);
    return this.get(req, entry);
  }

  /** Ties a session to the entry it goes on with. */
  settle(entry, here, extra = {}) {
    const { row } = entry;
    if (row.entry === here && row.entered !== false) return undefined;
    const changed = row.entry && row.entry !== here;
    if (changed) { entry.connections = new Set(); entry.seen = new Set(); }
    return this.store.updateSession(entry, { entry: here, entered: true, ...extra, ...(changed ? { entry_changed: true } : {}) });
  }
  changeEntry(req, key, path) {
    if (req.entry.name === 'proxied' && this.entries.direct) return this.routePage(req, key, path);
    const to = this.entries.proxied;
    return to ? req.respond(303, this.headers(req, { location: `${to.origin}/k/${key}${path}` }), '') : this.html(req, 404, pages[req.lang].problem('unavailable'));
  }

  /** Small answers to every kind of request a page can make; what counts is how the request looked. */
  probe(req, kind) {
    const answers = { image: ['image/svg+xml', '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>'], module: ['text/javascript; charset=utf-8', 'export {};'], stream: ['text/event-stream', 'data: 1\n\n'], xhr: ['text/plain; charset=utf-8', 'ok'] };
    if (answers[kind]) return req.respond(200, this.headers(req, { 'content-type': answers[kind][0] }), answers[kind][1]);
    req.respond(['beacon', 'font', 'video', 'prefetch'].includes(kind) ? 204 : 403, this.headers(req), '');
  }

  async invitePage(req, token, entry) {
    const invite = await this.store.inviteByToken(token);
    // The referrer must not carry the token to the next page.
    const extra = { 'referrer-policy': 'strict-origin' };
    if (!invite) return this.html(req, 404, pages[req.lang].problem('bad'), extra);
    const all = (await this.store.listSessions()).filter(s => s.invite_id === invite.invite_id || (invite.participant_id && s.participant_id === invite.participant_id));
    const used = all.filter(s => s.invite_id === invite.invite_id && this.counts(s)).length;
    const reason = expired(invite) ? texts[req.lang].expired : used >= invite.max_sessions ? (invite.shared ? texts[req.lang].capacity : texts[req.lang].used) : null;
    const mine = invite.shared && entry?.row.invite_id === invite.invite_id ? entry.row : null;
    const forget = !entry && await this.orphaned(req);
    // A returning participant may reopen their invitation in the other language.
    // Keep the original consent language and flag the switch for comparisons.
    if (entry?.row.invite_id === invite.invite_id && !finished(entry.row) && visitLang(entry.row) !== req.lang) {
      await this.store.updateSession(entry, { lang: req.lang, consent_lang: entry.row.consent_lang ?? 'zh', lang_changed: true });
    }
    this.html(req, 200, pages[req.lang].consent({ token, invite, count: this.tasksOf(invite, guessDevice(req)).length * invite.reps, participant: mine?.participant_id ?? invite.participant_id, resume: Boolean(mine) && !finished(mine), canStart: !reason, reason, hasData: !invite.shared && all.length > 0, retentionDays: this.config.retentionDays, forget }), { ...extra, ...(forget && !mine ? { 'clear-site-data': '"cookies", "storage"' } : {}) });
  }

  /** On a shared link: the session this browser already has from it. */
  async sameBrowser(req, invite) { const own = await this.store.sessionByCookie(this.cookie(req)); return own?.row.invite_id === invite.invite_id ? own.row : null; }
  tasksOf(invite, device) { return invite.tasks_auto && device !== 'desktop' && !invite.tasks.includes('gesture') ? [...invite.tasks, 'gesture'] : invite.tasks; }

  async consent(req) {
    const form = await this.readForm(req);
    if (!form) return this.html(req, 400, pages[req.lang].problem('language'));
    const invite = await this.store.inviteByToken(form.token ?? '');
    if (!invite || expired(invite)) return this.html(req, 403, pages[req.lang].problem('expired'));
    if (form.agree !== 'yes') return this.redirect(req, invitePath(form));
    this.starting ??= new Map(); // one at a time per invite, so that two clicks cannot pass the limit together
    const before = this.starting.get(invite.invite_id) ?? Promise.resolve();
    const work = before.then(() => this.createSession(req, form, invite));
    this.starting.set(invite.invite_id, work.catch(() => {}));
    return work;
  }

  /** A session whose first page never arrived does not use up the link. */
  counts(session) { return session.entered !== false || Date.now() - Date.parse(session.started_at) < ENTER_MS; }

  async createSession(req, form, invite) {
    const mine = (await this.store.listSessions()).filter(s => s.invite_id === invite.invite_id), used = mine.filter(s => this.counts(s)).length;
    if (used >= invite.max_sessions) return this.redirect(req, invitePath(form));
    for (const s of mine) if (!this.counts(s)) await this.store.removeSession(s.session_id);
    const room = await this.store.room();
    if (!room.ok) { this.log('no new sessions:', room.reason); return this.html(req, 503, pages[req.lang].problem('full')); }
    const now = Date.now(), epoch = Number(form.client_epoch), guessed = guessDevice(req), device = invite.device_class ?? guessed;
    // One link for many people: each browser is a participant of its own, and stays the same one when it comes again.
    const participant_id = invite.participant_id ?? (await this.sameBrowser(req, invite))?.participant_id ?? `p_${randomBytes(4).toString('hex')}`;
    const { cookie } = await this.store.createSession({
      run_id: invite.run_id, participant_id, started_at: new Date(now).toISOString(), lang: req.lang, consent_lang: req.lang, consent_version: CONSENT_VERSION, ...(form.generate === 'yes' ? { consent_generate: true } : {}), actor: invite.actor,
      device_class: device, network_note: invite.network_note, device_class_source: invite.device_class ? 'invite' : 'user-agent', invite_id: invite.invite_id, run_seed: invite.seed, tasks: this.tasksOf(invite, device), reps: invite.reps, ...(invite.shared ? { shared_link: true } : {}), ...(invite.entry ? { entry_wanted: invite.entry } : {}),
      // Zero of t_ms, on the visitor's own clock; the server's clock when the page had no script.
      client_epoch_ms: Number.isFinite(epoch) && epoch > 1e12 && epoch < 1e13 ? epoch : now, arena_version: VERSION, fingerprint_done: false, entered: false
    });
    this.redirect(req, `/k/${cookie}/enter`, { 'set-cookie': `${COOKIE}=${cookie}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=86400` });
  }

  async withdraw(req, entry) {
    const form = await this.readForm(req);
    if (!form) return this.html(req, 400, pages[req.lang].problem('language'));
    const invite = form.token ? await this.store.inviteByToken(form.token) : null;
    // The link names the person, unless it is a shared one: then only the browser or the personal address does.
    const participant = form.token && !invite?.shared ? invite?.participant_id : entry?.row.participant_id;
    if (!participant) return this.html(req, 403, pages[req.lang].problem('nothing'));
    if (form.sure !== 'yes') return this.redirect(req, form.token ? invitePath(form) : '/withdraw');
    const done = await this.store.deleteParticipant(participant, 'withdrawn');
    this.log(`withdrawal: deleted ${done.sessions} sessions`);
    this.html(req, 200, pages[req.lang].withdrawn(done.sessions, Boolean(entry?.row.shared_link)), { 'set-cookie': `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`, 'clear-site-data': '"cookies", "storage"' });
  }

  collectData(req, entry, page, task_id = null) {
    const { row } = entry, raw = agreedToRaw(row), surface = raw && (!row.fingerprint_done || (page === '/start' && !row.surface_done));
    let frame_key = null;
    if (!row.fingerprint_done || surface) { frame_key = randomBytes(12).toString('hex'); this.frameKeys.set(frame_key, { entry, at: Date.now() }); if (this.frameKeys.size > 2000) this.frameKeys.delete(this.frameKeys.keys().next().value); }
    return { session: row.session_id, epoch: row.client_epoch_ms, base: req.base ?? '', page, task_id, fingerprint: !row.fingerprint_done, raw, surface, frame_origin: req.entry.frameOrigin, frame_key, quic: Boolean(req.offer), keep_days: this.keepDays(), stun: this.stun ? `stun:${new URL(req.entry.origin).hostname}:${this.config.stunPort}` : null };
  }
  async doneTasks(entry) { return new Set(entry.row.done ?? []); }

  async get(req, entry) {
    const { path } = req, { row } = entry;
    if (path === '/') return this.redirect(req, '/start');
    if (path === '/start') return this.html(req, 200, pages[req.lang].lobby({ collect: this.collectData(req, entry, '/start'), tasks: plan(row.run_seed, row.tasks, row.reps, req.lang), done: await this.doneTasks(entry), standing: finished(row) ? standing(await this.store.listSessions(), row) : null, personal: row.shared_link ? `${req.entry.origin}/k/${req.key}/withdraw` : null }), {}, { wasm: agreedToRaw(row) }); // public/fp/timing.js times a small module
    if (path === '/progress') return this.html(req, 200, pages[req.lang].progressPage({ kinds: progress(await this.store.listSessions()) }));
    if (path.startsWith('/tasks/')) {
      const instance = this.instance(entry, path.slice(7), Number(req.query.get('rep') ?? 1));
      return instance ? this.html(req, 200, pages[req.lang].task({ collect: this.collectData(req, entry, path, instance.task_id), instance })) : this.html(req, 404, pages[req.lang].problem('task'));
    }
    if (path === '/mine') return this.html(req, 200, pages[req.lang].mine({ summary: await summarize(this.store, row.session_id), raw: await rawSummary(this.store, row.session_id) }));
    if (path === '/mine/data') return req.respond(200, this.headers(req, { 'content-type': 'application/json; charset=utf-8', 'content-disposition': 'attachment; filename="my-data.json"' }), await everything(this.store, row));
    if (path === '/withdraw') return this.html(req, 200, pages[req.lang].withdrawPage({ participant: row.participant_id, shared: row.shared_link }));
    if (path === '/frame') return this.html(req, 200, pages[req.lang].framePage(req.entry.origin));
    // The mark of public/fp/marks.js for the browser's ordinary cache; the only answer of this site that may be kept.
    if (path === '/c/mark') { const mark = this.mark(req); return mark && agreedToRaw(row) ? req.respond(200, this.headers(req, { 'content-type': 'application/json', 'cache-control': `private, max-age=${this.keepDays() * 86400}, immutable` }), mark.text) : this.json(req, 410, { error: 'nothing to keep' }); }
    if (path === '/c/echo') return this.json(req, 200, { ok: true });
    this.html(req, 404, pages[req.lang].problem('page'));
  }

  instance(entry, kind, rep) { const { row } = entry; return row.tasks.includes(kind) && Number.isInteger(rep) && rep >= 1 && rep <= row.reps ? make(kind, row.run_seed, rep, visitLang(row)) : null; }

  async post(req, entry) {
    const body = await this.readJson(req), max = this.config.sessionMaxBytes;
    // A tab of an earlier session that is still open sends the cookie of the present one. Its data belongs to neither.
    if (body?.session !== entry.row.session_id) return this.json(req, 410, { error: 'this page belongs to another session' });
    const answer = saved => (saved ? this.json(req, 200, { ok: true }) : this.store.isFull ? this.json(req, 507, { error: 'the disk is full' }) : entry.full ? this.json(req, 413, { error: 'session is full' }) : this.json(req, 410, { error: 'session deleted' }));
    if (RAW_PATHS.has(req.path) && !agreedToRaw(entry.row)) return this.json(req, 410, { error: 'this session did not agree to that' });
    if (req.path === '/c/events' || req.path === '/c/stream') {
      // A batch that was sent twice after a lost reply is written once.
      const batch = `${req.path}:${body?.page_load}:${body?.batch}`;
      entry.batches ??= new Set();
      if (entry.batches.has(batch)) return this.json(req, 200, { ok: true, repeated: true });
      const raw = req.path === '/c/stream' ? cleanStream(body) : null, { events, ext, rejected } = raw ? {} : cleanEvents(body);
      entry.batches.add(batch);
      if (entry.batches.size > 5000) entry.batches.delete(entry.batches.values().next().value);
      if (raw) return answer(await this.store.append(entry, 'stream', raw, max));
      const saved = (await Promise.all([this.store.append(entry, 'events', events, max), this.store.append(entry, 'events_ext', ext, max)])).every(Boolean);
      if (rejected) this.log(`${rejected} events refused in one batch`);
      return answer(saved);
    }
    if (req.path === '/c/fingerprints') {
      const rows = cleanFingerprints(body), zone = rows.find(r => r.name === 'timezone.name' && r.context === 'main')?.value;
      if (typeof zone === 'string' && entry.country) rows.push({ source: 'http', category: 'timezone', name: 'ip.timezone_fits_country', value: { zone, country: entry.country, fits: zoneFitsCountry(zone, entry.country) }, context: 'main', t_ms: rows[0].t_ms });
      const saved = await this.store.append(entry, 'fingerprints', rows, max);
      const before = entry.row.automation_traces ?? [], traces = [...new Set([...before, ...automationTraces(rows)])].sort(), patch = {};
      if (traces.length > before.length || !entry.row.automation_traces) patch.automation_traces = traces;
      if (body.done === true && !entry.row.fingerprint_done) patch.fingerprint_done = true;
      const mark = agreedToRaw(entry.row) && rows.find(r => r.name === 'marks.found')?.value?.id; if (MARK.test(mark || '')) patch.mark = mark;
      if (saved && Object.keys(patch).length) await this.store.updateSession(entry, patch);
      return answer(saved);
    }
    // The surface: hashes first, then the parts that are missing here, then which realm consists of which parts.
    if (req.path === '/c/known') {
      if (!Array.isArray(body.hashes) || body.hashes.length > 2000 || !body.hashes.every(isHash)) return this.json(req, 400, { error: 'bad list' });
      return this.json(req, 200, { missing: await this.store.takeParts(entry, new Set(body.hashes), max) });
    }
    if (req.path === '/c/parts') {
      if (!Array.isArray(body.parts) || body.parts.length > 500) return this.json(req, 400, { error: 'bad list' });
      const hashes = await this.store.addParts(entry, body.parts.map(cleanPart), max);
      return hashes ? this.json(req, 200, { hashes }) : answer(false);
    }
    if (req.path === '/c/surface') {
      const rows = cleanSurface(body, entry.held ?? new Set(), CONTEXTS), saved = await this.store.append(entry, 'surface', rows, max);
      if (saved && rows.some(r => r.realm === 'page') && !entry.row.surface_done) await this.store.updateSession(entry, { surface_done: true });
      return answer(saved);
    }
    const instance = this.instance(entry, String(body?.kind ?? ''), Number(body?.rep));
    if (!instance) return this.json(req, 404, { error: 'unknown task' });
    // The query is used to answer and then forgotten.
    if (req.path === '/c/search' && instance.kind === 'search') return this.json(req, 200, search(instance, body.query, Number(body.page) || 1));
    if (req.path === '/c/task') {
      const result = grade(instance, body.answer), n = v => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v * 10) / 10 : null);
      const saved = await this.store.append(entry, 'tasks', [{ run_id: entry.row.run_id, task_id: instance.task_id, kind: instance.kind, rep: instance.rep, seed: instance.seed, difficulty: instance.difficulty, started_ms: n(body.started_ms), ended_ms: n(body.ended_ms), attempts: n(body.attempts), ok: result.ok, checks: result.checks }], max);
      if (saved) await this.store.updateSession(entry, { done: [...new Set([...(entry.row.done ?? []), instance.task_id])] });
      return saved ? this.json(req, 200, { ok: result.ok, wrong: Object.keys(result.checks).filter(k => !result.checks[k]).length }) : answer(false);
    }
    this.json(req, 404, { error: 'not found' });
  }
}

function guessDevice(req) {
  const ua = String(req.headers['user-agent'] ?? '');
  return /iPad|Tablet|Android(?!.*Mobile)/.test(ua) ? 'tablet' : /Mobi|iPhone/.test(ua) || req.headers['sec-ch-ua-mobile'] === '?1' ? 'phone' : 'desktop';
}
const finished = row => (row.done ?? []).length >= row.tasks.length * row.reps;
