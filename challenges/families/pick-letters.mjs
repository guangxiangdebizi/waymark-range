import { hsl } from '../src/paint.mjs';
import { write } from '../src/shapes.mjs';
import { ground, ink, range, speckle } from '../src/draw-a.mjs';
import { samePlaces, someOf } from '../src/judge-a.mjs';

// Without O and Q, which a line can turn into one another, and without Y, which is a vowel to some.
const ABC = [...'ABCDEFGHIJKLMNPRSTUVWXZ'], VOWELS = [...'AEIU'], at = c => c.charCodeAt(0);
/** One letter in each picture; choose by what the letter is: a vowel, or its place in the alphabet. */
export default {
  id: 'pick-letters', group: 'choose', mode: 'pick', skills: ['read', 'reason'], senses: ['sight'], instead: 'hear-count',
  like: { 'MCA-Bench': 'Vowel Select' },
  // `rule` 1: vowels. 2: also before or after a letter. 3: between two letters.
  levels: [{ cells: 9, rule: 1, turn: .1, lines: 0, noise: 0 }, { cells: 9, rule: 1, turn: .3, lines: 1, noise: 12 }, { cells: 12, rule: 2, turn: .4, lines: 2, noise: 20 }, { cells: 12, rule: 2, turn: .5, lines: 4, noise: 28 }, { cells: 16, rule: 3, turn: .6, lines: 5, noise: 40 }],
  make({ rng, set, style }) {
    let key, values = {}, fits, bound = [];
    if (set.rule === 1) { key = 'pick-letters-vowels'; fits = c => VOWELS.includes(c); }
    else if (set.rule === 2) { const a = rng.pick([...'GHJKLMNPRS']), after = rng.chance(.5); key = after ? 'pick-letters-after' : 'pick-letters-before'; values = { a }; bound = [a]; fits = c => (after ? at(c) > at(a) : at(c) < at(a)); }
    else { const a = rng.pick([...'BCDEFGH']), b = String.fromCharCode(at(a) + rng.int(8, 11)); key = 'pick-letters-between'; values = { a, b }; bound = [a, b]; fits = c => at(c) > at(a) && at(c) < at(b); }
    // The letters that bound the question are not among the pictures: "after M" leaves it open to some whether M counts.
    const cells = set.cells, columns = cells > 9 ? 4 : 3, size = columns === 4 ? 68 : 92, yes = rng.shuffle(ABC.filter(c => fits(c) && !bound.includes(c))), no = rng.shuffle(ABC.filter(c => !fits(c) && !bound.includes(c))), chosen = rng.shuffle(range(cells)).slice(0, rng.int(Math.floor(cells / 4), Math.floor(cells / 2.2))).sort((a, b) => a - b), assets = {};
    let y = 0, n = 0;
    for (const i of range(cells)) {
      const p = ground(rng, style, size, size, .5), c = chosen.includes(i) ? yes[y++ % yes.length] : no[n++ % no.length], dark = style.dark;
      write(p, c, size / 2 + rng.int(-4, 4), size / 2 + rng.int(-4, 4), size * (.36 + rng.next() * .08), hsl(rng.int(0, 359), .6, dark ? .74 : .33), { turn: (rng.next() - .5) * 2 * set.turn, slant: (rng.next() - .5) * .3 });
      for (let k = 0; k < set.lines; k++) p.line([[0, rng.int(0, size)], [size / 2, rng.int(0, size)], [size, rng.int(0, size)]], 1.3, ink(style, .7));
      assets[`tile${i}`] = speckle(p, rng, set.noise).png();
    }
    return { ask: { key, values }, view: { tiles: range(cells).map(i => ({ src: `tile${i}`, w: size, h: size })), columns, many: true }, assets, truth: { chosen } };
  },
  judge: (answer, truth) => samePlaces(answer, truth.chosen),
  solve: truth => truth.chosen,
  guess: (view, rng) => someOf(view.tiles.length, rng, 1 / 3),
};
