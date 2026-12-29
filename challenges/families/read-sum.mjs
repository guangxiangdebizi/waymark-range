import { Picture } from '../src/paint.mjs';
import { write } from '../src/shapes.mjs';
import { ground, tones } from '../src/draw-b.mjs';

const W = 316, H = 76;
/** A sum in a picture. Reading it is one half and working it out the other; the report can tell the two apart by `read-letters`. */
export default {
  id: 'read-sum', group: 'read', mode: 'type', skills: ['read', 'compute'], senses: ['sight'], instead: 'hear-count',
  like: { 'MCA-Bench': 'Arithmetic Char', MirrorCAPTCHA: 'Type Arithmetic' },
  levels: [{ terms: 2, most: 9, signs: '+', turn: .08, lines: 0 }, { terms: 2, most: 20, signs: '+-', turn: .14, lines: 2 }, { terms: 3, most: 30, signs: '+-', turn: .2, lines: 3 }, { terms: 3, most: 50, signs: '+-×', turn: .25, lines: 5 }, { terms: 4, most: 60, signs: '+-×', turn: .3, lines: 7 }],
  make({ rng, set, style }) {
    let parts, total;
    // At most one × (it goes before + and -), its numbers small enough for the head, and nothing below zero.
    do {
      const signs = Array.from({ length: set.terms - 1 }, () => rng.pick([...set.signs])), times = signs.indexOf('×'), numbers = Array.from({ length: set.terms }, (_, i) => (times >= 0 && (i === times || i === times + 1) ? rng.int(2, 9) : rng.int(1, set.most)));
      parts = numbers.flatMap((n, i) => (i ? [signs[i - 1], n] : [n]));
      const flat = times < 0 ? parts : [...parts.slice(0, 2 * times), parts[2 * times] * parts[2 * times + 2], ...parts.slice(2 * times + 3)];
      total = signs.filter(s => s === '×').length > 1 || (set.signs.includes('×') && times < 0) ? -1 : flat.slice(1).reduce((sum, v, i) => (typeof v === 'string' ? sum : flat[i] === '-' ? sum - v : sum + v), flat[0]);
    } while (total < 0);
    const t = tones(style), p = ground(new Picture(W, H, t.ground), rng, style, .7), chars = parts.map(String).flatMap((s, i) => [...(i % 2 ? ` ${s} ` : s)]), wide = chars.reduce((n, c) => n + (c === ' ' ? .35 : 1), 0), step = Math.min(34, (W - 20) / wide); let x = (W - wide * step) / 2;
    for (const c of chars) { const w = c === ' ' ? .35 : 1; if (c !== ' ') write(p, c, x + w * step / 2, H / 2 + rng.int(-5, 5), Math.min(24, step * .66), t.ink, { turn: /\d/.test(c) ? (rng.next() - .5) * 2 * set.turn : 0 }); x += w * step; }
    // Lines slant, so that none of them is taken for a minus.
    for (let i = 0; i < set.lines; i++) { const a = rng.int(0, W - 60), up = rng.chance(.5); p.line([[a, up ? H : 0], [a + rng.int(30, 60), up ? 0 : H]], 1.2, t.ink); }
    return { ask: { key: 'read-sum' }, view: { picture: { src: 'text', w: W, h: H }, kind: 'number' }, assets: { text: p.png() }, truth: { text: String(total) } };
  },
  judge(answer, truth) { if (typeof answer !== 'string') return { form: false }; const got = answer.replace(/[\s=]+/g, ''); return { right: got === truth.text, off: Number(got) - Number(truth.text) || null }; },
  solve: truth => truth.text,
  guess: (_view, rng) => String(rng.int(6, 14)),
};
