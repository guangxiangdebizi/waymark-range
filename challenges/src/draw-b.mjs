// What the kinds of this part share: grounds that follow the epoch, curves, solids seen from a corner, and judging of places.
import { Picture, hsl, moved } from './paint.mjs';
import { SHAPES, THINGS, thing } from './shapes.mjs';

export const range = n => [...Array(n).keys()];
/** Colours that belong together at one epoch. `ink` is for what must be read, `mark` for the one thing that matters. */
export const tones = ({ hue, second, dark }) => ({ ground: hsl(hue, .3, dark ? .16 : .94), panel: hsl(hue, .22, dark ? .27 : .85), ink: hsl(hue, .5, dark ? .84 : .24), soft: hsl(hue, .25, dark ? .5 : .62), mark: hsl(second, .7, dark ? .62 : .42) });
/** Hues that keep their names when a face lies in the shade: no orange beside yellow, no cyan beside blue. */
export const HUES = [2, 48, 130, 212, 285];
/** The ground of an epoch. It is quiet: what makes a level hard is written in the level, not here. */
export function ground(p, rng, { hue, second, dark, grain }, strength = 1) {
  const { width: w, height: h } = p, tint = a => hsl(second, .35, dark ? .36 : .72, a * strength);
  if (grain === 'dots') for (let i = 0; i < w * h / 420; i++) p.rect(rng.int(0, w), rng.int(0, h), 2, 2, tint(.55));
  if (grain === 'lines') for (let x = rng.int(0, 12); x < w + h; x += 15) p.line([[x, 0], [x - h, h]], 1, tint(.5));
  if (grain === 'patches') for (let i = 0; i < w * h / 1500; i++) p.circle(rng.int(0, w), rng.int(0, h), rng.int(6, 18), hsl(second, .3, dark ? .26 : .84, .5 * strength));
  if (grain === 'waves') for (let y = rng.int(0, 10); y < h + 6; y += 13) p.line(range(Math.ceil(w / 8) + 1).map(i => [i * 8, y + 3 * Math.sin(i / 2 + y)]), 1, tint(.5));
  return p;
}
/** Paints with what another picture of the same size shows at the same place: a hole through to it. */
export const through = other => (x, y) => { const i = (y * other.width + x) * 4; return [other.data[i], other.data[i + 1], other.data[i + 2], 1]; };
/** The four colours a thing is drawn in, from one hue. */
export const palette = (h, dark = false) => [hsl(h, .55, dark ? .6 : .48), hsl(h + 150, .5, dark ? .78 : .7), hsl(h, .25, dark ? .9 : .2), hsl(130, .4, dark ? .55 : .4)];
export const outlined = (p, name, x, y, size, fill, edge, width = 1.6, how = {}) => { const o = moved(SHAPES[name], x, y, { scale: size, ...how }); return p.polygon(o, fill).line([...o, o[0]], width, edge); };

// ---- places in a grid ----
export const someOf = (rng, n, count) => rng.shuffle(range(n)).slice(0, count).sort((a, b) => a - b);
export const judgePlaces = (answer, truth) => { if (!Array.isArray(answer) || answer.some(i => !Number.isInteger(i))) return { form: false }; const got = [...new Set(answer)].sort((a, b) => a - b); return { right: got.join() === truth.chosen.join(), off: got.filter(i => !truth.chosen.includes(i)).length + truth.chosen.filter(i => !got.includes(i)).length }; };
export const guessPlaces = part => (view, rng) => { const got = view.tiles.map((_, i) => i).filter(() => rng.chance(part)); return got.length ? got : [rng.int(0, view.tiles.length - 1)]; };
export const judgeText = (answer, truth) => { if (typeof answer !== 'string') return { form: false }; const got = answer.replace(/\s+/g, '').toUpperCase(); return { right: got === truth.text, off: [...truth.text].filter((c, i) => got[i] !== c).length }; };
/** What is still to be seen of outlines that lie on one another, the first one hindmost: `seen[i]` as a share of outline i, `under(i, j)` the share of i that j covers. Counted at every second pixel, for a kind asks this many times before it draws once. */
export function stacked(w, h, outlines) {
  const W = w >> 1, H = h >> 1, masks = outlines.map(o => { const m = new Uint8Array(W * H); for (let y = 0; y < H; y++) { const at = 2 * y + 1, cuts = []; for (let i = 0, j = o.length - 1; i < o.length; j = i++) if ((o[j][1] > at) !== (o[i][1] > at)) cuts.push(o[j][0] + (at - o[j][1]) / (o[i][1] - o[j][1]) * (o[i][0] - o[j][0])); cuts.sort((a, b) => a - b); for (let k = 0; k + 1 < cuts.length; k += 2) for (let x = Math.max(0, Math.ceil(cuts[k] / 2 - .5)); x < W && 2 * x + 1 < cuts[k + 1]; x++) m[y * W + x] = 1; } return m; });
  const count = f => { let n = 0; for (let i = 0; i < W * H; i++) if (f(i)) n++; return n; }, whole = masks.map(m => Math.max(1, count(i => m[i])));
  return { seen: masks.map((m, k) => { const above = masks.slice(k + 1); return count(i => m[i] && !above.some(a => a[i])) / whole[k]; }), under: (a, b) => count(i => masks[a][i] && masks[b][i]) / whole[a] };
}
const inside = (o, [x, y]) => { let into = false; for (let i = 0, j = o.length - 1; i < o.length; j = i++) if ((o[j][1] > y) !== (o[i][1] > y) && x < o[j][0] + (y - o[j][1]) / (o[i][1] - o[j][1]) * (o[i][0] - o[j][0])) into = !into; return into; };
/** Whether the hindmost outline can still be named: at most `part` of its corners, or one, lie under the others. Area alone does not say it: a cross without two arms is a bar, a moon without its horns a circle. */
export function plain([o, ...above], part) {
  const sharp = o.filter(([x, y], i) => { const [a, b] = o.at(i - 1), [c, d] = o[(i + 1) % o.length], turn = Math.abs(Math.atan2(d - y, c - x) - Math.atan2(y - b, x - a)); return Math.min(turn, 2 * Math.PI - turn) > .6; });
  return !sharp.length || sharp.filter(p => above.some(a => inside(a, p))).length <= Math.max(1, part * sharp.length);
}
/** A plain box on whole pixels: many of them, and none needs soft edges. */
export const block = (p, x, y, w, h, fill) => { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) p.dot(Math.round(x) + i, Math.round(y) + j, fill); return p; };

// ---- curves ----
/** A smooth line through all the points, with a point about every `gap` pixels. */
export function smooth(points, gap = 5) {
  const at = i => points[Math.max(0, Math.min(points.length - 1, i))], out = [points[0]];
  for (let i = 0; i + 1 < points.length; i++) { const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)], n = Math.max(2, Math.round(Math.hypot(c[0] - b[0], c[1] - b[1]) / gap)); for (let k = 1; k <= n; k++) { const t = k / n; out.push([0, 1].map(j => .5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t * t + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t ** 3))); } }
  return out;
}
/** Nearest place on a line of points: how far away it is and how far along, 0 to 1 by the number of points, as the page counts it on a track. */
export function nearest(line, [x, y]) {
  let best = { off: line.length ? Math.hypot(line[0][0] - x, line[0][1] - y) : Infinity, along: 0 };
  for (let i = 0; i + 1 < line.length; i++) { const [a, b] = line[i], u = line[i + 1][0] - a, v = line[i + 1][1] - b, f = Math.max(0, Math.min(1, ((x - a) * u + (y - b) * v) / (u * u + v * v || 1))), off = Math.hypot(a + f * u - x, b + f * v - y); if (off < best.off) best = { off, along: (i + f) / (line.length - 1) }; }
  return best;
}
/** Where a piece stands on a track at a value of the knob: the same sum as on the page. */
export const onTrack = (track, value) => { const s = value * (track.length - 1), i = Math.min(track.length - 2, Math.floor(s)), f = s - i; return [0, 1].map(j => track[i][j] + (track[i + 1][j] - track[i][j]) * f); };
export const isShare = value => typeof value === 'number' && value >= 0 && value <= 1;

// ---- a picture with something in every part of it ----
/** Things in a grid over a ground that changes across the picture. Every part differs from every other. */
export function patchwork(p, rng, { hue, dark }, columns, rows, size) {
  const w = p.width / columns, h = p.height / rows, names = rng.shuffle(Object.keys(THINGS)), turn = rng.int(0, 359);
  p.each((_r, _g, _b, x, y) => hsl(hue + 360 + x / p.width * 60, .35, (dark ? .24 : .74) + y / p.height * .12));
  const spots = range(columns * rows).map(i => [w * (i % columns + .5) + rng.int(-5, 5), h * (Math.floor(i / columns) + .5) + rng.int(-5, 5)]);
  spots.forEach(([x, y], i) => { p.circle(x, y, size * 1.15, hsl(turn + i * 67, .35, dark ? .36 : .88)); thing(p, names[i % names.length], x, y, size, palette(turn + i * 67 + 40, dark), { turn: (rng.next() - .5) * .3 }); });
  return spots;
}

// ---- solids: x to the right, y down, z away. A picture on a face is given by its way right and its way down, so that it can be turned but never mirrored. ----
export const plus = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k], minus = a => [-a[0], -a[1], -a[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
/** The 24 ways to put down a cube, as three rows. The first four turn it about the upright axis only. */
export const TURNS = (() => { const units = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].flatMap(u => [u, minus(u)]), all = units.flatMap(a => units.filter(b => dot(a, b) === 0).map(b => [a, b, cross(a, b)])); return all.sort((m, n) => n[1][1] - m[1][1]); })();
export const turned = (m, v) => m.map(row => dot(row, v));
/** Looks at the middle from above: `yaw` 0 sees the front, 45 degrees sees front and right side alike. */
export function camera(yaw, pitch, x, y, scale) {
  const eye = [Math.sin(yaw) * Math.cos(pitch), -Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)], right = [Math.cos(yaw), 0, Math.sin(yaw)], down = cross(minus(eye), right);
  return { eye, flat: v => [x + scale * dot(v, right), y + scale * dot(v, down)], far: v => -dot(v, eye), scale };
}
export const SIDES = [[[0, 0, -1], [1, 0, 0], [0, 1, 0]], [[1, 0, 0], [0, 0, 1], [0, 1, 0]], [[0, -1, 0], [1, 0, 0], [0, 0, -1]], [[0, 0, 1], [-1, 0, 0], [0, 1, 0]], [[-1, 0, 0], [0, 0, -1], [0, 1, 0]], [[0, 1, 0], [1, 0, 0], [0, 0, 1]]].map(([out, right, down]) => ({ out, right, down }));
/** An outline that lies on a face of a unit cube with its middle at `middle`, -1..1 across the face. */
export const onFace = (cam, middle, { out, right, down }, outline, size = 1) => outline.map(([a, b]) => cam.flat(plus(plus(plus(middle, out, .5), right, a * size / 2), down, b * size / 2)));
export const FACE = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
/** The faces of a cube that are to be seen, each through `paint(outline, side)`. */
export const cube = (cam, middle, paint) => { for (const side of SIDES) if (dot(side.out, cam.eye) > 1e-6) paint(onFace(cam, middle, side, FACE), side); };
/** Smallest outline with no dent around points. */
export function hull(points) {
  const s = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]), turn = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]), half = list => { const out = []; for (const p of list) { while (out.length > 1 && turn(out.at(-2), out.at(-1), p) <= 0) out.pop(); out.push(p); } out.pop(); return out; };
  return [...half(s), ...half(s.reverse())];
}
