import { Picture, hsl } from '../src/paint.mjs';
import { SHAPES, THINGS, shape } from '../src/shapes.mjs';
import { draw, ground, paints, range, speckle } from '../src/draw-a.mjs';
import { samePlaces } from '../src/judge-a.mjs';

const SIDE = 320, N = 4, HALF = SIDE / 2, CELL = HALF / N;
/** How much of each square one thing covers, 0..1, or null if some square is a matter of opinion: grazed by it, or covered less than `sure`. */
function covered(name, x, y, size, how, sure) {
  const mask = draw(new Picture(HALF, HALF, [0, 0, 0, 0]), name, x / 2, y / 2, size / 2, Array(4).fill([0, 0, 0, 1]), how), full = (px, py) => px >= 0 && py >= 0 && px < HALF && py < HALF && mask.data[(py * HALF + px) * 4 + 3] > 127, out = [];
  for (const i of range(N * N)) {
    const left = (i % N) * CELL, top = Math.floor(i / N) * CELL; let within = 0, near = 0;
    for (let py = top - 2; py < top + CELL + 2; py++) for (let px = left - 2; px < left + CELL + 2; px++) if (full(px, py)) { near++; if (px >= left && px < left + CELL && py >= top && py < top + CELL) within++; }
    if (near && within < sure * CELL * CELL) return null;
    out.push(within / CELL / CELL);
  }
  return out;
}
/** One picture under a net of sixteen squares; choose every square that holds a part of a thing. */
export default {
  id: 'pick-patches', group: 'choose', mode: 'pick', skills: ['see', 'find'], senses: ['sight'], instead: 'hear-count',
  like: { 'Open CaptchaWorld': 'Patch Select', 'MCA-Bench': 'Full-img Grid Select', MirrorCAPTCHA: 'Patch Select' },
  // `sure` is the least part of a square that a thing covers if it counts; where it covers less, the picture is made again.
  levels: [{ size: 92, same: 1, others: 1, clutter: 5, noise: 0, sure: .14 }, { size: 78, same: 1, others: 2, clutter: 12, noise: 8, sure: .12 }, { size: 64, same: 1, others: 3, clutter: 22, noise: 14, sure: .1 }, { size: 52, same: 2, others: 3, clutter: 32, noise: 20, sure: .08 }, { size: 42, same: 2, others: 5, clutter: 44, noise: 28, sure: .07 }],
  make({ rng, set, style }) {
    const names = Object.keys(THINGS), spots = [], parts = []; let what = rng.pick(names);
    // Placed by trial, one after the other. A thin thing seldom lies well: after a while another one is taken, and all begin again.
    for (let t = 1; spots.length < set.same; t++) {
      if (t % 60 === 0) { what = rng.pick(names); spots.length = parts.length = 0; }
      const m = { name: what, r: set.size * (.9 + rng.next() * .2), x: rng.int(set.size * .9, SIDE - set.size * .9), y: rng.int(set.size * .9, SIDE - set.size * .9), how: { flip: rng.chance(.5), turn: (rng.next() - .5) * .4 } };
      if (spots.some(b => Math.hypot(m.x - b.x, m.y - b.y) < m.r + b.r)) continue;
      const c = covered(m.name, m.x, m.y, m.r, m.how, set.sure); if (c) { spots.push(m); parts.push(c); }
    }
    const chosen = range(N * N).filter(i => parts.some(c => c[i] > 0));
    const others = names.filter(n => n !== what);
    for (let i = 0; i < set.others; i++) for (let t = 0; t < 200; t++) { const r = rng.int(30, 40), x = rng.int(r, SIDE - r), y = rng.int(r, SIDE - r); if (spots.every(s => Math.hypot(s.x - x, s.y - y) > (s.r + r) * .92)) { spots.push({ name: rng.pick(others), r, x, y, how: { flip: rng.chance(.5), turn: (rng.next() - .5) * .6 } }); break; } }
    const p = ground(rng, style, SIDE, SIDE, .5), shapes = Object.keys(SHAPES);
    for (let i = 0; i < set.clutter; i++) shape(p, rng.pick(shapes), rng.int(0, SIDE), rng.int(0, SIDE), rng.int(10, 34), hsl(style.hue + rng.int(0, 80), .3, style.dark ? .2 + rng.next() * .14 : .76 + rng.next() * .14, .8), { turn: rng.next() * 6 });
    for (const s of spots) draw(p, s.name, s.x, s.y, s.r, paints(style, rng.int(0, 359)), s.how);
    return { ask: { key: 'pick-patches', values: { what: `thing.${what}` } }, view: { board: { picture: { src: 'picture', w: SIDE, h: SIDE }, columns: N, rows: N }, many: true }, assets: { picture: speckle(p, rng, set.noise).png() }, truth: { chosen } };
  },
  judge: (answer, truth) => samePlaces(answer, truth.chosen),
  solve: truth => truth.chosen,
  // Somewhere near the middle, as a block: what a thing in a picture looks like to somebody who does not look.
  guess(_view, rng) { const w = rng.int(1, 3), h = rng.int(1, 3), x = rng.int(0, N - w), y = rng.int(0, N - h); return range(w * h).map(i => (y + Math.floor(i / w)) * N + x + i % w); },
};
