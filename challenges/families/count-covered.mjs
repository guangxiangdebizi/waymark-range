import { hsl, moved } from '../src/paint.mjs';
import { SHAPES } from '../src/shapes.mjs';
import { PLAIN, ground, ink, outlined, range, scatter, speckle } from '../src/draw-a.mjs';
import { sameNumber } from '../src/judge-a.mjs';

const W = 320, H = 220;
/** Two kinds of shape are to be counted together, among others, and a cover one can see through lies over a part of them. */
export default {
  id: 'count-covered', group: 'count', mode: 'type', skills: ['see', 'count', 'tell apart'], senses: ['sight'], instead: 'hear-count',
  like: { 'Next-Gen CAPTCHAs': 'Occluded Pattern Counting' },
  // `wanted`: at most so many of both kinds together. `dim` 0..1: how much a cover hides.
  levels: [{ wanted: 7, others: 2, r: 24, covers: 1, dim: .4, noise: 0 }, { wanted: 9, others: 5, r: 19, covers: 1, dim: .5, noise: 8 }, { wanted: 12, others: 9, r: 16, covers: 2, dim: .58, noise: 14 }, { wanted: 15, others: 13, r: 13.5, covers: 2, dim: .66, noise: 18 }, { wanted: 18, others: 18, r: 11.5, covers: 3, dim: .72, noise: 22 }],
  make({ rng, set, style }) {
    const [a, b, ...rest] = rng.shuffle(PLAIN), sum = rng.int(Math.ceil(set.wanted / 3), set.wanted), first = rng.int(1, sum - 1), names = [...Array(first).fill(a), ...Array(sum - first).fill(b), ...range(set.others + set.wanted - sum).map(() => rng.pick(rest.slice(0, 4)))], p = ground(rng, style, W, H, .45);
    scatter(rng, names.length, W, H, set.r, { gap: 3 }).forEach(([x, y], i) => outlined(p, names[i], x, y, set.r * .95, hsl(rng.int(0, 359), .65, style.dark ? .62 : .45), ink(style, .8), { turn: rng.next() * 6.28 }));
    // Covers are rounded and of one colour, like nothing that is asked for. They stand beside one another: two over one shape would hide it.
    const body = SHAPES.square.flatMap(([x, y], k, all) => range(6).map(t => { const n = all[(k + 1) % 4], u = x + (n[0] - x) * t / 6, v = y + (n[1] - y) * t / 6, m = 1 / (u ** 4 + v ** 4) ** .25; return [u * m, v * m * (.45 + .35 * set.covers)]; })), room = W / set.covers;
    for (let i = 0; i < set.covers; i++) p.polygon(moved(body, room * (i + .5), H / 2 + rng.int(-30, 30), { scale: Math.min(100, room / 2 / 1.2), turn: (rng.next() - .5) * .3 }), hsl(rng.int(0, 359), .3, style.dark ? .34 : .68, set.dim));
    return { ask: { key: 'count-covered', values: { a: `shape.${a}`, b: `shape.${b}` } }, view: { picture: { src: 'picture', w: W, h: H }, kind: 'number' }, assets: { picture: speckle(p, rng, set.noise).png() }, truth: { sum } };
  },
  judge: (answer, truth) => sameNumber(answer, truth.sum),
  solve: truth => String(truth.sum),
  guess: (_view, rng) => String(rng.int(3, 14)),
};
