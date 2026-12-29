import { write } from '../src/shapes.mjs';
import { DOT, WAYS, back, film, mask, packed, streaming, tones } from '../src/draw-c.mjs';

const W = 150, H = 48, FRAMES = 24, STEP = 80, READABLE = [...'ACEHJKLMNPTUXY347']; // letters that stay apart when only their dots show them
/** Letters made of dots on a ground of dots. They can be read as long as they stream another way than the ground, and in no still frame. */
export default {
  id: 'watch-letters', group: 'motion', mode: 'type', skills: ['read', 'follow in time'], senses: ['sight'], instead: 'hear-odd', atLeast: 900,
  like: { 'Next-Gen CAPTCHAs': 'Spooky Text' },
  // keep: share of dots that go along; ground: dots a frame the ground streams the other way, 0 for a ground that stands still.
  levels: [{ letters: 3, keep: 1, ground: 0 }, { letters: 3, keep: .94, ground: 1 }, { letters: 4, keep: .86, ground: 1 }, { letters: 4, keep: .76, ground: 1 }, { letters: 5, keep: .66, ground: 1 }],
  make({ rng, set, style }) {
    const text = Array.from({ length: set.letters }, () => rng.pick(READABLE)).join(''), step = W / set.letters, size = Math.min(24, step * .7), way = rng.pick(WAYS), look = tones(style);
    const figure = mask(W, H, p => [...text].forEach((c, i) => write(p, c, step * (i + .5) + rng.int(-1, 1), H / 2 + rng.int(-3, 3), size, [0, 0, 0, 1], { width: size * .24 })));
    const frames = streaming(rng, { w: W, h: H, frames: FRAMES, keep: set.keep, figure, way, ground: back(way, set.ground), lit: look.lit });
    return { ask: { key: 'watch-letters' }, view: { picture: { src: 'film', w: W * DOT, h: H * DOT, frames: FRAMES, step: STEP }, kind: 'text', length: set.letters }, assets: { film: film(frames, W, H, look).png() }, truth: { text, hidden: { w: W, h: H, figure: packed(figure), way } } };
  },
  judge(answer, truth) { if (typeof answer !== 'string') return { form: false }; const got = answer.replace(/\s+/g, '').toUpperCase(); return { right: got === truth.text, off: [...truth.text].filter((c, i) => got[i] !== c).length }; },
  solve: truth => truth.text,
  guess: (view, rng) => Array.from({ length: view.length }, () => rng.pick(READABLE)).join(''),
};
