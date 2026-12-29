// What the kinds of this part share: grounds that follow the epoch, colours with names, places that do not overlap, soft curves.
import { Picture, hsl, moved, ring } from './paint.mjs';
import { SHAPES, THINGS, shape } from './shapes.mjs';

export const range = n => [...Array(n).keys()];
/** Hue, strength and lightness of colours that people name alike. `APART` leaves out orange, the one that is taken for its neighbours. */
export const COLOURS = { red: [2, .78, .47], orange: [27, .92, .53], yellow: [51, .92, .52], green: [138, .6, .36], blue: [214, .78, .48], purple: [286, .5, .48] };
export const APART = ['red', 'yellow', 'green', 'blue', 'purple'];
export const named = (name, a = 1) => hsl(...COLOURS[name], a);
/** Shapes that stay apart at any turn and at a small size: no diamond beside a square, no pentagon beside a circle. */
export const PLAIN = ['circle', 'square', 'triangle', 'star', 'cross', 'heart', 'moon', 'drop', 'arrow'];
/** What is written or drawn as a line on the ground of an epoch, and the colour of the ground itself. */
export const ink = ({ hue, dark }, a = 1) => hsl(hue, .45, dark ? .86 : .24, a);
export const base = ({ hue, dark }) => hsl(hue, .28, dark ? .17 : .94);
/** Four colours for a thing: its dark parts turn light where the ground is dark. */
export const paints = ({ dark }, h) => [hsl(h, .62, dark ? .6 : .47), hsl(h + 160, .55, dark ? .76 : .68), hsl(h, .2, dark ? .88 : .2), hsl(128, .45, dark ? .52 : .37)];

/** A picture with the ground of the epoch. `loud` 0..1 says how much the grain stands out. Its chance is a stream of its own: grains need
 * more or fewer numbers, and an epoch may change the look but not what is asked. */
export function ground(own, style, w, h, loud = .45) {
  const rng = own.look ??= own.fork('look');
  const p = new Picture(w, h, base(style)), mark = a => hsl(style.second, .35, style.dark ? .42 : .62, a * loud);
  if (style.grain === 'dots') for (let i = 0; i < w * h / 420; i++) p.circle(rng.int(0, w), rng.int(0, h), 1 + rng.next(), mark(1));
  if (style.grain === 'lines') { const step = rng.int(11, 17), lean = rng.int(-30, 30); for (let x = -30; x < w + 30; x += step) p.line([[x, 0], [x + lean, h]], 1, mark(1)); }
  if (style.grain === 'patches') for (let i = 0; i < w * h / 1800; i++) p.circle(rng.int(0, w), rng.int(0, h), rng.int(5, 16), mark(.4));
  if (style.grain === 'waves') { const step = rng.int(12, 18), k = 14 + rng.next() * 10, a = rng.next() * 6; for (let y = 0; y < h + 8; y += step) p.line(range(Math.ceil(w / 8) + 1).map(i => [i * 8, y + 4 * Math.sin(i * 8 / k + a)]), 1, mark(1)); }
  return p;
}
/** Grey noise over everything; `by` is the most a pixel changes. */
export const speckle = (p, rng, by) => (by ? p.each((r, g, b) => { const n = (rng.next() - .5) * 2 * by; return [r + n, g + n, b + n]; }) : p);

/** Places for things of radius `r` (one, or a list) that do not touch. When they do not fit, the gap shrinks before anything else. */
export function scatter(rng, n, w, h, r, { gap = 5, edge = 3 } = {}) {
  const size = i => (Array.isArray(r) ? r[i] : r);
  for (let round = 0; round < 200; round++) {
    const out = [], room = gap * Math.max(0, 1 - round / 60);
    for (let t = 0; out.length < n && t < 60 * n; t++) { const m = size(out.length) + edge, q = [rng.int(Math.ceil(m), Math.floor(w - m)), rng.int(Math.ceil(m), Math.floor(h - m))]; if (out.every((o, i) => Math.hypot(o[0] - q[0], o[1] - q[1]) >= size(i) + size(out.length) + room)) out.push(q); }
    if (out.length === n) return out;
  }
  throw new RangeError(`No room for ${n} things in ${w}x${h}`);
}

/** A shape with a thin line around it, so that a pale one stands out from a pale ground. */
export function outlined(p, name, x, y, r, fill, line, how = {}) { const o = moved(SHAPES[name], x, y, { scale: r, ...how }); return shape(p, name, x, y, r, fill, how).line([...o, o[0]], 1.2, line); }

/** Points of a soft curve through `points`: `fine` steps from each to the next. */
export function soft(points, { closed = false, fine = 8 } = {}) {
  const n = points.length, get = i => (closed ? points[(i + n) % n] : points[Math.max(0, Math.min(n - 1, i))]), out = [];
  for (let i = 0; i < (closed ? n : n - 1); i++) for (let k = 0; k < fine; k++) { const t = k / fine, [a, b, c, d] = [get(i - 1), get(i), get(i + 1), get(i + 2)]; out.push([0, 1].map(j => .5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t * t + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t ** 3))); }
  if (!closed) out.push(points.at(-1));
  return out;
}

/** A wide line along many close points, without the round joints of `line`: those take most of the time on a soft curve. A closed one
 * shows no place where it begins, which would give away how many there are. */
export function ribbon(p, points, width, fill, { closed = false } = {}) {
  const n = points.length, get = i => (closed ? points[(i + n) % n] : points[Math.max(0, Math.min(n - 1, i))]), h = width / 2;
  const side = points.map((_, i) => { const a = get(i - 1), b = get(i + 1), d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[0] - a[0]) / d, (b[1] - a[1]) / d]; });
  // Every piece reaches a little into the next, or a thin seam would show between two.
  for (let i = 0; i < (closed ? n : n - 1); i++) { const j = (i + 1) % n, [a, b, u, v] = [points[i], points[j], side[i], side[j]], r = closed || i + 2 < n ? .7 : 0; p.polygon([[a[0] - u[1] * h, a[1] + u[0] * h], [b[0] + v[0] * r - v[1] * h, b[1] + v[1] * r + v[0] * h], [b[0] + v[0] * r + v[1] * h, b[1] + v[1] * r - v[0] * h], [a[0] + u[1] * h, a[1] - u[0] * h]], fill); }
  return p;
}

const oval = (x, y, rx, ry, n = 22) => ring(0, 0, 1, n).map(([a, b]) => [x + a * rx, y + b * ry]), both = part => [part, part.map(([x, y]) => [-x, y])];
/** More things in the manner of THINGS, for questions about what a thing is good for. */
export const MORE = {
  bottle: [[0, [[-.16, -.9], [.16, -.9], [.16, -.5], [.4, -.2], [.4, .95], [-.4, .95], [-.4, -.2], [-.16, -.5]]], [1, [[-.4, .12], [.4, .12], [.4, .58], [-.4, .58]]], [2, [[-.2, -1], [.2, -1], [.2, -.78], [-.2, -.78]]]],
  bucket: [[2, [oval(0, -.25, .7, .68, 34), oval(0, -.25, .61, .59, 34)]], [0, [[-.74, -.25], [.74, -.25], [.52, .92], [-.52, .92]]], [1, oval(0, -.25, .74, .17)]],
  candle: [[0, [[-.24, -.25], [.24, -.25], [.24, .72], [-.24, .72]]], [2, [[-.035, -.45], [.035, -.45], [.035, -.22], [-.035, -.22]]], [1, SHAPES.drop.map(([x, y]) => [x * .24, y * .3 - .66])], [2, [[-.62, .7], [.62, .7], [.5, .94], [-.5, .94]]]],
  butterfly: [...both(oval(-.46, -.34, .46, .42)).map(o => [0, o]), ...both(oval(-.36, .42, .34, .34)).map(o => [1, o]), [2, oval(0, .04, .09, .62)], ...both([[-.02, -.5], [-.24, -.94], [-.16, -.96], [.04, -.52]]).map(o => [2, o])],
  scissors: [...[-.36, .36].map(x => [0, [ring(x, .64, .3, 20), ring(x, .64, .17, 16)]]), ...both([[-.3, .4], [-.14, .46], [.42, -.95], [.18, -.84]]).map(o => [2, o])],
  knife: [[2, [[-.14, .16], [.16, .16], [.16, .95], [-.14, .95]]], [1, [[-.14, .16], [.16, .16], [.16, -.95], [0, -.86], [-.12, -.6]]]],
};
/** Any thing of either list, with its middle at (x, y). */
export function draw(p, name, x, y, size, colours, how = {}) {
  for (const [part, outline] of MORE[name] ?? THINGS[name].parts) p.polygon(typeof outline[0][0] === 'number' ? moved(outline, x, y, { scale: size, ...how }) : outline.map(loop => moved(loop, x, y, { scale: size, ...how })), colours[part]);
  return p;
}
