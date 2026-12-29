import { Picture } from '../src/paint.mjs';
import { write } from '../src/shapes.mjs';
import { ground, judgeText, tones } from '../src/draw-b.mjs';

// Letters that are no other letter when they are turned: no M and W, no N, H and I, no C and U, no L and V, no 6 and 9.
export const FIRM = [...'ADEFGJKPQRTXY4'];
const W = 312, H = 100;
/** Letters that lie on their side or stand on their head. They are typed as they are called, however they lie. */
export default {
  id: 'read-turned', group: 'read', mode: 'type', skills: ['read', 'turn in mind'], senses: ['sight'], instead: 'hear-count',
  like: { 'MCA-Bench': 'Rotation Letter, Invert Letter' },
  // `ways` is how many directions a letter may have: 2 is upright or on its head, 4 adds the sides.
  levels: [{ letters: 4, ways: 2, lines: 0, dots: 0 }, { letters: 4, ways: 4, lines: 1, dots: 40 }, { letters: 5, ways: 8, lines: 2, dots: 80 }, { letters: 6, ways: 24, lines: 3, dots: 130 }, { letters: 6, ways: 72, lines: 5, dots: 200 }],
  make({ rng, set, style }) {
    const letters = Array.from({ length: set.letters }, () => rng.pick(FIRM)), t = tones(style), p = ground(new Picture(W, H, t.ground), rng, style, .7), step = (W - 24) / set.letters, sure = rng.int(0, set.letters - 1);
    // One letter is always turned, so that nobody passes by reading a picture that happens to stand upright.
    letters.forEach((c, i) => write(p, c, 12 + step * (i + .5) + rng.int(-2, 2), H / 2 + rng.int(-11, 11), Math.min(32, step * .6), t.ink, { turn: rng.int(i === sure ? 1 : 0, set.ways - 1) / set.ways * 2 * Math.PI }));
    for (let i = 0; i < set.lines; i++) p.line([[rng.int(0, 60), rng.int(0, H)], [rng.int(110, 190), rng.int(0, H)], [rng.int(240, W), rng.int(0, H)]], 1.2, t.ink);
    for (let i = 0; i < set.dots; i++) p.rect(rng.int(0, W), rng.int(0, H), 2, 2, t.ink);
    return { ask: { key: 'read-turned' }, view: { picture: { src: 'text', w: W, h: H }, kind: 'text', length: set.letters }, assets: { text: p.png() }, truth: { text: letters.join('') } };
  },
  judge: judgeText,
  solve: truth => truth.text,
  guess: (view, rng) => Array.from({ length: view.length }, () => rng.pick(FIRM)).join(''),
};
