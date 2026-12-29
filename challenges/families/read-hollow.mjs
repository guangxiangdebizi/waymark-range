import { Picture } from '../src/paint.mjs';
import { CLEAR, letter, write } from '../src/shapes.mjs';
import { ground, judgeText, through, tones } from '../src/draw-b.mjs';

// An M and a W fill up when their strokes are this wide.
const W = 300, H = 96, BODY = .34, OPEN = CLEAR.filter(c => !'MW'.includes(c));
/** Only the rim of the letters is drawn, and neighbours run into each other: there is no filled stroke and no gap to cut at. */
export default {
  id: 'read-hollow', group: 'read', mode: 'type', skills: ['read', 'tell apart'], senses: ['sight'], instead: 'hear-count',
  like: { 'MCA-Bench': 'Hollow Pattern' },
  // `into` is the part of its width by which a letter runs into the next one, `rim` the width of the line, `breaks` the holes in it.
  levels: [{ letters: 4, into: -.12, rim: 2.6, breaks: 0, turn: .06 }, { letters: 4, into: 0, rim: 2.3, breaks: 0, turn: .1 }, { letters: 5, into: .05, rim: 2.1, breaks: 8, turn: .14 }, { letters: 5, into: .09, rim: 1.8, breaks: 18, turn: .18 }, { letters: 6, into: .13, rim: 1.6, breaks: 32, turn: .22 }],
  make({ rng, set, style }) {
    const text = Array.from({ length: set.letters }, () => rng.pick(OPEN)).join(''), t = tones(style), plain = ground(new Picture(W, H, t.ground), rng, style, .7), p = plain.copy(), see = through(plain);
    const step = Math.min(58, (W - 24) / set.letters), size = step / ((1 + BODY) * (1 - set.into)), body = size * BODY, from = (W - step * set.letters) / 2, put = [...text].map((c, i) => [c, from + step * (i + .5), H / 2 + rng.int(-5, 5), { turn: (rng.next() - .5) * 2 * set.turn }]);
    // All rims first, then all insides: where two letters meet, the line between them is gone.
    for (const [c, x, y, how] of put) write(p, c, x, y, size, t.ink, { ...how, width: body });
    for (const [c, x, y, how] of put) write(p, c, x, y, size, see, { ...how, width: body - 2 * set.rim });
    for (let i = 0; i < set.breaks; i++) { const [c, x, y, how] = rng.pick(put), [px, py] = rng.pick(rng.pick(letter(c, x, y, size, how))), a = rng.next() * 7; p.circle(px + Math.cos(a) * body / 2, py + Math.sin(a) * body / 2, 2.6, see); }
    return { ask: { key: 'read-hollow' }, view: { picture: { src: 'text', w: W, h: H }, kind: 'text', length: set.letters }, assets: { text: p.png() }, truth: { text } };
  },
  judge: judgeText,
  solve: truth => truth.text,
  guess: (view, rng) => Array.from({ length: view.length }, () => rng.pick(OPEN)).join(''),
};
