import { Picture, moved, sheet } from '../src/paint.mjs';
import { SHAPES, shape } from '../src/shapes.mjs';
import { plain } from '../src/draw-c.mjs';

const W = 264, H = 76, STEP = 100, SOONEST = 15, LATEST = 60, FLASH = 4, LAMPS = ['circle', 'star', 'square', 'heart', 'triangle', 'moon'];
/** Hold a button and let go when one lamp lights up. When that will be is seen, not known; other lamps flash before it. */
export default {
  id: 'hold-signal', group: 'motion', mode: 'hold', skills: ['follow in time', 'wait'], senses: ['sight'], instead: 'hear-odd', atLeast: 1500,
  like: { 'Open CaptchaWorld': 'Hold Button' },
  // within: ms after the light in which letting go is right; flashes: how often another lamp flashes before.
  levels: [{ lamps: 1, within: 1400, flashes: 0 }, { lamps: 2, within: 1200, flashes: 1 }, { lamps: 3, within: 1000, flashes: 3 }, { lamps: 4, within: 850, flashes: 5 }, { lamps: 5, within: 700, flashes: 7 }],
  make({ rng, set, style }) {
    const look = plain(style), lamps = rng.shuffle(LAMPS).slice(0, set.lamps), wanted = rng.int(0, set.lamps - 1), others = lamps.map((_, i) => i).filter(i => i !== wanted), lit = rng.int(SOONEST, LATEST), length = LATEST + 16; // always as long as the longest: the number of frames must not say when
    const flashes = Array.from({ length: set.flashes }, () => ({ lamp: rng.pick(others), from: rng.int(4, lit - 1) })), on = (i, n) => (i === wanted ? n >= lit : flashes.some(f => f.lamp === i && n >= f.from && n < f.from + FLASH));
    // Few moments differ from one another: each way the lamps can be is painted once.
    const paint = state => { const p = new Picture(W, H, look.ground); lamps.forEach((name, i) => { const x = W / 2 + (i - (set.lamps - 1) / 2) * 52, y = H / 2; if (state[i]) { p.circle(x, y, 25, [...look.main.slice(0, 3), .28]); shape(p, name, x, y, 17, look.main); } const edge = moved(SHAPES[name], x, y, { scale: 17 }); p.line([...edge, edge[0]], 2, look.ink); }); return p; }, seen = new Map();
    const frames = Array.from({ length }, (_, n) => { const state = lamps.map((_, i) => on(i, n)), key = state.join(); if (!seen.has(key)) seen.set(key, paint(state)); return seen.get(key); });
    return { ask: { key: 'hold-signal', values: { what: `shape.${lamps[wanted]}` } }, view: { signal: { src: 'film', w: W, h: H, frames: length, step: STEP } }, assets: { film: sheet(frames).png() }, truth: { lit: lit * STEP, within: set.within, wanted, lamps: set.lamps } };
  },
  judge(answer, truth) { if (typeof answer !== 'number' || !Number.isFinite(answer) || answer < 0) return { form: false }; const off = Math.round(answer - truth.lit); return { right: off >= 0 && off <= truth.within, off }; },
  solve: truth => truth.lit + Math.round(truth.within * .45),
  guess: (_view, rng) => rng.int(SOONEST * STEP, LATEST * STEP + 1000),
};
