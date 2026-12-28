// TLS ClientHello parser with JA3 and JA4 (client part only).
// JA3: algorithm by Althouse, Atkinson, Atkins (Salesforce), BSD-3-Clause. JA4: algorithm by FoxIO, BSD-3-Clause.
// Written from the published descriptions; no code was copied. JA4H and the rest of JA4+ are under the FoxIO License
// 1.1 and are deliberately not implemented here.
import { createHash } from 'node:crypto';

export const isGrease = v => (v & 0x0f0f) === 0x0a0a && (v >> 8) === (v & 0xff);
const hex4 = v => v.toString(16).padStart(4, '0');
const sha12 = text => createHash('sha256').update(text).digest('hex').slice(0, 12);

class Reader {
  constructor(buf) { this.buf = buf; this.at = 0; }
  get left() { return this.buf.length - this.at; }
  need(n) { if (this.left < n) throw new Error('truncated ClientHello'); }
  u8() { this.need(1); return this.buf[this.at++]; }
  u16() { this.need(2); const v = this.buf.readUInt16BE(this.at); this.at += 2; return v; }
  u24() { this.need(3); const v = this.buf.readUIntBE(this.at, 3); this.at += 3; return v; }
  bytes(n) { this.need(n); const v = this.buf.subarray(this.at, this.at + n); this.at += n; return v; }
  vec8() { return new Reader(this.bytes(this.u8())); }
  vec16() { return new Reader(this.bytes(this.u16())); }
  all16() { const out = []; while (this.left >= 2) out.push(this.u16()); return out; }
}

/** Bytes of TLS records needed to hold the whole ClientHello; null while that cannot be told yet. */
export function helloLength(buf) {
  let at = 0, handshake = 0, want = null;
  while (true) {
    if (buf.length < at + 5) return null;
    if (buf[at] !== 0x16) throw new Error('not a TLS handshake');
    const len = buf.readUInt16BE(at + 3);
    if (want === null) {
      if (buf.length < at + 9) return null;
      if (buf[at + 5] !== 0x01) throw new Error('not a ClientHello');
      want = 4 + buf.readUIntBE(at + 6, 3);
    }
    handshake += len;
    at += 5 + len;
    if (handshake >= want) return at;
  }
}

function joinRecords(buf) {
  const parts = [];
  for (let at = 0; at + 5 <= buf.length;) { const len = buf.readUInt16BE(at + 3); parts.push(buf.subarray(at + 5, at + 5 + len)); at += 5 + len; }
  return { body: Buffer.concat(parts), records: parts.length };
}

export function parseClientHello(buf) {
  const { body, records } = joinRecords(buf);
  return parseHandshake(body, { recordVersion: buf.readUInt16BE(1), records, length: buf.length });
}

/** The handshake message by itself, as QUIC carries it. */
export function parseHandshake(body, { recordVersion = null, records = 0, length = body.length } = {}) {
  const top = new Reader(body);
  if (top.u8() !== 0x01) throw new Error('not a ClientHello');
  const r = new Reader(top.bytes(top.u24()));
  const h = {
    recordVersion, records, length, version: r.u16(), ciphers: [], extensions: [], groups: [], pointFormats: [], sigAlgs: [],
    alpn: [], versions: [], keyShares: [], pskModes: [], certCompression: [], alps: [], sni: null, hasPsk: false, hasTicket: false, ech: null, padding: null, transport: null
  };
  r.bytes(32); // random: not kept
  h.sessionIdLength = r.vec8().left;
  h.ciphers = r.vec16().all16();
  h.compression = [...r.vec8().buf];
  if (r.left >= 2) {
    const ext = r.vec16();
    while (ext.left >= 4) { const type = ext.u16(); const data = ext.vec16(); h.extensions.push(type); readExtension(h, type, data); }
  }
  return h;
}

function readExtension(h, type, d) {
  const strings = list => { const out = []; while (list.left) out.push(list.vec8().buf.toString('latin1')); return out; };
  try {
    switch (type) {
      case 0x0000: { const list = d.vec16(); list.u8(); const name = list.vec16().buf.toString('latin1'); h.sni = name; break; }
      case 0x000a: h.groups = d.vec16().all16(); break;
      case 0x000b: h.pointFormats = [...d.vec8().buf]; break;
      case 0x000d: h.sigAlgs = d.vec16().all16(); break;
      case 0x0010: h.alpn = strings(d.vec16()); break;
      case 0x0015: h.padding = d.left; break;
      case 0x001b: h.certCompression = d.vec8().all16(); break;
      case 0x0023: h.hasTicket = d.left > 0; break;
      case 0x0029: h.hasPsk = true; break;
      case 0x002b: h.versions = d.vec8().all16(); break;
      case 0x002d: h.pskModes = [...d.vec8().buf]; break;
      case 0x0033: { const list = d.vec16(); while (list.left) { const group = list.u16(); h.keyShares.push({ group, length: list.vec16().left }); } break; }
      case 0x4469: case 0x44cd: h.alps = strings(d.vec16()); break;
      case 0xfe0d: h.ech = { length: d.left }; break;
      case 0x0039: h.transport = Buffer.from(d.buf); break; // QUIC transport parameters, read in quic.mjs
    }
  } catch { (h.malformed ??= []).push(type); }
}

export function ja3(h) {
  const list = a => a.filter(v => !isGrease(v)).join('-');
  const raw = [h.version, list(h.ciphers), list(h.extensions), list(h.groups), h.pointFormats.join('-')].join(',');
  return { raw, hash: createHash('md5').update(raw).digest('hex') };
}

const JA4_VERSION = { 0x0304: '13', 0x0303: '12', 0x0302: '11', 0x0301: '10', 0x0300: 's3', 0x0002: 's2' };

function ja4Alpn(alpn) {
  const first = alpn[0];
  if (!first) return '00';
  const a = first[0], z = first[first.length - 1], plain = /^[0-9A-Za-z]$/;
  if (plain.test(a) && plain.test(z)) return a + z;
  const hex = Buffer.from(first, 'latin1').toString('hex');
  return hex[0] + hex[hex.length - 1];
}

/** `transport`: "t" for TLS over TCP, "q" for QUIC. */
export function ja4(h, transport = 't') {
  const ciphers = h.ciphers.filter(v => !isGrease(v)).map(hex4);
  const exts = h.extensions.filter(v => !isGrease(v)).map(hex4);
  const versions = h.versions.filter(v => !isGrease(v));
  const version = JA4_VERSION[versions.length ? Math.max(...versions) : h.version] ?? '00';
  const two = n => String(Math.min(99, n)).padStart(2, '0');
  const a = `${transport}${version}${h.sni ? 'd' : 'i'}${two(ciphers.length)}${two(exts.length)}${ja4Alpn(h.alpn)}`;
  const b = [...ciphers].sort().join(',');
  const c = exts.filter(e => e !== '0000' && e !== '0010').sort().join(',');
  const sig = h.sigAlgs.filter(v => !isGrease(v)).map(hex4).join(',');
  const cFull = sig ? `${c}_${sig}` : c;
  return { ja4: `${a}_${b ? sha12(b) : '000000000000'}_${c ? sha12(cFull) : '000000000000'}`, raw: `${a}_${b}_${cFull}`, rawOriginal: `${a}_${ciphers.join(',')}_${exts.join(',')}${sig ? `_${sig}` : ''}` };
}

export const named = v => (isGrease(v) ? 'GREASE' : hex4(v));

/** Observations of one connection as [name, value] pairs (contract: source "tls", category "tls"). */
export function tlsObservations(conn) {
  const h = conn.hello, three = ja3(h), four = ja4(h);
  const ms = v => Math.round(v * 10) / 10;
  return [
    ['tls.ja3', three.hash], ['tls.ja3_raw', three.raw], ['tls.ja4', four.ja4], ['tls.ja4_r', four.raw], ['tls.ja4_ro', four.rawOriginal],
    ['tls.record_version', hex4(h.recordVersion)], ['tls.legacy_version', hex4(h.version)], ['tls.supported_versions', h.versions.map(named)],
    ['tls.ciphers', h.ciphers.map(named)], ['tls.extensions', h.extensions.map(named)],
    // Chrome shuffles its extensions on every connection; the sorted list can be compared from visit to visit.
    ['tls.extensions_sorted', h.extensions.filter(v => !isGrease(v)).map(named).sort()], ['tls.groups', h.groups.map(named)],
    ['tls.key_shares', h.keyShares.map(k => ({ group: named(k.group), length: k.length }))], ['tls.signature_algorithms', h.sigAlgs.map(named)],
    ['tls.alpn', h.alpn], ['tls.alps', h.alps], ['tls.cert_compression', h.certCompression], ['tls.psk_modes', h.pskModes],
    ['tls.grease', [...h.ciphers, ...h.extensions, ...h.groups, ...h.versions].some(isGrease)], ['tls.ech_length', h.ech?.length ?? null],
    ['tls.sni', h.sni ? 'domain' : 'none'], ['tls.session_id_length', h.sessionIdLength], ['tls.resumption', { psk: h.hasPsk, ticket: h.hasTicket, resumed: conn.negotiated.resumed }],
    ['tls.hello_length', h.length], ['tls.hello_records', h.records], ['tls.hello_reads', h.reads ?? null], ['tls.negotiated', conn.negotiated],
    ['tls.timing', { tcp_to_hello_ms: ms(conn.helloAt - conn.acceptedAt), hello_to_secure_ms: ms(conn.secureAt - conn.helloAt) }],
    // As it was sent, records and all. It holds no address; its name of the server is ours, its random and keys are used once.
    ['tls.hello_raw', h.raw ? { base64: h.raw.toString('base64') } : null]
  ];
}
