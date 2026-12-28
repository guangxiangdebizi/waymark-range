// IP handling. A full address never leaves memory: only the /24 (IPv4) or /48 (IPv6), the ASN and its country are stored.
import net from 'node:net';
import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';
import { createGunzip } from 'node:zlib';

export function plainIp(address) {
  const ip = String(address ?? '').replace(/%.*$/, '').replace(/^\[|\]$/g, '');
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
  return mapped ? mapped[1] : ip;
}

const v4Number = ip => ip.split('.').reduce((n, part) => n * 256 + Number(part), 0);

export function v6Groups(ip) {
  let text = ip;
  const tail = /^(.*:)(\d+\.\d+\.\d+\.\d+)$/.exec(ip);
  if (tail) { const n = v4Number(tail[2]); text = `${tail[1]}${Math.floor(n / 65536).toString(16)}:${(n % 65536).toString(16)}`; }
  const [head, rest] = text.split('::');
  const a = head ? head.split(':') : [], b = rest ? rest.split(':') : [];
  const groups = rest === undefined ? a : [...a, ...Array(8 - a.length - b.length).fill('0'), ...b];
  return groups.map(g => parseInt(g, 16) || 0);
}

export function truncateIp(address) {
  const ip = plainIp(address), family = net.isIP(ip);
  if (family === 4) return `${ip.split('.').slice(0, 3).join('.')}.0/24`;
  if (family === 6) return `${v6Groups(ip).slice(0, 3).map(g => g.toString(16)).join(':')}::/48`;
  return null;
}

const V4 = /(?<![\d.])(?:\d{1,3}\.){3}\d{1,3}(?![\d.]|\/\d)/g;
// At least two colons; every candidate is confirmed with net.isIP before it is replaced.
const V6 = /(?<![\w:.])[0-9a-f]{0,4}(?::[0-9a-f]{0,4}){2,7}(?![\w:.]|\/\d)/gi;

/**
 * Replaces every full IP address inside a text by its prefix. "x.y.z.0" stays: it says no more than its /24, and reduced
 * User-Agents are full of such version numbers (Chrome/143.0.0.0).
 */
export function redactIps(text) {
  return String(text)
    .replace(V6, m => (net.isIP(m) === 6 ? truncateIp(m) : m))
    .replace(V4, m => (net.isIP(m) === 4 && !m.endsWith('.0') ? truncateIp(m) : m));
}

/** Same, through arrays and objects. */
export function redactIpsDeep(value) {
  if (typeof value === 'string') return redactIps(value);
  if (Array.isArray(value)) return value.map(redactIpsDeep);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, redactIpsDeep(v)]));
  return value;
}

export function ipScope(address) {
  const ip = plainIp(address), family = net.isIP(ip);
  if (family === 4) {
    const [a, b] = ip.split('.').map(Number);
    if (a === 127) return 'loopback';
    if (a === 10 || (a === 172 && b >= 16 && b < 32) || (a === 192 && b === 168) || (a === 169 && b === 254) || (a === 100 && b >= 64 && b < 128)) return 'private';
    return 'public';
  }
  if (family === 6) { if (ip === '::1') return 'loopback'; return /^(fe[89ab]|f[cd])/i.test(ip) ? 'private' : 'public'; }
  return 'unknown';
}

/** Key for limits: the address itself, or its /64 for IPv6. In memory only. */
export function ipv6Prefix64(address) { const ip = plainIp(address); return net.isIP(ip) === 6 ? v6Groups(ip).slice(0, 4).join(':') : ip; }

/**
 * Offline ASN table in the iptoasn.com format: start \t end \t asn \t country \t name (plain or .gz). Half a million rows
 * are kept in typed arrays with each network's text once, because the machine is small.
 */
export class AsnTable {
  constructor() { this.v4 = null; this.v6 = null; this.info = []; }

  static async load(file) {
    const table = new AsnTable(), known = new Map(), v4 = new Columns(Float64Array), v6 = new Columns(BigUint64Array);
    let input = createReadStream(file);
    if (file.endsWith('.gz')) input = input.pipe(createGunzip());
    for await (const line of createInterface({ input })) {
      const [start, end, asn, country, name] = line.split('\t'), family = net.isIP(start);
      if (!end || asn === '0' || !family) continue;
      const text = `${asn}\t${country}\t${name ?? ''}`;
      let id = known.get(text);
      if (id === undefined) { known.set(text, id = table.info.length); table.info.push(text); }
      if (family === 4) v4.push(v4Number(start), v4Number(end), id); else v6.push(top64(start), top64(end), id);
    }
    table.v4 = v4.sorted(); table.v6 = v6.sorted();
    return table;
  }

  get size() { return this.v4.start.length + this.v6.start.length; }

  lookup(address) {
    const ip = plainIp(address), family = net.isIP(ip);
    if (!family) return null;
    const { start, end, id } = family === 4 ? this.v4 : this.v6, key = family === 4 ? v4Number(ip) : top64(ip);
    let lo = 0, hi = start.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (key < start[mid]) hi = mid - 1; else if (key > end[mid]) lo = mid + 1;
      else { const [asn, country, name] = this.info[id[mid]].split('\t'); return { asn: Number(asn), country, name }; }
    }
    return null;
  }
}

/** Three columns that grow by doubling. */
class Columns {
  constructor(Type) { this.Type = Type; this.n = 0; this.start = new Type(1024); this.end = new Type(1024); this.id = new Uint32Array(1024); }
  push(start, end, id) {
    if (this.n === this.id.length) for (const k of ['start', 'end', 'id']) { const next = new this[k].constructor(this.n * 2); next.set(this[k]); this[k] = next; }
    this.start[this.n] = start; this.end[this.n] = end; this.id[this.n++] = id;
  }
  sorted() {
    const { start, end, id, n } = this;
    let inOrder = true;
    for (let i = 1; i < n && inOrder; i++) inOrder = start[i - 1] <= start[i];
    if (inOrder) return { start: start.slice(0, n), end: end.slice(0, n), id: id.slice(0, n) };
    const order = Uint32Array.from({ length: n }, (_, i) => i).sort((a, b) => (start[a] < start[b] ? -1 : start[a] > start[b] ? 1 : 0)), pick = (from, Type) => { const out = new Type(n); for (let i = 0; i < n; i++) out[i] = from[order[i]]; return out; };
    return { start: pick(start, this.Type), end: pick(end, this.Type), id: pick(id, Uint32Array) };
  }
}
const top64 = ip => v6Groups(plainIp(ip)).slice(0, 4).reduce((n, g) => n * 65536n + BigInt(g), 0n);

/** Whether a time zone is one of the country's own (from the ICU data in Node); null when that cannot be told. */
export function zoneFitsCountry(zone, country) {
  try {
    const locale = new Intl.Locale(`und-${country}`);
    const zones = locale.getTimeZones?.() ?? locale.timeZones;
    if (!zones?.length) return null;
    const canon = z => new Intl.DateTimeFormat('en', { timeZone: z }).resolvedOptions().timeZone;
    return zones.map(canon).includes(canon(zone));
  } catch { return null; }
}
