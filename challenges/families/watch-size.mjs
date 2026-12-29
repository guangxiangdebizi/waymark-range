import { shape } from '../src/shapes.mjs';
import { DOT, WAYS, back, film, mask, packed, streaming, tones } from '../src/draw-c.mjs';

const W = 120, H = 80, FRAMES = 24, STEP = 80, LARGEST = 17;
/** Several figures of one outline, each made of dots that stream another way than the ground. Press on the largest. */
export default {
  id: 'watch-size', group: 'motion', mode: 'point', skills: ['see', 'follow in time', 'compare'], senses: ['sight'], instead: 'hear-odd', atLeast: 900,
  like: { 'Next-Gen CAPTCHAs': 'Spooky Size' },
  // ratio: how many times as wide as the next one the largest is.
  levels: [{ figures: 3, ratio: 1.8, keep: 1, ground: 0 }, { figures: 3, ratio: 1.6, keep: .94, ground: 1 }, { figures: 4, ratio: 1.45, keep: .88, ground: 1 }, { figures: 5, ratio: 1.35, keep: .8, ground: 1 }, { figures: 6, ratio: 1.27, keep: .72, ground: 1 }],
  make({ rng, set, style }) {
    const name = rng.pick(['circle', 'square', 'triangle', 'hexagon', 'heart']), next = LARGEST / set.ratio, spots = rng.shuffle([...Array(6).keys()]).slice(0, set.figures), way = rng.pick(WAYS), look = tones(style);
    // The next one has the ratio exactly; the others are smaller still.
    const figures = spots.map((s, i) => { const r = i === 0 ? LARGEST : i === 1 ? next : next * (.65 + .35 * rng.next()), free = Math.floor(20 - r); return { x: s % 3 * 40 + 20 + rng.int(-free, free), y: Math.floor(s / 3) * 40 + 20 + rng.int(-free, free), r }; });
    const figure = mask(W, H, p => figures.forEach(f => shape(p, name, f.x, f.y, f.r, [0, 0, 0, 1])));
    const { x, y, r } = figures[0];
    return { ask: { key: 'watch-size' }, view: { picture: { src: 'film', w: W * DOT, h: H * DOT, frames: FRAMES, step: STEP }, count: 1 }, assets: { film: film(streaming(rng, { w: W, h: H, frames: FRAMES, keep: set.keep, figure, way, ground: back(way, set.ground), lit: look.lit }), W, H, look).png() }, truth: { x: x * DOT, y: y * DOT, within: r * DOT * .9, hidden: { w: W, h: H, figure: packed(figure), way } } };
  },
  judge(answer, truth) { if (!Array.isArray(answer) || answer.length !== 1 || !Array.isArray(answer[0]) || answer[0].length !== 2 || !answer[0].every(Number.isFinite)) return { form: false }; const off = Math.hypot(answer[0][0] - truth.x, answer[0][1] - truth.y); return { right: off <= truth.within, off: Math.round(off) }; },
  solve: truth => [[truth.x, truth.y]],
  guess: (view, rng) => [[rng.int(20, view.picture.w - 20), rng.int(20, view.picture.h - 20)]],
};
