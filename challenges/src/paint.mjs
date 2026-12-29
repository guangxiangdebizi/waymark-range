// A small painter without a library: pictures are made on the server, so that a page never holds the shapes, only pixels.
import { deflateSync } from 'node:zlib';

const crcTable = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
const crc = buffer => { let c = 0xffffffff; for (const b of buffer) c = crcTable[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => { const out = Buffer.alloc(12 + data.length); out.writeUInt32BE(data.length, 0); out.write(type, 4, 'latin1'); data.copy(out, 8); out.writeUInt32BE(crc(out.subarray(4, 8 + data.length)), 8 + data.length); return out; };

/** '#rrggbb', [r, g, b] or [r, g, b, a 0..1] -> [r, g, b, a]. */
export function colour(value) {
  if (Array.isArray(value)) return value.length > 3 ? value : [...value, 1];
  const n = parseInt(value.slice(1), 16);
  return [n >> 16, (n >> 8) & 255, n & 255, 1];
}
export function hsl(h, s, l, a = 1) {
  const f = n => { const k = (n + h / 30) % 12; return Math.round(255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)))); };
  return [f(0), f(8), f(4), a];
}

const FINE = 4; // samples a pixel in each direction

export class Picture {
  constructor(width, height, background = [255, 255, 255, 1]) {
    this.width = width; this.height = height; this.data = new Uint8ClampedArray(width * height * 4);
    const c = colour(background); if (c[3]) for (let i = 0; i < this.data.length; i += 4) { this.data[i] = c[0]; this.data[i + 1] = c[1]; this.data[i + 2] = c[2]; this.data[i + 3] = 255 * c[3]; }
  }
  dot(x, y, [r, g, b, a = 1], cover = 1) {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return;
    const i = (y * this.width + x) * 4, d = this.data, over = a * cover, under = d[i + 3] / 255 * (1 - over), all = over + under;
    if (!all) return;
    d[i] = (r * over + d[i] * under) / all; d[i + 1] = (g * over + d[i + 1] * under) / all; d[i + 2] = (b * over + d[i + 2] * under) / all; d[i + 3] = all * 255;
  }
  /** One or several outlines (even-odd), [[x, y], ...]. `fill` is a colour or (x, y) => colour. */
  polygon(points, fill) {
    const loops = typeof points[0][0] === 'number' ? [points] : points, paint = typeof fill === 'function' ? fill : (c => () => c)(colour(fill));
    let top = Infinity, bottom = -Infinity; for (const loop of loops) for (const [, y] of loop) { top = Math.min(top, y); bottom = Math.max(bottom, y); }
    const cover = this.cover ??= new Float64Array(this.width + 1); // one row, used again: a map for each row took most of the time
    for (let y = Math.max(0, Math.floor(top)); y <= Math.min(this.height - 1, Math.ceil(bottom)); y++) {
      let low = this.width, high = -1;
      for (let s = 0; s < FINE; s++) {
        const at = y + (s + .5) / FINE, cuts = [];
        for (const loop of loops) for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) { const [ax, ay] = loop[j], [bx, by] = loop[i]; if ((ay > at) !== (by > at)) cuts.push(ax + (at - ay) / (by - ay) * (bx - ax)); }
        cuts.sort((a, b) => a - b);
        for (let k = 0; k + 1 < cuts.length; k += 2) {
          const from = Math.max(0, cuts[k]), to = Math.min(this.width, cuts[k + 1]);
          for (let x = Math.floor(from); x < to; x++) { cover[x] += (Math.min(to, x + 1) - Math.max(from, x)) / FINE; if (x < low) low = x; if (x > high) high = x; }
        }
      }
      for (let x = low; x <= high; x++) if (cover[x]) { this.dot(x, y, paint(x, y), Math.min(1, cover[x])); cover[x] = 0; }
    }
    return this;
  }
  circle(x, y, r, fill) { return this.polygon(ring(x, y, r), fill); }
  rect(x, y, w, h, fill) { return this.polygon([[x, y], [x + w, y], [x + w, y + h], [x, y + h]], fill); }
  /** A line of some width with round ends; closed when it returns to its start. */
  line(points, width, fill) {
    for (let i = 0; i + 1 < points.length; i++) { const [a, b] = points[i], [c, d] = points[i + 1], n = Math.hypot(c - a, d - b) || 1, px = -(d - b) / n * width / 2, py = (c - a) / n * width / 2; this.polygon([[a + px, b + py], [c + px, d + py], [c - px, d - py], [a - px, b - py]], fill); }
    if (width > 2.5) for (const [x, y] of points) this.circle(x, y, width / 2, fill);
    return this;
  }
  /** Another picture on this one: moved, turned (radians, about its middle) and scaled. `x`, `y` say where its middle goes. */
  put(other, x, y, { turn = 0, scale = 1, alpha = 1 } = {}) {
    const c = Math.cos(-turn) / scale, s = Math.sin(-turn) / scale, reach = Math.hypot(other.width, other.height) / 2 * scale + 1;
    for (let py = Math.max(0, Math.floor(y - reach)); py < Math.min(this.height, y + reach); py++) for (let px = Math.max(0, Math.floor(x - reach)); px < Math.min(this.width, x + reach); px++) {
      const dx = px + .5 - x, dy = py + .5 - y, got = other.at(dx * c - dy * s + other.width / 2 - .5, dx * s + dy * c + other.height / 2 - .5);
      if (got[3] > 0) this.dot(px, py, got, alpha);
    }
    return this;
  }
  /** Colour between pixels, [r, g, b, a 0..1]. */
  at(x, y) {
    const x0 = Math.floor(x), y0 = Math.floor(y), out = [0, 0, 0, 0];
    for (const [ix, iy, w] of [[x0, y0, (x0 + 1 - x) * (y0 + 1 - y)], [x0 + 1, y0, (x - x0) * (y0 + 1 - y)], [x0, y0 + 1, (x0 + 1 - x) * (y - y0)], [x0 + 1, y0 + 1, (x - x0) * (y - y0)]]) {
      if (w <= 0 || ix < 0 || iy < 0 || ix >= this.width || iy >= this.height) continue;
      const i = (iy * this.width + ix) * 4, a = this.data[i + 3] / 255 * w; out[0] += this.data[i] * a; out[1] += this.data[i + 1] * a; out[2] += this.data[i + 2] * a; out[3] += a;
    }
    return out[3] ? [out[0] / out[3], out[1] / out[3], out[2] / out[3], out[3]] : out;
  }
  crop(x, y, width, height) { const out = new Picture(width, height, [0, 0, 0, 0]); for (let j = 0; j < height; j++) for (let i = 0; i < width; i++) { const sx = x + i, sy = y + j; if (sx < 0 || sy < 0 || sx >= this.width || sy >= this.height) continue; const a = (sy * this.width + sx) * 4; out.data.set(this.data.subarray(a, a + 4), (j * width + i) * 4); } return out; }
  /** Keep only what lies inside the outline. */
  cut(points) { const mask = new Picture(this.width, this.height, [0, 0, 0, 0]).polygon(points, [0, 0, 0, 1]); for (let i = 3; i < this.data.length; i += 4) this.data[i] = this.data[i] * mask.data[i] / 255; return this; }
  /** Every pixel through f(r, g, b, x, y) -> [r, g, b]. */
  each(f) { for (let i = 0, p = 0; i < this.data.length; i += 4, p++) { const [r, g, b] = f(this.data[i], this.data[i + 1], this.data[i + 2], p % this.width, Math.floor(p / this.width)); this.data[i] = r; this.data[i + 1] = g; this.data[i + 2] = b; } return this; }
  /** Pixels taken from elsewhere: f(x, y) -> [x, y] in this picture. For waves and swirls. */
  bend(f) { const from = this.copy(); for (let y = 0; y < this.height; y++) for (let x = 0; x < this.width; x++) { const [sx, sy] = f(x, y), [r, g, b, a] = from.at(Math.min(this.width - 1, Math.max(0, sx)), Math.min(this.height - 1, Math.max(0, sy))), i = (y * this.width + x) * 4; this.data[i] = r; this.data[i + 1] = g; this.data[i + 2] = b; this.data[i + 3] = a * 255; } return this; }
  copy() { const out = new Picture(this.width, this.height, [0, 0, 0, 0]); out.data.set(this.data); return out; }
  png() {
    const rows = Buffer.alloc((this.width * 4 + 1) * this.height), head = Buffer.alloc(13);
    for (let y = 0; y < this.height; y++) Buffer.from(this.data.buffer, y * this.width * 4, this.width * 4).copy(rows, y * (this.width * 4 + 1) + 1);
    head.writeUInt32BE(this.width, 0); head.writeUInt32BE(this.height, 4); head.set([8, 6, 0, 0, 0], 8);
    return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(rows, { level: 6 })), chunk('IEND', Buffer.alloc(0))]);
  }
}

export const ring = (x, y, r, n = Math.max(16, Math.ceil(r * 1.6)), from = 0) => Array.from({ length: n }, (_, i) => [x + r * Math.cos(from + i / n * 2 * Math.PI), y + r * Math.sin(from + i / n * 2 * Math.PI)]);
export const moved = (points, x, y, { turn = 0, scale = 1, flip = false } = {}) => points.map(([a, b]) => { const u = (flip ? -a : a) * scale, v = b * scale; return [x + u * Math.cos(turn) - v * Math.sin(turn), y + u * Math.sin(turn) + v * Math.cos(turn)]; });

/** Frames one under another in a single picture; the page plays them. */
export function sheet(frames) { const { width, height } = frames[0], out = new Picture(width, height * frames.length, [0, 0, 0, 0]); frames.forEach((f, i) => out.data.set(f.data, i * width * height * 4)); return out; }

/** Sound: samples -1..1 -> a WAV file. */
export function wav(samples, rate = 16000) {
  const out = Buffer.alloc(44 + samples.length * 2);
  out.write('RIFF', 0, 'latin1'); out.writeUInt32LE(36 + samples.length * 2, 4); out.write('WAVEfmt ', 8, 'latin1'); out.writeUInt32LE(16, 16); out.writeUInt16LE(1, 20); out.writeUInt16LE(1, 22);
  out.writeUInt32LE(rate, 24); out.writeUInt32LE(rate * 2, 28); out.writeUInt16LE(2, 32); out.writeUInt16LE(16, 34); out.write('data', 36, 'latin1'); out.writeUInt32LE(samples.length * 2, 40);
  samples.forEach((s, i) => out.writeInt16LE(Math.round(Math.max(-1, Math.min(1, s)) * 32767), 44 + i * 2)); return out;
}
