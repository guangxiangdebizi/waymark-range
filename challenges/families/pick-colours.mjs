import { APART, COLOURS, PLAIN, ground, ink, named, outlined, range, scatter, speckle } from '../src/draw-a.mjs';
import { samePlaces, someOf } from '../src/judge-a.mjs';

const SIZE = 96;
/** Small shapes in several colours. Which pictures hold exactly so many colours, or this colour and not that one? */
export default {
  id: 'pick-colours', group: 'choose', mode: 'pick', skills: ['see', 'count', 'tell apart'], senses: ['sight'], instead: 'hear-count',
  like: { 'Next-Gen CAPTCHAs': 'Color Counting', 'MCA-Bench': 'Color Discrimination' },
  // `most` colours in one picture, `large` and `small` are the radii of the shapes. Orange joins at level 5.
  levels: [{ cells: 6, shapes: 4, most: 3, large: 13, small: 13, palette: 5, noise: 0 }, { cells: 9, shapes: 6, most: 3, large: 12, small: 10, palette: 5, noise: 8 }, { cells: 9, shapes: 8, most: 4, large: 11, small: 8, palette: 5, noise: 14 }, { cells: 9, shapes: 10, most: 5, large: 10, small: 6.5, palette: 5, noise: 18 }, { cells: 12, shapes: 12, most: 5, large: 9, small: 5.5, palette: 6, noise: 22 }],
  make({ rng, set, style }) {
    const palette = set.palette > APART.length ? Object.keys(COLOURS) : APART, by = rng.pick(['number', 'name']), n = rng.int(2, set.most), [has, lacks] = rng.shuffle(palette), rest = palette.filter(c => c !== has && c !== lacks), some = (list, k) => rng.shuffle(list).slice(0, k);
    const colours = right => {
      if (by === 'number') return some(palette, right ? n : rng.pick(range(Math.min(set.most + 1, palette.length)).map(k => k + 1).filter(k => k !== n && Math.abs(k - n) <= 2)));
      const more = some(rest, rng.int(1, Math.min(rest.length, set.most - 1)));
      return right ? [has, ...more] : rng.pick([[has, lacks, ...more.slice(1)], [lacks, ...more], more]);
    };
    const chosen = rng.shuffle(range(set.cells)).slice(0, rng.int(2, Math.floor(set.cells / 2.2))).sort((a, b) => a - b), assets = {};
    for (const i of range(set.cells)) {
      const list = colours(chosen.includes(i)), p = ground(rng, style, SIZE, SIZE, .3), radii = range(set.shapes).map(k => (k < list.length ? set.small + rng.next() * (set.large - set.small) : set.large - rng.next() * (set.large - set.small) / 2));
      // Every colour of the list once, then again as it comes. The largest are placed first, or the last would find no room.
      const all = radii.map((r, k) => ({ r, c: list[k] ?? rng.pick(list) })).sort((a, b) => b.r - a.r), spots = scatter(rng, all.length, SIZE, SIZE, all.map(a => a.r), { gap: 2, edge: 1 });
      all.forEach((a, k) => outlined(p, rng.pick(PLAIN), ...spots[k], a.r, named(a.c), ink(style, .5), { turn: rng.next() * 6 })); assets[`tile${i}`] = speckle(p, rng, set.noise).png();
    }
    return { ask: by === 'number' ? { key: 'pick-colours-number', values: { n } } : { key: 'pick-colours-name', values: { has: `colour.${has}`, lacks: `colour.${lacks}` } }, view: { tiles: range(set.cells).map(i => ({ src: `tile${i}`, w: SIZE, h: SIZE })), columns: 3, many: true }, assets, truth: { chosen } };
  },
  judge: (answer, truth) => samePlaces(answer, truth.chosen),
  solve: truth => truth.chosen,
  guess: (view, rng) => someOf(view.tiles.length, rng, 1 / 3),
};
