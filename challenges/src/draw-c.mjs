// What the kinds that are watched or listened to share. In the first part a figure is there only as long as it moves: every single
// frame is chance to the last dot, inside the figure, outside it and along its edge. test/motion.test.mjs holds the kinds to that.
import { Picture, hsl } from './paint.mjs';

/** Pixels a dot is wide. Dots lie on a grid and move by whole dots: half a dot at an edge would give the edge away. */
export const DOT = 2;
/** Which dots belong to a figure: `draw` paints it on a picture where a pixel is a dot. */
export function mask(w, h, draw) { const p = new Picture(w, h, [0, 0, 0, 0]); draw(p); return Uint8Array.from({ length: w * h }, (_, i) => (p.data[i * 4 + 3] > 127 ? 1 : 0)); }

/** Dots that stream by [dx, dy] a frame. `keep` is the share of them that goes along; the others are thrown anew with each frame. */
function stream(rng, w, h, [dx, dy], frames, keep, lit) {
  const fresh = () => (rng.next() < lit ? 1 : 0), out = [Uint8Array.from({ length: w * h }, fresh)];
  while (out.length < frames) { const last = out.at(-1), next = new Uint8Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const sx = x - dx, sy = y - dy; next[y * w + x] = sx >= 0 && sy >= 0 && sx < w && sy < h && (keep === 1 || rng.next() < keep) ? last[sy * w + sx] : fresh(); } out.push(next); }
  return out;
}
/** A figure whose dots stream one way on a ground that streams another way. Frames as lists of 0 and 1. */
export function streaming(rng, { w, h, frames, keep, figure, way, ground, lit = .5 }) {
  const inside = stream(rng, w, h, way, frames, keep, lit), outside = stream(rng, w, h, ground, frames, keep, lit);
  return inside.map((f, n) => f.map((v, i) => (figure[i] ? v : outside[n][i])));
}
/**
 * A figure that turns with its dots by `rate` radians a frame while the ground turns the other way. To turn dots on a grid some are
 * taken twice and some left out, which a still frame shows; the ground is turned as far as the figure so that it shows the same.
 */
export function turning(rng, { size, frames, keep, draw, rate, from = 0, lit = .5 }) {
  const wide = Math.ceil(size * 1.5) + 2, throwAll = () => Uint8Array.from({ length: wide * wide }, () => (rng.next() < lit ? 1 : 0)), inside = throwAll(), outside = throwAll(), out = [];
  for (let n = 0; n < frames; n++) {
    const figure = mask(size, size, p => draw(p, from + rate * n)), frame = new Uint8Array(size * size), c = Math.cos(rate * n + .4), s = Math.sin(rate * n + .4);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const i = y * size + x, dx = x + .5 - size / 2, dy = y + .5 - size / 2, way = figure[i] ? 1 : -1, sx = Math.floor(dx * c + dy * s * way + wide / 2), sy = Math.floor(-dx * s * way + dy * c + wide / 2);
      frame[i] = keep === 1 || rng.next() < keep ? (figure[i] ? inside : outside)[sy * wide + sx] : rng.next() < lit ? 1 : 0;
    }
    out.push(frame);
  }
  return out;
}
/** The four ways a field can stream, and the way back. */
export const WAYS = [[1, 0], [-1, 0], [0, 1], [0, -1]], back = ([x, y], by = 1) => [-x * by || 0, -y * by || 0];

/** How dots look in an epoch: colours of the ground and of the dots, and the share of dots that are lit. */
export const tones = style => ({ off: hsl(style.hue, .3, style.dark ? .13 : .95), on: hsl(style.hue, style.dark ? .35 : .4, style.dark ? .72 : .38), lit: { dots: .5, lines: .44, patches: .38, waves: .47 }[style.grain] });
/** Frames of dots under one another as one picture, `DOT` pixels a dot. `cut` draws lines between columns and rows of fields. */
export function film(frames, w, h, { on, off }, cut = null) {
  const out = new Picture(w * DOT, h * DOT * frames.length, [0, 0, 0, 0]), px = new Uint32Array(out.data.buffer), pack = ([r, g, b]) => ((255 << 24) | (b << 16) | (g << 8) | r) >>> 0, a = pack(on), b = pack(off), wide = w * DOT;
  frames.forEach((f, n) => { for (let y = 0; y < h; y++) { const line = (n * h + y) * DOT * wide; for (let x = 0; x < w; x++) px.fill(f[y * w + x] ? a : b, line + x * DOT, line + (x + 1) * DOT); for (let k = 1; k < DOT; k++) px.copyWithin(line + k * wide, line, line + wide); } });
  if (cut) { const c = pack(hsl(0, 0, .5)), tall = h * DOT; for (let i = 1; i < cut.columns; i++) { const x = Math.round(i * wide / cut.columns); for (let y = 0; y < out.height; y++) px.fill(c, y * wide + x - 1, y * wide + x + 1); } for (let n = 0; n < frames.length; n++) for (let i = 1; i < cut.rows; i++) { const y = n * tall + Math.round(i * tall / cut.rows); px.fill(c, (y - 1) * wide, (y + 1) * wide); } }
  return out;
}
/** Fields side by side: `fields[i]` are the frames of the i-th field, by rows. */
export function board(fields, size, columns) {
  const w = size * columns, rows = fields.length / columns;
  return fields[0].map((_, n) => { const out = new Uint8Array(w * size * rows); fields.forEach((f, i) => { const ox = i % columns * size, oy = Math.floor(i / columns) * size; for (let y = 0; y < size; y++) out.set(f[n].subarray(y * size, (y + 1) * size), (oy + y) * w + ox); }); return out; });
}
/** 0 and 1 as text, for a truth that is written down. */
export const packed = list => Array.from(list).join('');

/** A small round dot between pixels, without the cost of an outline: a film has thousands of them. */
export function speck(picture, x, y, r, fill) { for (let py = Math.floor(y - r - 1); py <= y + r + 1; py++) for (let px = Math.floor(x - r - 1); px <= x + r + 1; px++) { const cover = Math.min(1, r + .5 - Math.hypot(px + .5 - x, py + .5 - y)); if (cover > 0) picture.dot(px, py, fill, cover); } }
/** The plain ground of an epoch and three colours that stand out from it. */
export const plain = style => ({ ground: hsl(style.hue, .28, style.dark ? .17 : .93), soft: hsl(style.hue, .22, style.dark ? .3 : .82), ink: hsl(style.hue, .3, style.dark ? .85 : .25), main: hsl(style.second, .62, style.dark ? .64 : .46) });

// ---- sound ----
export const RATE = 16000;
/** What a tone is made of: [times its own frequency, how loud, how fast it dies away a second]. */
export const TIMBRES = { flute: [[1, 1, 0], [2, .12, 0]], bell: [[1, .7, 5], [2.76, .45, 8], [5.4, .25, 12]], reed: [[1, .6, 0], [3, .4, 0], [5, .3, 0], [7, .2, 0]], string: [[1, .8, 4], [2, .5, 6], [3, .35, 8], [4, .2, 10]] };
/** A sound that tones are laid into; two may sound at once. */
export class Sound {
  constructor(ms) { this.samples = new Float32Array(Math.ceil(ms / 1000 * RATE)); }
  tone(at, ms, f, { timbre = 'flute', loud = .5 } = {}) { const from = Math.round(at / 1000 * RATE), n = Math.round(ms / 1000 * RATE), parts = TIMBRES[timbre]; for (let i = 0; i < n && from + i < this.samples.length; i++) { const t = i / RATE, edge = Math.min(1, i / 120, (n - i) / 320); let v = 0; for (const [k, a, d] of parts) v += a * Math.exp(-d * t) * Math.sin(2 * Math.PI * f * k * t); this.samples[from + i] += v * edge * loud; } return this; }
  noise(rng, loud) { if (loud) for (let i = 0; i < this.samples.length; i++) this.samples[i] += (rng.next() - .5) * 2 * loud; return this; }
  get ms() { return Math.round(this.samples.length / RATE * 1000); }
}
/** Hz of a tone so many semitones above the one the epoch begins with. */
export const pitch = (style, semitones) => (300 + style.hue % 9 * 14) * 2 ** (semitones / 12);

/** Is the answer a list of places that was asked for? What "choose all" and "choose one" are judged by. */
export function places(answer, chosen) {
  if (!Array.isArray(answer) || answer.some(i => !Number.isInteger(i))) return { form: false };
  const got = [...new Set(answer)], off = got.filter(i => !chosen.includes(i)).length + chosen.filter(i => !got.includes(i)).length;
  return { right: off === 0, off };
}
