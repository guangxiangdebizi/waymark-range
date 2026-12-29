import { write } from '../src/shapes.mjs';
import { ground, ink, range, speckle } from '../src/draw-a.mjs';
import { samePlaces, someOf } from '../src/judge-a.mjs';

const W = 146, H = 50;
/** Small sums with their results; choose those that are right. */
export default {
  id: 'pick-sum', group: 'choose', mode: 'pick', skills: ['read', 'reason'], senses: ['sight'], instead: 'hear-count',
  like: { 'MCA-Bench': 'Arithmetic Select' },
  // Numbers up to `top`; `signs` counts what may stand between them: +, then also -, then also ×. A wrong result is off by at most `near`.
  levels: [{ cells: 6, top: 9, signs: 1, near: 4, turn: .05, noise: 0 }, { cells: 6, top: 15, signs: 2, near: 3, turn: .1, noise: 10 }, { cells: 8, top: 25, signs: 2, near: 3, turn: .15, noise: 16 }, { cells: 8, top: 49, signs: 3, near: 2, turn: .2, noise: 22 }, { cells: 10, top: 79, signs: 3, near: 1, turn: .25, noise: 32 }],
  make({ rng, set, style }) {
    const chosen = rng.shuffle(range(set.cells)).slice(0, rng.int(2, Math.floor(set.cells / 2))).sort((a, b) => a - b), assets = {}, seen = new Set();
    for (const i of range(set.cells)) {
      let text;
      do {
        const sign = rng.pick([...'+-×'].slice(0, set.signs)), a = sign === '×' ? rng.int(3, 9) : rng.int(Math.ceil(set.top / 3), set.top), b = sign === '×' ? rng.int(3, 9) : rng.int(2, sign === '-' ? a - 1 : set.top), sum = sign === '+' ? a + b : sign === '-' ? a - b : a * b;
        // A wrong result ten off has the right last digit; at the highest level that is one of the ways to be wrong.
        const off = chosen.includes(i) ? 0 : (set.near === 1 && sum > 20 && rng.chance(.5) ? 10 : rng.int(1, set.near)) * (sum > 6 && rng.chance(.5) ? -1 : 1); text = `${a}${sign}${b}=${sum + off}`;
      } while (seen.has(text));
      seen.add(text);
      const p = ground(rng, style, W, H, .45), step = Math.min(20, (W - 14) / text.length);
      [...text].forEach((c, k) => write(p, c, W / 2 + (k - (text.length - 1) / 2) * step, H / 2 + rng.int(-2, 2), step * .7, ink(style), { turn: /\d/.test(c) ? (rng.next() - .5) * 2 * set.turn : 0 }));
      assets[`tile${i}`] = speckle(p, rng, set.noise).png();
    }
    return { ask: { key: 'pick-sum' }, view: { tiles: range(set.cells).map(i => ({ src: `tile${i}`, w: W, h: H })), columns: 2, many: true }, assets, truth: { chosen } };
  },
  judge: (answer, truth) => samePlaces(answer, truth.chosen),
  solve: truth => truth.chosen,
  guess: (view, rng) => someOf(view.tiles.length, rng, .4),
};
