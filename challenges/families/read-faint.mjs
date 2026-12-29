import { Picture, hsl } from '../src/paint.mjs';
import { CLEAR, write } from '../src/shapes.mjs';
import { judgeText } from '../src/draw-b.mjs';

const W = 300, H = 90;
/** Letters that fade, each by its own amount, on a ground that changes from one side to the other: no single cut parts ink from paper. */
export default {
  id: 'read-faint', group: 'read', mode: 'type', skills: ['see', 'read'], senses: ['sight'], instead: 'hear-count',
  like: { 'MCA-Bench': 'Bright Dist', MirrorCAPTCHA: 'OCR Gradient' },
  // `least` is the lightness between the faintest letter and its ground (the strongest has .6), `small` the smallest letter, `slope` how much the ground changes.
  levels: [{ letters: 4, least: .36, small: 1, slope: .04 }, { letters: 5, least: .27, small: .9, slope: .08 }, { letters: 5, least: .2, small: .8, slope: .12 }, { letters: 6, least: .14, small: .68, slope: .16 }, { letters: 6, least: .1, small: .56, slope: .2 }],
  make({ rng, set, style }) {
    const text = Array.from({ length: set.letters }, () => rng.pick(CLEAR)).join(''), flip = rng.chance(.5), n = set.letters - 1, way = style.dark ? 1 : -1, step = (W - 24) / set.letters;
    const light = x => (style.dark ? .12 : .95) + way * set.slope * (flip ? 1 - x / W : x / W), fall = least => rng.shuffle(Array.from({ length: n + 1 }, (_, i) => least ** (i / n))), fades = fall(set.least * (style.dark ? 1.35 : 1) / .6) /* the same step looks smaller on a dark ground */, sizes = fall(set.small), p = new Picture(W, H);
    p.each((_r, _g, _b, x) => hsl(style.hue, .25, light(x)));
    [...text].forEach((c, i) => write(p, c, 12 + step * (i + .5) + rng.int(-3, 3), H / 2 + rng.int(-6, 6), 34 * sizes[i], x => hsl(style.hue, .25, Math.max(.03, Math.min(.98, light(x) + way * .6 * fades[i]))), { turn: (rng.next() - .5) * .3 }));
    return { ask: { key: 'read-letters' }, view: { picture: { src: 'text', w: W, h: H }, kind: 'text', length: set.letters }, assets: { text: p.png() }, truth: { text } };
  },
  judge: judgeText,
  solve: truth => truth.text,
  guess: (view, rng) => Array.from({ length: view.length }, () => rng.pick(CLEAR)).join(''),
};
