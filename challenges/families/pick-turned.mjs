import { Picture } from '../src/paint.mjs';
import { write } from '../src/shapes.mjs';
import { ground, guessPlaces, judgePlaces, range, someOf, tones } from '../src/draw-b.mjs';
import { FIRM } from './read-turned.mjs';

// An X looks the same on its head, and a Q nearly so.
const SIZE = 84, KNOWN = FIRM.filter(c => !'XQ'.includes(c));
/** Letters turned by several amounts; choose those turned as the question says. Other letters each time, so that only the turn counts. */
export default {
  id: 'pick-turned', group: 'choose', mode: 'pick', skills: ['turn in mind', 'compare'], senses: ['sight'], instead: 'hear-count',
  like: { 'MCA-Bench': 'Rotation Letter, Invert Letter' },
  // `apart` is the least difference in degrees between a right and a wrong letter, `loose` how far a right one may be off.
  levels: [{ apart: 180, loose: 0 }, { apart: 90, loose: 0 }, { apart: 60, loose: 4 }, { apart: 45, loose: 5 }, { apart: 35, loose: 6 }],
  make({ rng, set, style }) {
    const t = tones(style), head = set.apart === 180, degrees = head ? 180 : rng.pick(range(Math.floor(180 / set.apart)).map(i => (i + 1) * set.apart).filter(d => d < 180)), left = !head && rng.chance(.5), right = (left ? -1 : 1) * degrees, chosen = someOf(rng, 9, rng.int(2, 4)), assets = {};
    for (const i of range(9)) {
      const p = ground(new Picture(SIZE, SIZE, t.ground), rng, style, .6), free = 360 - 2 * set.apart, by = chosen.includes(i) ? right + (rng.next() - .5) * 2 * set.loose : right + set.apart + (head ? 0 : rng.next() * free);
      write(p, rng.pick(KNOWN), SIZE / 2 + rng.int(-3, 3), SIZE / 2 + rng.int(-3, 3), 34, t.ink, { turn: by * Math.PI / 180, width: 6 }); assets[`tile${i}`] = p.png();
    }
    return { ask: head ? { key: 'pick-turned.head' } : { key: `pick-turned.${left ? 'left' : 'right'}`, values: { n: degrees } }, view: { tiles: range(9).map(i => ({ src: `tile${i}`, w: SIZE, h: SIZE })), columns: 3, many: true }, assets, truth: { chosen } };
  },
  judge: judgePlaces,
  solve: truth => truth.chosen,
  guess: guessPlaces(1 / 3),
};
