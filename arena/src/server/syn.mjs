// The first packet of a TCP connection (IP and TCP header of the SYN), as the kernel saved it. It is made by the visitor's
// operating system, not by the browser: a browser that claims Windows over the SYN of a Linux machine, or of a proxy in
// between, shows here. The field order of `tcp.signature` follows p0f v3 (ver:ttl:olen:mss:wsize,scale:olayout:quirks:pclass);
// written from the description of that format, no code was copied. JA4T is under the FoxIO License 1.1 and is not
// computed; the values it is made of are all stored.
const KINDS = { 0: 'eol', 1: 'nop', 2: 'mss', 3: 'ws', 4: 'sok', 5: 'sack', 8: 'ts', 34: 'tfo' };
const START_TTL = [32, 64, 128, 255];

export function parseSyn(buf) {
  if (buf.length < 40) return null;
  const version = buf[0] >> 4, ip = { version };
  let at;
  if (version === 4) {
    at = (buf[0] & 15) * 4;
    ip.ttl = buf[8]; ip.optionLength = at - 20; ip.df = Boolean(buf[6] & 0x40); ip.id = buf.readUInt16BE(4); ip.ecn = buf[1] & 3; ip.tos = buf[1] >> 2; ip.reserved = Boolean(buf[6] & 0x80);
  } else if (version === 6) {
    at = 40;
    if (buf[6] !== 6) return null; // extension headers: rare in a SYN, and not worth guessing about
    ip.ttl = buf[7]; ip.optionLength = 0; ip.flow = (buf.readUInt32BE(0) & 0xfffff) !== 0; ip.ecn = (buf.readUInt16BE(0) >> 4) & 3; ip.tos = ((buf.readUInt16BE(0) >> 4) & 0xff) >> 2;
  } else return null;
  if (buf.length < at + 20) return null;
  const flags = buf[at + 13];
  if ((flags & 0x17) !== 0x02) return null;
  const end = Math.min(buf.length, at + (buf[at + 12] >> 4) * 4), tcp = { port: buf.readUInt16BE(at), window: buf.readUInt16BE(at + 14), ece: Boolean(flags & 0x40), cwr: Boolean(flags & 0x80), ack: buf.readUInt32BE(at + 8), sequence: buf.readUInt32BE(at + 4), options: [], mss: null, scale: null, timestamps: false, timestampZero: false, sack: false };
  for (let i = at + 20; i < end;) {
    const kind = buf[i];
    tcp.options.push(kind);
    if (kind === 0) { tcp.eolPadding = end - i - 1; break; }
    if (kind === 1) { i++; continue; }
    const length = buf[i + 1];
    if (!(length >= 2) || i + length > end) { tcp.malformed = true; break; }
    if (kind === 2 && length === 4) tcp.mss = buf.readUInt16BE(i + 2);
    else if (kind === 3 && length === 3) tcp.scale = buf[i + 2];
    else if (kind === 4) tcp.sack = true;
    else if (kind === 8 && length === 10) { tcp.timestamps = true; tcp.timestampZero = buf.readUInt32BE(i + 2) === 0; }
    i += length;
  }
  return { ip, tcp, length: buf.length, raw: blankSyn(buf, version, at, end) };
}

/**
 * The packet itself, without what would tell who sent it: both addresses, the ports, the checksums (which could be reckoned
 * back to the address), the sequence number and the value of the timestamp, which tells how long a machine has been running.
 */
function blankSyn(buf, version, at, end) {
  const bytes = Buffer.from(buf), blanked = [], blank = (from, length) => { bytes.fill(0, from, from + length); blanked.push([from, length]); };
  if (version === 4) { blank(10, 2); blank(12, 8); } else blank(8, 32);
  blank(at, 8); blank(at + 16, 2);
  for (let i = at + 20; i < end;) { const kind = bytes[i]; if (kind === 0) break; if (kind === 1) { i++; continue; } const length = bytes[i + 1]; if (!(length >= 2) || i + length > end) { blank(i, end - i); break; } if (kind === 8 && length === 10) blank(i + 2, 8); i += length; }
  return { bytes, blanked };
}
/** Which of the ranges that systems take their own ports from; the port itself is part of the address. */
const portRange = port => (port >= 49152 ? '49152-65535' : port >= 32768 ? '32768-49151' : port >= 1024 ? '1024-32767' : '0-1023');

const startTtl = ttl => START_TTL.find(v => ttl <= v) ?? 255;

export function synSignature({ ip, tcp }) {
  const quirks = [];
  if (ip.version === 4) { if (ip.df) quirks.push('df'); if (ip.df && ip.id) quirks.push('id+'); if (!ip.df && !ip.id) quirks.push('id-'); if (ip.reserved) quirks.push('0+'); } else if (ip.flow) quirks.push('flow');
  if (ip.ecn || (tcp.ece && tcp.cwr)) quirks.push('ecn');
  if (tcp.sequence === 0) quirks.push('seq-');
  if (tcp.ack !== 0) quirks.push('ack+');
  if (tcp.timestampZero) quirks.push('ts1-');
  if (tcp.scale > 14) quirks.push('exws');
  if (tcp.malformed) quirks.push('bad');
  const layout = tcp.options.map(k => (k === 0 ? `eol+${tcp.eolPadding ?? 0}` : KINDS[k] ?? `?${k}`)).join(',');
  return [ip.version, startTtl(ip.ttl), ip.optionLength, tcp.mss ?? '*', `${tcp.window},${tcp.scale ?? 0}`, layout, quirks.join(','), 0].join(':');
}

/** Smoothed round trip of the TCP handshake in ms, from struct tcp_info at the moment of accept; null without a sample. */
export function handshakeRtt(info) { if (info.length < 72) return null; const us = info.readUInt32LE(68); return us ? us / 1000 : null; }

/** [name, value] pairs of one connection (contract: source "tls", category "other"). */
export function synObservations(conn) {
  const s = conn.syn;
  if (!s) return [];
  return [
    ['tcp.signature', synSignature(s)],
    ['tcp.ttl', { observed: s.ip.ttl, start: startTtl(s.ip.ttl), hops: startTtl(s.ip.ttl) - s.ip.ttl }],
    ['tcp.window', s.tcp.window], ['tcp.window_scale', s.tcp.scale], ['tcp.mss', s.tcp.mss], ['tcp.options', s.tcp.options],
    // Of the timestamp only whether there is one: its value would tell how long the machine has been running.
    ['tcp.flags', { ip: s.ip.version, df: s.ip.df ?? null, id_zero: s.ip.id === undefined ? null : s.ip.id === 0, ecn: Boolean(s.ip.ecn || (s.tcp.ece && s.tcp.cwr)), dscp: s.ip.tos, timestamps: s.tcp.timestamps, sack: s.tcp.sack }],
    ['tcp.syn_length', s.length], ['tcp.handshake_rtt_ms', conn.tcpRtt ?? null],
    ['tcp.syn_raw', { base64: s.raw.bytes.toString('base64'), blanked: s.raw.blanked }], ['tcp.port_range', portRange(s.tcp.port)]
  ];
}
