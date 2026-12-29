import { THINGS, thing } from '../src/shapes.mjs';
import { ground, paints, range, speckle } from '../src/draw-a.mjs';

const lines = n => [...range(n).map(r => range(n).map(c => r * n + c)), ...range(n).map(c => range(n).map(r => r * n + c)), range(n).map(i => i * n + i), range(n).map(i => i * n + n - 1 - i)];
/** How many alike the best line holds. */
const best = (kinds, n) => Math.max(...lines(n).map(l => Math.max(...l.map(i => l.filter(j => kinds[j] === kinds[i]).length))));
const exchanged = (list, a, b) => { const out = [...list]; [out[a], out[b]] = [out[b], out[a]]; return out; };
/** How many exchanges of two make a line. */
const ways = (kinds, n) => range(n * n).flatMap(a => range(a).map(b => best(exchanged(kinds, a, b), n) === n)).filter(Boolean).length;
/** A square of pictures, one exchange away from a line of the same thing. More than one exchange may do: what counts is that a line is there. */
export default {
  id: 'swap-line', group: 'move', mode: 'swap', skills: ['see', 'compare', 'reason'], senses: ['sight'], instead: 'hear-count',
  like: { 'Open CaptchaWorld': 'Bingo' },
  // `side`: pictures in a line. `kinds`: other things among them. `varied` 1: the same thing comes in several colours and turns.
  levels: [{ side: 3, kinds: 6, varied: 0, noise: 0 }, { side: 3, kinds: 4, varied: 0, noise: 10 }, { side: 3, kinds: 3, varied: 1, noise: 18 }, { side: 4, kinds: 6, varied: 1, noise: 22 }, { side: 4, kinds: 5, varied: 1, noise: 32 }],
  make({ rng, set, style }) {
    const n = set.side, size = n === 3 ? 92 : 68, names = rng.shuffle(Object.keys(THINGS)).slice(0, set.kinds + 1); let kinds, order;
    do {
      const line = rng.shuffle(rng.pick(lines(n))), hole = line[0], off = rng.pick(range(n * n).filter(i => !line.includes(i))), fill = rng.shuffle(range(n * n).map(i => 1 + i % set.kinds)); kinds = fill.map((k, i) => (line.slice(1).includes(i) || i === off ? 0 : k));
      order = exchanged(range(n * n), hole, off);
      // Two right exchanges at most: with more of them a blind one would do too often.
    } while (best(kinds, n) === n || ways(kinds, n) > 2);
    const hue = names.map(() => rng.int(0, 359)), assets = {};
    kinds.forEach((k, i) => { const p = ground(rng, style, size, size, .4); thing(p, names[k], size / 2, size / 2, size * .38, paints(style, set.varied ? rng.int(0, 359) : hue[k]), set.varied ? { turn: (rng.next() - .5) * 1.4, flip: rng.chance(.5) } : {}); assets[`tile${i}`] = speckle(p, rng, set.noise).png(); });
    return { ask: { key: 'swap-line', values: { n } }, view: { tiles: kinds.map((_, i) => ({ src: `tile${i}`, w: size, h: size })), columns: n }, assets, truth: { kinds, side: n, order } };
  },
  judge(answer, truth) {
    if (!Array.isArray(answer) || answer.length !== truth.kinds.length || [...answer].sort((a, b) => a - b).some((v, i) => v !== i)) return { form: false };
    const off = truth.side - best(answer.map(i => truth.kinds[i]), truth.side); return { right: off === 0, off };
  },
  solve: truth => truth.order,
  guess(view, rng) { const order = view.tiles.map((_, i) => i), [a, b] = rng.shuffle(order); return exchanged(order, a, b); },
};
