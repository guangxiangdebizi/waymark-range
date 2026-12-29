import { Picture, hsl } from '../src/paint.mjs';
import { CLEAR, write } from '../src/shapes.mjs';

const W = 240, H = 84;
/** Letters in a picture. The oldest kind, and the one most sites still show. An epoch changes the ground and the disturbance. */
export default {
  id: 'read-letters', group: 'read', mode: 'type', skills: ['read'], senses: ['sight'], instead: 'hear-count',
  like: { 'MCA-Bench': 'Classic Char, Distort Word', MirrorCAPTCHA: 'OCR Grey, Grid, ColorPure, ColorPattern, Dot, Gradient' },
  levels: [{ letters: 4, turn: .1, wave: 0, lines: 0, dots: 0 }, { letters: 5, turn: .2, wave: 1.5, lines: 2, dots: 60 }, { letters: 5, turn: .3, wave: 3, lines: 4, dots: 140 }, { letters: 6, turn: .4, wave: 4, lines: 6, dots: 260 }, { letters: 6, turn: .5, wave: 5.5, lines: 8, dots: 420 }],
  make({ rng, set, style }) {
    const text = Array.from({ length: set.letters }, () => rng.pick(CLEAR)).join(''), p = new Picture(W, H, hsl(style.hue, .3, style.dark ? .16 : .94)), ink = () => hsl(style.hue + rng.int(-30, 30), .5, style.dark ? .78 : .3), step = (W - 30) / set.letters;
    if (style.grain === 'patches') for (let i = 0; i < 40; i++) p.circle(rng.int(0, W), rng.int(0, H), rng.int(6, 20), hsl(style.second, .3, style.dark ? .24 : .86, .6));
    if (style.grain === 'lines') for (let x = 0; x < W; x += 12) p.line([[x, 0], [x, H]], 1, hsl(style.second, .3, .6, .35));
    [...text].forEach((c, i) => write(p, c, 15 + step * (i + .5) + rng.int(-3, 3), H / 2 + rng.int(-7, 7), rng.int(26, 32), ink(), { turn: (rng.next() - .5) * 2 * set.turn, slant: (rng.next() - .5) * .3 }));
    if (set.wave) { const a = rng.next() * 6, k = 18 + rng.next() * 10; p.bend((x, y) => [x + set.wave * Math.sin(y / k * 3 + a), y + set.wave * Math.sin(x / k + a)]); }
    for (let i = 0; i < set.lines; i++) p.line([[rng.int(0, 60), rng.int(0, H)], [rng.int(80, 160), rng.int(0, H)], [rng.int(180, W), rng.int(0, H)]], 1.6, ink());
    for (let i = 0; i < set.dots; i++) p.rect(rng.int(0, W), rng.int(0, H), 2, 2, ink());
    return { ask: { key: 'read-letters' }, view: { picture: { src: 'text', w: W, h: H }, kind: 'text', length: set.letters }, assets: { text: p.png() }, truth: { text } };
  },
  judge(answer, truth) { if (typeof answer !== 'string') return { form: false }; const got = answer.replace(/\s+/g, '').toUpperCase(); return { right: got === truth.text, off: [...truth.text].filter((c, i) => got[i] !== c).length }; },
  solve: truth => truth.text,
  guess: (view, rng) => Array.from({ length: view.length }, () => rng.pick(CLEAR)).join(''),
};
