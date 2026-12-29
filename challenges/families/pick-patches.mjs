import { Picture, hsl } from '../src/paint.mjs';
import { SHAPES, THINGS, shape } from '../src/shapes.mjs';
import { draw, ground, paints, range, speckle } from '../src/draw-a.mjs';
import { samePlaces } from '../src/judge-a.mjs';

const SIDE = 320, N = 4, CELL = SIDE / 2 / N;
/** The outline of one thing at half size, summed up from its corner, so that any place for it is tried without drawing it again. */
function outline(name, size, how) {
  const r = Math.ceil(size * .72) + 1, n = 2 * r, p = draw(new Picture(n, n, [0, 0, 0, 0]), name, r, r, size / 2, Array(4).fill([0, 0, 0, 1]), how), sums = new Int32Array((n + 1) ** 2), clip = v => Math.max(0, Math.min(n, v));
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) sums[(y + 1) * (n + 1) + x + 1] = (p.data[(y * n + x) * 4 + 3] > 127) + sums[y * (n + 1) + x + 1] + sums[(y + 1) * (n + 1) + x] - sums[y * (n + 1) + x];
  return { r, count: (x0, y0, x1, y1) => { const [a, b, c, d] = [x0, y0, x1, y1].map(clip); return sums[d * (n + 1) + c] - sums[b * (n + 1) + c] - sums[d * (n + 1) + a] + sums[b * (n + 1) + a]; } };
}
/** Which squares it covers with its middle at (x, y), or null if one of them is a matter of opinion: grazed, or covered less than `sure`. */
function covered({ r, count }, x, y, sure) {
  const out = [];
  for (const i of range(N * N)) { const left = (i % N) * CELL - x / 2 + r, top = Math.floor(i / N) * CELL - y / 2 + r, within = count(left, top, left + CELL, top + CELL); if (count(left - 2, top - 2, left + CELL + 2, top + CELL + 2) && within < sure * CELL * CELL) return null; if (within) out.push(i); }
  return out;
}
/** One picture under a net of sixteen squares; choose every square that holds a part of a thing. */
export default {
  id: 'pick-patches', group: 'choose', mode: 'pick', skills: ['see', 'find'], senses: ['sight'], instead: 'hear-count',
  like: { 'Open CaptchaWorld': 'Patch Select', 'MCA-Bench': 'Full-img Grid Select', MirrorCAPTCHA: 'Patch Select' },
  // `sure` is the least part of a square that a thing covers if it counts; where it covers less, the picture is made again.
  levels: [{ size: 92, same: 1, others: 1, clutter: 5, noise: 0, sure: .14 }, { size: 78, same: 1, others: 2, clutter: 12, noise: 8, sure: .12 }, { size: 64, same: 1, others: 3, clutter: 22, noise: 14, sure: .1 }, { size: 52, same: 2, others: 3, clutter: 32, noise: 20, sure: .08 }, { size: 42, same: 2, others: 5, clutter: 44, noise: 28, sure: .07 }],
  make({ rng, set, style }) {
    const names = Object.keys(THINGS), spots = [], chosen = new Set(), even = (low, high) => 2 * Math.round((low + rng.next() * (high - low)) / 2); let what = rng.pick(names);
    // Placed by trial, one after the other. If nothing fits for long another thing is taken, and all begin again.
    for (let t = 1; spots.length < set.same; t++) {
      if (t % 12 === 0) { what = rng.pick(names); spots.length = 0; chosen.clear(); }
      const r = set.size * (.9 + rng.next() * .2), how = { flip: rng.chance(.5), turn: (rng.next() - .5) * .4 }, body = outline(what, r, how);
      for (let k = 0; k < 40; k++) { const x = even(r * .9, SIDE - r * .9), y = even(r * .9, SIDE - r * .9), squares = spots.some(b => Math.hypot(x - b.x, y - b.y) < r + b.r) ? null : covered(body, x, y, set.sure); if (squares) { spots.push({ name: what, r, x, y, how }); squares.forEach(i => chosen.add(i)); break; } }
    }
    const others = names.filter(n => n !== what);
    for (let i = 0; i < set.others; i++) for (let t = 0; t < 200; t++) { const r = rng.int(30, 40), x = rng.int(r, SIDE - r), y = rng.int(r, SIDE - r); if (spots.every(s => Math.hypot(s.x - x, s.y - y) > (s.r + r) * .92)) { spots.push({ name: rng.pick(others), r, x, y, how: { flip: rng.chance(.5), turn: (rng.next() - .5) * .6 } }); break; } }
    const p = ground(rng, style, SIDE, SIDE, .5), shapes = Object.keys(SHAPES);
    for (let i = 0; i < set.clutter; i++) shape(p, rng.pick(shapes), rng.int(0, SIDE), rng.int(0, SIDE), rng.int(10, 34), hsl(style.hue + rng.int(0, 80), .3, style.dark ? .2 + rng.next() * .14 : .76 + rng.next() * .14, .8), { turn: rng.next() * 6 });
    for (const s of spots) draw(p, s.name, s.x, s.y, s.r, paints(style, rng.int(0, 359)), s.how);
    return { ask: { key: 'pick-patches', values: { what: `thing.${what}` } }, view: { board: { picture: { src: 'picture', w: SIDE, h: SIDE }, columns: N, rows: N }, many: true }, assets: { picture: speckle(p, rng, set.noise).png() }, truth: { chosen: [...chosen].sort((a, b) => a - b) } };
  },
  judge: (answer, truth) => samePlaces(answer, truth.chosen),
  solve: truth => truth.chosen,
  // Somewhere near the middle, as a block: what a thing in a picture looks like to somebody who does not look.
  guess(_view, rng) { const w = rng.int(1, 3), h = rng.int(1, 3), x = rng.int(0, N - w), y = rng.int(0, N - h); return range(w * h).map(i => (y + Math.floor(i / w)) * N + x + i % w); },
};
