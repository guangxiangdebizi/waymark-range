import { Picture, sheet } from '../src/paint.mjs';
import { plain, speck } from '../src/draw-c.mjs';

const W = 240, H = 168, STEP = 100, LATE = 180, AROUND = 8; // ms after a dot is gone and pixels beside it that still count: a finger is slower and wider than a dot
/** Dots that come and go. Each has to be pressed while it is there; rings must be left alone. Keys 1 to 9 press the ninths of the picture. */
export default {
  id: 'react-dots', group: 'motion', mode: 'react', skills: ['follow in time', 'steer'], senses: ['sight'], instead: 'hear-odd', atLeast: 1500,
  like: { 'Next-Gen CAPTCHAs': 'Red Dot' },
  // stay: frames a dot is there; spare: presses beside everything that are forgiven.
  levels: [{ dots: 3, stay: 15, radius: 17, rings: 0, spare: 3 }, { dots: 4, stay: 12, radius: 16, rings: 0, spare: 3 }, { dots: 4, stay: 10, radius: 15, rings: 2, spare: 2 }, { dots: 5, stay: 9, radius: 14, rings: 3, spare: 2 }, { dots: 6, stay: 8, radius: 13, rings: 4, spare: 1 }],
  make({ rng, set, style }) {
    const look = plain(style), all = rng.shuffle([...Array(set.dots).fill('dot'), ...Array(set.rings).fill('ring')]), things = []; let n = 4;
    for (const what of all) {
      // A ring may share its time with a dot, but never its place, nor soon after it; two dots never share their time.
      const taken = things.filter(t => t.to + 3 > n).map(t => t.ninth), ninth = rng.pick([...Array(9).keys()].filter(i => !taken.includes(i)));
      things.push({ what, ninth, x: ninth % 3 * W / 3 + W / 6 + rng.int(-8, 8), y: Math.floor(ninth / 3) * H / 3 + H / 6 + rng.int(-6, 6), from: n, to: n + set.stay }); n += what === 'ring' ? rng.int(3, 5) : set.stay + rng.int(1, 4);
    }
    const length = Math.max(...things.map(t => t.to)) + 3, frames = Array.from({ length }, (_, i) => { const p = new Picture(W, H, look.ground); for (const t of things) if (i >= t.from && i < t.to) { speck(p, t.x, t.y, set.radius, look.main); if (t.what === 'ring') speck(p, t.x, t.y, set.radius - 5, look.ground); } return p; });
    return { ask: { key: set.rings ? 'react-dots-rings' : 'react-dots' }, view: { picture: { src: 'film', w: W, h: H, frames: length, step: STEP } }, assets: { film: sheet(frames).png() }, truth: { things, radius: set.radius, spare: set.spare } };
  },
  judge(answer, truth) {
    if (!Array.isArray(answer) || answer.some(a => !Array.isArray(a) || a.length !== 3 || !a.every(Number.isFinite))) return { form: false };
    const met = new Set(); let beside = 0, rings = 0;
    for (const [ms, x, y] of answer) { const hit = truth.things.filter(t => ms >= t.from * STEP && ms <= t.to * STEP + LATE && Math.hypot(x - t.x, y - t.y) <= truth.radius + AROUND), dot = hit.find(t => t.what === 'dot'); if (dot) met.add(dot); else if (hit.length) rings++; else beside++; }
    const missed = truth.things.filter(t => t.what === 'dot').length - met.size; return { right: missed === 0 && rings === 0 && beside <= truth.spare, off: missed + rings };
  },
  solve: truth => truth.things.filter(t => t.what === 'dot').map(t => [Math.round((t.from + (t.to - t.from) * .7) * STEP), Math.round(t.x), Math.round(t.y)]),
  guess: (view, rng) => Array.from({ length: 5 }, (_, i) => [1000 * (i + 1), rng.int(0, view.picture.w), rng.int(0, view.picture.h)]),
};
