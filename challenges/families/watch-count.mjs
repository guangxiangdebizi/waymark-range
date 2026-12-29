import { shape } from '../src/shapes.mjs';
import { DOT, WAYS, back, board, film, mask, packed, streaming, tones } from '../src/draw-c.mjs';

const FRAMES = 24, STEP = 80, FEWEST = 2, MOST = 7, black = [0, 0, 0, 1];
const number = { // both kinds ask for a number between FEWEST and MOST
  judge(answer, truth) { if (typeof answer !== 'string') return { form: false }; return { right: answer.trim() === truth.text, off: Number(answer) - Number(truth.text) || null }; },
  solve: truth => truth.text,
  guess: (_view, rng) => String(rng.int(FEWEST, MOST)),
};
const common = { group: 'motion', mode: 'type', skills: ['see', 'follow in time', 'count'], senses: ['sight'], instead: 'hear-odd', atLeast: 900 };
const picture = (w, h) => ({ src: 'film', w: w * DOT, h: h * DOT, frames: FRAMES, step: STEP });

/** Circles made of dots on a ground of dots: how many are there? From level 3 there are other shapes that do not count. */
const circles = {
  id: 'watch-count', ...common, like: { 'Next-Gen CAPTCHAs': 'Spooky Circle' },
  levels: [{ radius: 11, others: 0, keep: 1, ground: 0 }, { radius: 11, others: 0, keep: .94, ground: 1 }, { radius: 10, others: 2, keep: .88, ground: 1 }, { radius: 9, others: 3, keep: .8, ground: 1 }, { radius: 8, others: 4, keep: .7, ground: 1 }],
  make({ rng, set, style }) {
    const w = 120, h = 80, count = rng.int(FEWEST, MOST), spots = rng.shuffle([...Array(12).keys()]).slice(0, count + set.others), way = rng.pick(WAYS), look = tones(style), free = 13 - set.radius;
    const figure = mask(w, h, p => spots.forEach((s, i) => { const x = s % 4 * 30 + 15 + rng.int(-free, free), y = Math.floor(s / 4) * 26 + 14 + rng.int(-free, free); if (i < count) p.circle(x, y, set.radius, black); else shape(p, rng.pick(['triangle', 'cross']), x, y, set.radius * 1.15, black); }));
    return { ask: { key: 'watch-count' }, view: { picture: picture(w, h), kind: 'number' }, assets: { film: film(streaming(rng, { w, h, frames: FRAMES, keep: set.keep, figure, way, ground: back(way, set.ground), lit: look.lit }), w, h, look).png() }, truth: { text: String(count), hidden: { w, h, figure: packed(figure), way } } };
  }, ...number,
};
/** Fields side by side, each with a stream of its own: in how many is there a circle? Every field moves, so movement alone says nothing. */
const cells = {
  id: 'watch-cells', ...common, like: { 'Next-Gen CAPTCHAs': 'Spooky Circle Grid' },
  // others: share of the fields without a circle that hold another shape.
  levels: [{ rows: 2, others: 0, keep: 1 }, { rows: 2, others: .5, keep: .94 }, { rows: 3, others: .5, keep: .88 }, { rows: 3, others: .75, keep: .8 }, { rows: 3, others: 1, keep: .7 }],
  make({ rng, set, style }) {
    const size = 28, columns = 4, n = columns * set.rows, count = rng.int(FEWEST, MOST), round = rng.shuffle([...Array(n).keys()]).slice(0, count), look = tones(style), hidden = [];
    const fields = Array.from({ length: n }, (_, i) => {
      const x = size / 2 + rng.int(-2, 2), y = size / 2 + rng.int(-2, 2), way = rng.pick(WAYS), figure = mask(size, size, p => { if (round.includes(i)) p.circle(x, y, 9, black); else if (rng.next() < set.others) shape(p, rng.pick(['triangle', 'cross']), x, y, 10.5, black); });
      hidden.push({ w: size, h: size, figure: packed(figure), way, x: i % columns * size, y: Math.floor(i / columns) * size }); return streaming(rng, { w: size, h: size, frames: FRAMES, keep: set.keep, figure, way, ground: back(way), lit: look.lit });
    }), w = size * columns, h = size * set.rows;
    return { ask: { key: 'watch-cells' }, view: { picture: picture(w, h), kind: 'number' }, assets: { film: film(board(fields, size, columns), w, h, look, { columns, rows: set.rows }).png() }, truth: { text: String(count), hidden } };
  }, ...number,
};
export default [circles, cells];
