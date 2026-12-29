import { hsl } from '../src/paint.mjs';
import { THINGS, thing } from '../src/shapes.mjs';
import { base, ground, ink, paints, range, ribbon, speckle } from '../src/draw-a.mjs';
import { nearPoints } from '../src/judge-a.mjs';

const W = 320, H = 236, TOP = 20, LEFT = 44, RIGHT = 296;
/** Lines that begin at things on one side and end in rings on the other, crossing on the way: where does the one from this thing end? */
export default {
  id: 'point-path-end', group: 'point', mode: 'point', skills: ['see', 'steer', 'find'], senses: ['sight'], instead: 'hear-count',
  like: { 'Open CaptchaWorld': 'Place Dot' },
  // `turns`: how often the lines change places; `jump`: over how many others at most; `tones`: colours for all lines together.
  levels: [{ lines: 4, turns: 2, jump: 2, tones: 4, asked: 1, noise: 0 }, { lines: 5, turns: 2, jump: 2, tones: 3, asked: 1, noise: 8 }, { lines: 6, turns: 3, jump: 3, tones: 2, asked: 2, noise: 12 }, { lines: 7, turns: 4, jump: 3, tones: 1, asked: 2, noise: 18 }, { lines: 8, turns: 5, jump: 3, tones: 1, asked: 2, noise: 26 }],
  make({ rng, set, style }) {
    const n = set.lines, space = (H - 2 * TOP) / (n - 1), wide = (RIGHT - LEFT) / set.turns, y = range(set.turns + 1).map(() => range(n).map(i => TOP + i * space + (n < 8 ? rng.int(-4, 4) : rng.int(-2, 2)))), slot = [range(n)], step = t => 3 * t * t - 2 * t * t * t;
    // A change of places is taken only if two lines cross at a clear angle and no two crossings fall together: else the picture itself
    // would leave open which line goes where.
    const clear = (from, to, order) => {
      const seen = [];
      for (const i of range(n)) for (const j of range(i)) {
        const a = from[i], b = to[order[i]], c = from[j], d = to[order[j]]; if ((a - c) * (b - d) > 0) continue;
        const s = (c - a) / ((b - a) - (d - c)); let t = .5; for (let k = 0; k < 30; k++) t -= (step(t) - s) / Math.max(.3, 6 * t * (1 - t)) * .7;
        const lean = 6 * t * (1 - t) / wide, turn = Math.abs(Math.atan((b - a) * lean) - Math.atan((d - c) * lean)); if (turn < .5) return false;
        const at = [t * wide, a + (b - a) * s]; if (seen.some(q => Math.hypot(q[0] - at[0], q[1] - at[1]) < 12)) return false; seen.push(at);
      }
      return true;
    };
    for (let k = 0; k < set.turns; k++) for (let t = 0; ; t++) { if (t > 4000) throw new RangeError('No clear crossing'); const o = rng.shuffle(range(n)); if (o.some((to, i) => Math.abs(to - i) > set.jump) || o.filter((to, i) => to !== i).length < n - 1 || !clear(y[k], y[k + 1], o)) continue; slot.push(o); break; }
    const flip = rng.chance(.5), side = x => (flip ? W - x : x), p = ground(rng, style, W, H, .3), names = rng.shuffle(Object.keys(THINGS)).slice(0, n), hue = rng.int(0, 359), ends = [];
    const ways = range(n).map(i => { let s = i; const out = []; for (let k = 0; k < set.turns; k++) { const to = slot[k + 1][s]; for (let t = 0; t < 1; t += .1) out.push([side(LEFT + (k + t) * wide), y[k][s] + (y[k + 1][to] - y[k][s]) * step(t)]); s = to; } out.push([side(RIGHT), y[set.turns][s]]); ends.push(out.at(-1)); return out; });
    for (const i of rng.shuffle(range(n))) { ribbon(p, ways[i], 8, base(style)); ribbon(p, ways[i], 3.2, hsl(hue + (i % set.tones) * 360 / set.tones, .65, style.dark ? .66 : .4)); }
    ways.forEach((w, i) => { thing(p, names[i], side(22), w[0][1], n > 6 ? 13 : 16, paints(style, rng.int(0, 359))); p.circle(...ends[i], 8, ink(style)); p.circle(...ends[i], 5.2, base(style)); });
    const asked = rng.shuffle(range(n)).slice(0, set.asked);
    return { ask: { key: set.asked > 1 ? 'point-path-ends' : 'point-path-end', values: { what: asked.map(i => `thing.${names[i]}`) } }, view: { picture: { src: 'picture', w: W, h: H }, count: set.asked }, assets: { picture: speckle(p, rng, set.noise).png() }, truth: { at: asked.map(i => ends[i]), within: Math.min(16, space / 2 - .5) } };
  },
  judge: (answer, truth) => nearPoints(answer, truth.at, truth.within),
  solve: truth => truth.at,
  // On one side there are the ends, somewhere along it.
  guess(view, rng) { const { w, h } = view.picture, x = rng.chance(.5) ? RIGHT : w - RIGHT; return range(view.count).map(() => [x, rng.int(TOP, h - TOP)]); },
};
