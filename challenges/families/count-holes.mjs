import { hsl, moved } from '../src/paint.mjs';
import { SHAPES } from '../src/shapes.mjs';
import { ground, range, scatter, speckle } from '../src/draw-a.mjs';
import { sameNumber } from '../src/judge-a.mjs';

const W = 320, H = 220, BODIES = ['circle', 'square', 'hexagon', 'pentagon', 'heart', 'drop', 'triangle', 'diamond'];
const inside = (o, x, y) => { let c = false; for (let i = 0, j = o.length - 1; i < o.length; j = i++) if ((o[i][1] > y) !== (o[j][1] > y) && x < (o[j][0] - o[i][0]) * (y - o[i][1]) / (o[j][1] - o[i][1]) + o[i][0]) c = !c; return c; };
const rim = (o, x, y) => Math.min(...o.map(([ax, ay], i) => { const [bx, by] = o[(i + 1) % o.length], t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2 || 1))); return Math.hypot(ax + t * (bx - ax) - x, ay + t * (by - ay) - y); }));
/** Shapes with holes, through which the ground shows. Later there are painted spots as well, which are no holes, and bites out of the edge. */
export default {
  id: 'count-holes', group: 'count', mode: 'type', skills: ['see', 'count', 'tell apart'], senses: ['sight'], instead: 'hear-count',
  like: { 'Next-Gen CAPTCHAs': 'Hole Counting' },
  // `most` holes in one shape, `hole` is their radius.
  levels: [{ shapes: 3, most: 2, r: 44, hole: 8, spots: 0, bites: 0, noise: 0 }, { shapes: 4, most: 3, r: 40, hole: 7, spots: 0, bites: 0, noise: 8 }, { shapes: 5, most: 3, r: 36, hole: 6, spots: 4, bites: 0, noise: 14 }, { shapes: 6, most: 4, r: 33, hole: 5.5, spots: 6, bites: 4, noise: 18 }, { shapes: 8, most: 4, r: 28, hole: 5, spots: 9, bites: 7, noise: 24 }],
  make({ rng, set, style }) {
    const p = ground(rng, style, W, H, .7), share = n => { const out = Array(set.shapes).fill(0); for (let i = 0; i < n; i++) out[rng.int(0, set.shapes - 1)]++; return out.map(k => Math.min(k, 2)); }, spots = share(set.spots), bites = share(set.bites); let sum = 0;
    scatter(rng, set.shapes, W, H, set.r, { gap: 2, edge: 0 }).forEach(([x, y], i) => {
      const body = rng.pick(BODIES), o = moved(SHAPES[body], x, y, { scale: set.r, turn: rng.next() * 6.28 }), hue = rng.int(0, 359), marks = [];
      const place = (kind, r) => { for (let t = 0; t < 400; t++) { const q = [x + (rng.next() - .5) * 2 * set.r, y + (rng.next() - .5) * 2 * set.r]; if (inside(o, ...q) && rim(o, ...q) > r + 3 && marks.every(m => Math.hypot(m.q[0] - q[0], m.q[1] - q[1]) > m.r + r + 3)) { marks.push({ kind, r, q }); return true; } } return false; };
      // A bite is taken well out of the edge: its middle lies on it.
      for (let k = 0; k < bites[i]; k++) for (let t = 0; t < 100; t++) { const q = rng.pick(o), r = set.hole * 1.3; if (marks.every(m => Math.hypot(m.q[0] - q[0], m.q[1] - q[1]) > m.r + r + 6)) { marks.push({ kind: 'bite', r, q }); break; } }
      for (let k = rng.int(i ? 0 : 1, set.most); k > 0; k--) if (place('hole', set.hole * (.9 + rng.next() * .3))) sum++;
      for (let k = 0; k < spots[i]; k++) place('spot', set.hole);
      const away = marks.filter(m => m.kind !== 'spot'), fill = hsl(hue, .5, style.dark ? .6 : .5);
      p.polygon(o, (px, py) => [...fill.slice(0, 3), Math.max(0, Math.min(1, ...away.map(m => Math.hypot(px + .5 - m.q[0], py + .5 - m.q[1]) - m.r + .5)))]);
      for (const m of marks) if (m.kind === 'spot') p.circle(...m.q, m.r, hsl(hue + 170, .75, style.dark ? .8 : .3));
    });
    return { ask: { key: set.bites ? 'count-holes-bites' : set.spots ? 'count-holes-spots' : 'count-holes' }, view: { picture: { src: 'picture', w: W, h: H }, kind: 'number' }, assets: { picture: speckle(p, rng, set.noise).png() }, truth: { sum } };
  },
  judge: (answer, truth) => sameNumber(answer, truth.sum),
  solve: truth => String(truth.sum),
  guess: (_view, rng) => String(rng.int(2, 14)),
};
