// Reads what a client sends over HTTP/2 (RFC 9113): its first frames in full, and after that only the priority that it
// gives to each request (HEADERS and PRIORITY_UPDATE, RFC 9218). Nothing else of the traffic is looked at or kept.
// Fingerprint format after Shuster et al., "Passive Fingerprinting of HTTP/2 Clients" (Akamai, 2017):
//   SETTINGS|WINDOW_UPDATE|PRIORITY|pseudo-header order. Written from that description; no code was copied.
import { maskBlock } from './hpack-mask.mjs';

const PREFACE = Buffer.from('PRI * HTTP/2.0\r\n\r\nSM\r\n\r\n');
const TYPES = { 0: 'DATA', 1: 'HEADERS', 2: 'PRIORITY', 3: 'RST_STREAM', 4: 'SETTINGS', 5: 'PUSH_PROMISE', 6: 'PING', 7: 'GOAWAY', 8: 'WINDOW_UPDATE', 9: 'CONTINUATION', 16: 'PRIORITY_UPDATE' };
const MAX_BUFFER = 64 * 1024, MAX_STREAMS = 100;

export class H2Reader {
  constructor() {
    this.buf = Buffer.alloc(0);
    this.started = false; this.off = false; this.skip = 0;
    this.result = { frames: [], settings: null, windowUpdate: null, priority: [], headersPriority: null, complete: false, streams: new Map(), raw: [], blanked: [] };
  }

  push(chunk) {
    if (this.off) return;
    if (this.skip) { const n = Math.min(this.skip, chunk.length); this.skip -= n; chunk = chunk.subarray(n); if (!chunk.length) return; }
    this.buf = this.buf.length ? Buffer.concat([this.buf, chunk]) : chunk;
    if (!this.started) {
      if (this.buf.length < PREFACE.length) return;
      if (!this.buf.subarray(0, PREFACE.length).equals(PREFACE)) { this.#stop(); return; }
      this.buf = this.buf.subarray(PREFACE.length);
      this.started = true;
    }
    while (!this.off && this.buf.length >= 9) {
      const length = this.buf.readUIntBE(0, 3), type = this.buf[3], flags = this.buf[4], stream = this.buf.readUInt32BE(5) & 0x7fffffff;
      // Of a body or a header block only its place is of interest, so it is passed over without being held.
      const need = !this.result.complete ? length : type === 1 ? Math.min(length, 6) : type === 16 ? Math.min(length, 64) : 0;
      if (need > MAX_BUFFER) { this.#stop(); return; }
      if (this.buf.length < 9 + need) break;
      if (!this.result.complete) this.#keep(type, flags, this.buf.subarray(0, 9), this.buf.subarray(9, 9 + need));
      this.#frame(type, flags, stream, this.buf.subarray(9, 9 + need));
      const have = Math.min(length, this.buf.length - 9);
      this.skip = length - have;
      this.buf = this.buf.subarray(9 + have);
    }
    // A view of a large chunk would keep all of it alive.
    this.buf = this.buf.length ? Buffer.from(this.buf) : Buffer.alloc(0);
  }

  /** The bytes of the first frames, up to and with the first request. Of its headers the sensitive values are blanked. */
  #keep(type, flags, head, body) {
    const { raw, blanked } = this.result, before = raw.reduce((n, b) => n + b.length, 0) + 9;
    let own = Buffer.from(body);
    if (type === 0) own = Buffer.alloc(0); // a body before any request is no part of this
    else if (type === 1 || type === 9) {
      const from = type === 9 ? 0 : (flags & 0x8 ? 1 : 0) + (flags & 0x20 ? 5 : 0), to = own.length - (type === 1 && flags & 0x8 ? own[0] : 0);
      // A block that goes on in the next frame cannot be read by itself.
      const masked = type === 1 && flags & 0x4 && from <= to ? maskBlock(own.subarray(from, to)) : null;
      if (masked) { masked.bytes.copy(own, from); for (const [at, n] of masked.blanked) blanked.push([before + from + at, n]); } else { own.fill(0, Math.min(from, own.length)); blanked.push([before + from, Math.max(0, own.length - from)]); }
    }
    raw.push(Buffer.concat([head, own]));
  }

  #stop() { this.result.complete = true; this.off = true; this.buf = Buffer.alloc(0); }

  #frame(type, flags, stream, body) {
    const r = this.result, dependency = at => ({ exclusive: body.readUInt32BE(at) >>> 31, depends_on: body.readUInt32BE(at) & 0x7fffffff, weight: body[at + 4] + 1 });
    if (!r.complete) r.frames.push(TYPES[type] ?? `0x${type.toString(16)}`);
    if (type === 1) {
      const at = flags & 0x8 ? 1 : 0; // PADDED
      const own = flags & 0x20 && body.length >= at + 5 ? dependency(at) : null;
      if (!r.complete) r.headersPriority = own;
      r.streams.set(stream, { ...r.streams.get(stream), ...(own ?? {}), at: performance.now() });
      r.complete = true;
      if (r.streams.size >= MAX_STREAMS) this.#stop();
      return;
    }
    if (type === 16 && body.length >= 4) { const id = body.readUInt32BE(0) & 0x7fffffff; r.streams.set(id, { ...r.streams.get(id), update: body.subarray(4).toString('latin1').replace(/[^\x20-\x7e]/g, '?').slice(0, 40) }); return; }
    if (r.complete) return;
    if (type === 4 && !(flags & 1) && r.settings === null) {
      r.settings = [];
      for (let at = 0; at + 6 <= body.length; at += 6) r.settings.push([body.readUInt16BE(at), body.readUInt32BE(at + 2)]);
    } else if (type === 8 && stream === 0 && r.windowUpdate === null && body.length >= 4) {
      r.windowUpdate = body.readUInt32BE(0) & 0x7fffffff;
    } else if (type === 2 && body.length >= 5) {
      r.priority.push({ stream, ...dependency(0) });
    }
    if (r.frames.length >= 64) this.#stop();
  }
}

export function akamaiFingerprint(h2, pseudoOrder) {
  const settings = (h2.settings ?? []).map(([id, v]) => `${id}:${v}`).join(';');
  const priority = h2.priority.map(p => `${p.stream}:${p.exclusive}:${p.depends_on}:${p.weight}`).join(',') || '0';
  return [settings, h2.windowUpdate ?? '00', priority, pseudoOrder.map(n => n[1]).join(',')].join('|');
}

/** [name, value] pairs of one HTTP/2 connection (contract: source "http", category "other"). */
export function h2Observations(h2, rawHeaders) {
  const pseudo = rawHeaders.filter((_, i) => i % 2 === 0).filter(n => n.startsWith(':'));
  return [
    ['http2.fingerprint', akamaiFingerprint(h2, pseudo)], ['http2.settings', h2.settings], ['http2.window_update', h2.windowUpdate],
    ['http2.priority_frames', h2.priority], ['http2.headers_priority', h2.headersPriority], ['http2.pseudo_header_order', pseudo], ['http2.first_frames', h2.frames],
    ['http2.raw', h2.raw.length ? { base64: Buffer.concat(h2.raw).toString('base64'), blanked: h2.blanked } : null]
  ];
}

/** Priority of one request as it stood in its frames; null when the stream was not seen. */
export const requestPriority = (h2, streamId) => { const s = h2?.streams.get(streamId); return s ? { weight: s.weight ?? null, exclusive: s.exclusive ?? null, depends_on: s.depends_on === undefined ? null : s.depends_on === 0 ? 'root' : 'stream', update: s.update ?? null } : null; };
