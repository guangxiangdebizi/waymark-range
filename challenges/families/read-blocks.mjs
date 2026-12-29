import { Picture } from '../src/paint.mjs';
import { CLEAR, LETTERS, write } from '../src/shapes.mjs';
import { judgeText, nearest, tones } from '../src/draw-b.mjs';

// Letters that can still be told apart when they are eight columns wide.
const COARSE = [...'ACEFHJKLMNPTUVXYZ47'], ROWS = 12, CELL = 8, W = 316;
/** Large letters set out of small ones. Whoever reads the small ones reads nonsense: the answer shows only from further away. */
export default {
  id: 'read-blocks', group: 'read', mode: 'type', skills: ['see', 'read'], senses: ['sight'], instead: 'hear-count',
  like: { 'ArtPrompt, ACL 2024': 'letters set out of characters (Vision-in-Text Challenge)' },
  // `fill` is the part of the empty places that get a small letter too, `fade` how much paler those are, `lost` the part of a large letter that is missing.
  levels: [{ letters: 3, fill: 0, fade: 1, lost: 0 }, { letters: 3, fill: .4, fade: .8, lost: 0 }, { letters: 3, fill: 1, fade: .72, lost: .03 }, { letters: 4, fill: 1, fade: .64, lost: .06 }, { letters: 4, fill: 1, fade: .56, lost: .08 }],
  make({ rng, set, style }) {
    const text = Array.from({ length: set.letters }, () => rng.pick(COARSE)).join(''), t = tones(style), H = (ROWS + 2) * CELL, p = new Picture(W, H, t.ground), columns = Math.floor(W / CELL), wide = Math.floor(columns / set.letters), body = Math.min(10, wide - 1), mix = t.ink.map((v, i) => (i < 3 ? v + (t.ground[i] - v) * set.fade : 1));
    // One small letter for all of them would draw a pattern of its own; every place gets another.
    for (let row = 0; row < ROWS + 2; row++) for (let column = 0; column < columns; column++) {
      const k = Math.min(set.letters - 1, Math.floor(column / wide)), u = (column - k * wide - (wide - body) / 2 + .5) / body, v = (row - 1 + .5) / ROWS * 1.4, on = u > -.1 && u < 1.1 && LETTERS[text[k]].some(stroke => nearest(stroke, [u, v]).off < .11) && !rng.chance(set.lost);
      if (on || rng.chance(set.fill)) write(p, rng.pick(CLEAR), (column + .5) * CELL + 2, (row + .5) * CELL, 4.5, on ? t.ink : mix, { width: 1.3 });
    }
    return { ask: { key: 'read-blocks', values: { n: set.letters } }, view: { picture: { src: 'text', w: W, h: H }, kind: 'text', length: set.letters }, assets: { text: p.png() }, truth: { text } };
  },
  judge: judgeText,
  solve: truth => truth.text,
  guess: (view, rng) => Array.from({ length: view.length }, () => rng.pick(COARSE)).join(''),
};
