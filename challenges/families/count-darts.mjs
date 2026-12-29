import { hsl, ring } from '../src/paint.mjs';
import { write } from '../src/shapes.mjs';
import { ground, ink, range, speckle } from '../src/draw-a.mjs';
import { sameNumber } from '../src/judge-a.mjs';

const SIDE = 280, MID = SIDE / 2, R = 104;
/** A round board of our own: some sectors with a number each, and later a ring that counts double. What do the darts add up to? */
export default {
  id: 'count-darts', group: 'count', mode: 'type', skills: ['see', 'read', 'reason'], senses: ['sight'], instead: 'hear-count',
  like: { 'Open CaptchaWorld': 'Dart Count' },
  // Numbers up to `top`. `clear`: px between a point and the nearest line, so that nobody has to argue about it.
  levels: [{ sectors: 5, darts: 2, top: 9, ring: 0, clear: 12, noise: 0 }, { sectors: 6, darts: 3, top: 9, ring: 0, clear: 10, noise: 10 }, { sectors: 7, darts: 3, top: 12, ring: 1, clear: 8, noise: 16 }, { sectors: 8, darts: 4, top: 15, ring: 1, clear: 7, noise: 22 }, { sectors: 10, darts: 5, top: 20, ring: 1, clear: 6, noise: 30 }],
  make({ rng, set, style }) {
    const p = ground(rng, style, SIDE, SIDE, .4), n = set.sectors, from = rng.next() * 6.28, one = 2 * Math.PI / n, numbers = rng.shuffle(range(set.top).map(i => i + 1)).slice(0, n), hue = rng.int(0, 359), dark = ink(style), inner = [44, 66], tip = [], at = [];
    const wedge = (i, a, b) => [...range(13).map(k => [MID + a * Math.cos(from + (i + k / 12) * one), MID + a * Math.sin(from + (i + k / 12) * one)]), ...range(13).reverse().map(k => [MID + b * Math.cos(from + (i + k / 12) * one), MID + b * Math.sin(from + (i + k / 12) * one)])];
    for (const i of range(n)) { const l = i === n - 1 && n % 2 ? .74 : i % 2 ? .66 : .84; p.polygon(wedge(i, 0, R), hsl(hue, .32, style.dark ? l - .36 : l)); if (set.ring) p.polygon(wedge(i, ...inner), hsl(hue + 150, .6, style.dark ? .4 : .55)); p.line([[MID, MID], [MID + R * Math.cos(from + i * one), MID + R * Math.sin(from + i * one)]], 1.6, dark); const a = from + (i + .5) * one; at.push([MID + (R + 18) * Math.cos(a), MID + (R + 18) * Math.sin(a)]); [...String(numbers[i])].forEach((c, k, all) => write(p, c, MID + (R + 18) * Math.cos(a) + (k - (all.length - 1) / 2) * 13, MID + (R + 18) * Math.sin(a), 11, dark, { width: 2.2 })); }
    for (const r of set.ring ? [...inner, R] : [R]) { const o = ring(MID, MID, r, 60); p.line([...o, o[0]], 1.6, dark); }
    // A dart may hide neither a number nor the point of another.
    let sum = 0; const along = ([x, y, lean], d) => [x + d * Math.sin(lean), y - d * Math.cos(lean)], hides = (dart, [x, y], room) => [8, 16, 24, 32, 40, 48].some(d => { const q = along(dart, d); return Math.hypot(q[0] - x, q[1] - y) < room; });
    for (let t = 1; tip.length < set.darts; t++) {
      // The first darts may leave no room for the last.
      if (t % 300 === 0) { tip.length = 0; sum = 0; }
      const i = rng.int(0, n - 1), a = from + (i + rng.next()) * one, r = 14 + rng.next() * (R - 14), x = MID + r * Math.cos(a), y = MID + r * Math.sin(a), side = Math.min(...[i, i + 1].map(k => { const d = Math.abs(a - from - k * one); return d > Math.PI / 2 ? r : r * Math.sin(d); }));
      if (side < set.clear || [...(set.ring ? inner : []), R].some(k => Math.abs(k - r) < set.clear) || tip.some(t => Math.hypot(t[0] - x, t[1] - y) < 20)) continue;
      const dart = [x, y, rng.next() * 2.4 - 1.2]; if (at.some(q => hides(dart, q, 19)) || tip.some(t => hides(dart, t, 11) || hides(t, dart, 11))) continue;
      tip.push(dart); sum += numbers[i] * (set.ring && r > inner[0] && r < inner[1] ? 2 : 1);
    }
    // The point, which decides, has a light ring around it.
    for (const dart of tip) { const lean = dart[2], to = d => along(dart, d), h = rng.int(0, 359), [fx, fy] = to(38), wide = [Math.cos(lean) * 7, Math.sin(lean) * 7]; p.line([to(0), to(38)], 2.4, hsl(0, 0, style.dark ? .85 : .12)); p.line([to(12), to(26)], 5, hsl(h, .3, style.dark ? .7 : .3)); p.polygon([to(28), [fx + wide[0], fy + wide[1]], [to(48)[0] + wide[0], to(48)[1] + wide[1]], to(43), [to(48)[0] - wide[0], to(48)[1] - wide[1]], [fx - wide[0], fy - wide[1]]], hsl(h, .8, .5)); }
    for (const [x, y] of tip) { p.circle(x, y, 4.6, [255, 255, 255, 1]); p.circle(x, y, 2.8, [20, 20, 20, 1]); }
    return { ask: { key: set.ring ? 'count-darts-ring' : 'count-darts' }, view: { picture: { src: 'picture', w: SIDE, h: SIDE }, kind: 'number' }, assets: { picture: speckle(p, rng, set.noise).png() }, truth: { sum } };
  },
  judge: (answer, truth) => sameNumber(answer, truth.sum),
  solve: truth => String(truth.sum),
  guess: (_view, rng) => String(rng.int(8, 35)),
};
