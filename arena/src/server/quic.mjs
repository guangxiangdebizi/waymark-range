// Reads the first QUIC packets of a browser without speaking QUIC.
//
// Initial packets are encrypted under keys that follow from the packet itself (RFC 9001, section 5.2), so whoever receives
// them can read the ClientHello and the transport parameters in them. Once those are in, the browser is told that its
// version is not supported (Version Negotiation, RFC 9000, section 6) and carries on over TCP at once. So this gives
// the QUIC and TLS part of an HTTP/3 fingerprint; what a client only sends after a handshake (its HTTP/3 SETTINGS, QPACK,
// priorities) is not visible, and nothing here claims it.
//
// Written from RFC 9000, 9001, 9368 and 9369; no code was copied.
import dgram from 'node:dgram';
import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'node:crypto';
import net from 'node:net';
import { ja3, ja4, named, parseHandshake } from './tls-parse.mjs';

const VERSIONS = {
  0x00000001: { name: 'v1', salt: '38762cf7f55934b34d179ae6a4c80cadccbb7f0a', label: 'quic', initial: 0 },
  0x6b3343cf: { name: 'v2', salt: '0dede3def700a6db819381be6e269dcbf9bd2ed9', label: 'quicv2', initial: 1 }
};
const KEEP_MS = 3000, MAX_PENDING = 300, HELLO_MAX = 16 * 1024;

const hmac = (key, data) => createHmac('sha256', key).update(data).digest();
/** HKDF-Expand-Label of TLS 1.3 for one block of SHA-256. */
function expand(secret, label, length) { const l = Buffer.from(`tls13 ${label}`); return hmac(secret, Buffer.concat([Buffer.from([length >> 8, length & 255, l.length]), l, Buffer.from([0, 1])])).subarray(0, length); }

export function clientKeys(version, dcid) {
  const v = VERSIONS[version], secret = expand(hmac(Buffer.from(v.salt, 'hex'), dcid), 'client in', 32);
  return { key: expand(secret, `${v.label} key`, 16), iv: expand(secret, `${v.label} iv`, 12), hp: expand(secret, `${v.label} hp`, 16) };
}

class Reader {
  constructor(buf) { this.buf = buf; this.at = 0; }
  get left() { return this.buf.length - this.at; }
  bytes(n) { if (n > this.left) throw new Error('truncated'); const v = this.buf.subarray(this.at, this.at + n); this.at += n; return v; }
  u8() { return this.bytes(1)[0]; }
  varint() { const first = this.buf[this.at], n = 1 << (first >> 6), b = Buffer.from(this.bytes(n)); b[0] &= 0x3f; let v = 0; for (const x of b) v = v * 256 + x; return v; }
  /** Ids use all 62 bits, which a Number cannot hold. */
  bigVarint() { const n = 1 << (this.buf[this.at] >> 6), b = Buffer.from(this.bytes(n)); b[0] &= 0x3f; return BigInt(`0x${b.toString('hex')}`); }
}

/** Opens the first Initial packet of a datagram; null when it is not one that can be opened. `dcid`: of the first packet. */
export function openInitial(datagram, dcid) {
  if (datagram.length < 20 || (datagram[0] & 0xc0) !== 0xc0) return null;
  const version = datagram.readUInt32BE(1), v = VERSIONS[version];
  if (!v || ((datagram[0] >> 4) & 3) !== v.initial) return null;
  const r = new Reader(datagram); r.at = 5;
  const to = Buffer.from(r.bytes(r.u8())), from = Buffer.from(r.bytes(r.u8())), token = r.bytes(r.varint()).length, length = r.varint(), at = r.at;
  if (at + length > datagram.length || length < 20) return null;
  const { key, iv, hp } = clientKeys(version, dcid ?? to), cipher = createCipheriv('aes-128-ecb', hp, null);
  const mask = cipher.update(datagram.subarray(at + 4, at + 20)), header = Buffer.from(datagram.subarray(0, at + 4));
  header[0] ^= mask[0] & 0x0f;
  const pnLength = (header[0] & 3) + 1;
  let number = 0;
  for (let i = 0; i < pnLength; i++) { header[at + i] ^= mask[1 + i]; number = number * 256 + header[at + i]; }
  const nonce = Buffer.from(iv);
  for (let i = 0; i < pnLength; i++) nonce[11 - i] ^= header[at + pnLength - 1 - i];
  const body = datagram.subarray(at + pnLength, at + length), open = createDecipheriv('aes-128-gcm', key, nonce);
  open.setAAD(header.subarray(0, at + pnLength)); open.setAuthTag(body.subarray(-16));
  let plain;
  try { plain = Buffer.concat([open.update(body.subarray(0, -16)), open.final()]); } catch { return null; }
  return { version, name: v.name, dcid: to, scid: from, token, number, pnLength, plain, size: datagram.length };
}

/** Frames of an Initial packet: their types in order, and the pieces of the TLS message. */
export function readFrames(plain) {
  const r = new Reader(plain), types = [], pieces = [];
  while (r.left) {
    const type = r.varint();
    if (type === 0) { while (r.left && r.buf[r.at] === 0) r.at++; types.push('PADDING'); }
    else if (type === 1) types.push('PING');
    else if (type === 2 || type === 3) { r.varint(); r.varint(); const n = r.varint(); r.varint(); for (let i = 0; i < n; i++) { r.varint(); r.varint(); } if (type === 3) { r.varint(); r.varint(); r.varint(); } types.push('ACK'); }
    else if (type === 6) { const offset = r.varint(); pieces.push([offset, Buffer.from(r.bytes(r.varint()))]); types.push('CRYPTO'); }
    else { types.push(`0x${type.toString(16)}`); break; }
  }
  return { types, pieces };
}

/** The handshake message once every byte of it is there, else null. */
export function assemble(pieces) {
  const sorted = [...pieces].sort((a, b) => a[0] - b[0]);
  let out = Buffer.alloc(0);
  for (const [offset, data] of sorted) { if (offset > out.length) return null; if (offset + data.length > out.length) out = Buffer.concat([out, data.subarray(out.length - offset)]); }
  if (out.length < 4 || out[0] !== 1) return null;
  const want = 4 + out.readUIntBE(1, 3);
  return out.length >= want ? out.subarray(0, want) : null;
}

const PARAMETERS = { 0x01: 'max_idle_timeout', 0x03: 'max_udp_payload_size', 0x04: 'initial_max_data', 0x05: 'initial_max_stream_data_bidi_local', 0x06: 'initial_max_stream_data_bidi_remote', 0x07: 'initial_max_stream_data_uni', 0x08: 'initial_max_streams_bidi', 0x09: 'initial_max_streams_uni', 0x0a: 'ack_delay_exponent', 0x0b: 'max_ack_delay', 0x0c: 'disable_active_migration', 0x0e: 'active_connection_id_limit', 0x0f: 'initial_source_connection_id', 0x11: 'version_information', 0x20: 'max_datagram_frame_size', 0x2ab2: 'grease_quic_bit', 0x3127: 'initial_rtt', 0x3128: 'google_connection_options', 0x3129: 'user_agent', 0x4752: 'google_version' };
const NUMBERS = new Set([0x01, 0x03, 0x04, 0x05, 0x06, 0x07, 0x08, 0x09, 0x0a, 0x0b, 0x0e, 0x20]);

export function transportParameters(buf) {
  const r = new Reader(buf), order = [], values = {};
  while (r.left) {
    const wide = r.bigVarint(), id = Number(wide), value = r.bytes(r.varint());
    if (wide % 31n === 27n) { order.push('GREASE'); continue; }
    const name = PARAMETERS[id] ?? `0x${wide.toString(16)}`;
    order.push(name);
    if (NUMBERS.has(id) && value.length) values[name] = new Reader(value).varint();
    else if (id === 0x11) values[name] = Array.from({ length: value.length >> 2 }, (_, i) => { const v = value.readUInt32BE(i * 4); return (v & 0x0f0f0f0f) === 0x0a0a0a0a ? 'GREASE' : VERSIONS[v]?.name ?? `0x${v.toString(16)}`; });
    else if (id === 0x3128) values[name] = value.toString('latin1').replace(/[^\x20-\x7e]/g, '?').slice(0, 80);
    else values[name] = { length: value.length }; // connection ids and measured times belong to one visit only
  }
  return { order, values };
}

/** [name, value] pairs of one attempt (contract: source "tls", category "tls"). */
export function quicObservations({ first, packets, sizes, frames, hello }) {
  const h = parseHandshake(hello), tp = h.transport ? transportParameters(h.transport) : null, three = ja3(h), four = ja4(h, 'q');
  return [
    ['quic.ja4', four.ja4], ['quic.ja4_r', four.raw], ['quic.ja3', three.hash],
    ['quic.initial', { version: first.name, dcid_length: first.dcid.length, scid_length: first.scid.length, token_length: first.token, first_packet_number: first.number, packet_number_length: first.pnLength, packets, datagram_sizes: sizes }],
    ['quic.frames', frames],
    ['quic.transport_parameters', tp && Object.fromEntries(Object.entries(tp.values).sort(([a], [b]) => (a < b ? -1 : 1)))], ['quic.transport_parameter_order', tp?.order ?? null],
    ['quic.extensions_sorted', h.extensions.map(named).filter(n => n !== 'GREASE').sort()], ['quic.ciphers', h.ciphers.map(named)], ['quic.groups', h.groups.map(named)], ['quic.alpn', h.alpn], ['quic.hello_length', h.length], ['quic.hello_raw', { base64: Buffer.from(hello).toString('base64') }]
  ];
}

export function versionNegotiation(packet) {
  const first = randomBytes(1); first[0] |= 0xc0;
  return Buffer.concat([first, Buffer.alloc(4), Buffer.from([packet.scid.length]), packet.scid, Buffer.from([packet.dcid.length]), packet.dcid, Buffer.from('1a2a3a4a', 'hex')]);
}

/** `onHello(address, observations)` once per attempt. */
export class QuicProbe {
  constructor({ onHello, limits = null }) { this.onHello = onHello; this.limits = limits; this.pending = new Map(); }

  listen(port, host) {
    return new Promise((ok, fail) => {
      this.socket = dgram.createSocket(net.isIP(host) === 6 ? { type: 'udp6', ipv6Only: false } : 'udp4');
      this.socket.on('message', (m, from) => { try { this.receive(m, from); } catch { /* not for us */ } });
      this.socket.once('error', fail);
      this.socket.bind(port, host, () => { this.socket.off('error', fail); this.socket.on('error', () => {}); this.timer = setInterval(() => this.sweep(), 1000); ok(this.socket.address().port); });
    });
  }
  close() { clearInterval(this.timer); this.socket?.close(); }
  sweep(now = performance.now()) { for (const [k, p] of this.pending) if (now - p.at > KEEP_MS) this.pending.delete(k); }

  receive(datagram, from) {
    // A client must fill its first datagrams to 1200 bytes; whatever is smaller gets no answer, so that nobody can use this
    // port to send traffic to somebody else.
    if (datagram.length < 1200) return;
    const key = `${from.address}/${from.port}`, known = this.pending.get(key);
    if (known?.done) return;
    if (!known && (this.pending.size >= MAX_PENDING || (this.limits && !this.limits.request(from.address)))) return;
    const packet = openInitial(datagram, known?.first.dcid);
    if (!packet) return;
    const p = known ?? { at: performance.now(), first: packet, packets: 0, sizes: [], frames: [], pieces: [], held: 0 };
    if (!known) this.pending.set(key, p);
    const { types, pieces } = readFrames(packet.plain);
    p.packets++; p.sizes.push(packet.size);
    p.frames.push(types);
    for (const piece of pieces) { p.held += piece[1].length; if (p.held <= HELLO_MAX) p.pieces.push(piece); }
    const hello = assemble(p.pieces);
    if (!hello && p.packets < 8) return;
    p.done = true;
    this.socket?.send(versionNegotiation(p.first), from.port, from.address);
    if (hello) this.onHello(from.address, quicObservations({ ...p, hello }));
    p.pieces = [];
  }
}
