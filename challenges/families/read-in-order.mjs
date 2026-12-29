import { Picture } from '../src/paint.mjs';
import { CLEAR, write } from '../src/shapes.mjs';
import { ground, judgeText, range, tones } from '../src/draw-b.mjs';

const W = 310, H = 190, LETTERS = CLEAR.filter(c => /[A-Z]/.test(c));
/** Letters lie about, each with a small number at its side: typed from the lowest number to the highest, not as they lie. */
export default {
  id: 'read-in-order', group: 'read', mode: 'type', skills: ['read', 'find', 'compare'], senses: ['sight'], instead: 'hear-count',
  like: { 'MCA-Bench': 'Sequential Letter' },
  // `skip` is the largest step from one number to the next; `bare` letters have no number and are left out.
  levels: [{ letters: 4, skip: 1, bare: 0, turn: .1 }, { letters: 5, skip: 1, bare: 0, turn: .2 }, { letters: 5, skip: 3, bare: 1, turn: .3 }, { letters: 6, skip: 5, bare: 2, turn: .4 }, { letters: 7, skip: 8, bare: 3, turn: .5 }],
  make({ rng, set, style }) {
    const t = tones(style), p = ground(new Picture(W, H, t.ground), rng, style, .7), letters = rng.shuffle(LETTERS).slice(0, set.letters + set.bare), places = rng.shuffle(range(10)); let number = 0;
    letters.forEach((c, i) => {
      const x = 31 + (places[i] % 5) * 62 + rng.int(-4, 4), y = 48 + Math.floor(places[i] / 5) * 94 + rng.int(-10, 10);
      p.circle(x, y, 25, t.panel); write(p, c, x - 3, y - 2, 24, t.ink, { turn: (rng.next() - .5) * 2 * set.turn });
      if (i >= set.letters) return;
      number += rng.int(1, set.skip); const digits = String(number), bx = x + 19, by = y + 19;
      p.circle(bx, by, 12, t.mark); [...digits].forEach((d, k) => write(p, d, bx + (k - (digits.length - 1) / 2) * 9, by, 8, t.ground, { width: 1.7 }));
    });
    return { ask: { key: set.bare ? 'read-in-order.bare' : 'read-in-order' }, view: { picture: { src: 'text', w: W, h: H }, kind: 'text', length: set.letters }, assets: { text: p.png() }, truth: { text: letters.slice(0, set.letters).join('') } };
  },
  judge: judgeText,
  solve: truth => truth.text,
  guess: (view, rng) => rng.shuffle(LETTERS).slice(0, view.length).join(''),
};
