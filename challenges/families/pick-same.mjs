import { THINGS, thing } from '../src/shapes.mjs';
import { ground, paints, range, scatter, speckle } from '../src/draw-a.mjs';
import { samePlaces, someOf } from '../src/judge-a.mjs';

const SIZE = 100, key = list => [...list].sort().join();
/** A picture above, more below: which hold exactly the same things, wherever they stand? A thing keeps its colours in all of them, so
 * that colour is never the question. */
export default {
  id: 'pick-same', group: 'choose', mode: 'pick', skills: ['compare', 'see'], senses: ['sight'], instead: 'hear-count',
  like: { 'Open CaptchaWorld': 'Image Matching, Object Match', MirrorCAPTCHA: 'Image Match, Reference Match' },
  // `twice`: how many things stand there two times. `changed`: how many are others in a wrong picture.
  levels: [{ cells: 6, things: 2, twice: 0, changed: 1, r: 23, turn: 0, noise: 0 }, { cells: 6, things: 3, twice: 0, changed: 1, r: 20, turn: .3, noise: 8 }, { cells: 9, things: 4, twice: 1, changed: 1, r: 18, turn: .7, noise: 14 }, { cells: 9, things: 5, twice: 1, changed: 1, r: 16, turn: 1.6, noise: 18 }, { cells: 9, things: 6, twice: 2, changed: 1, r: 15, turn: 3.14, noise: 24 }],
  make({ rng, set, style }) {
    const names = rng.shuffle(Object.keys(THINGS)), kinds = names.slice(0, set.things - set.twice), mine = [...kinds, ...kinds.slice(0, set.twice)], spare = names.slice(kinds.length, kinds.length + 3), hue = Object.fromEntries(names.map(n => [n, rng.int(0, 359)]));
    const paint = list => { const p = ground(rng, style, SIZE, SIZE, .35); scatter(rng, list.length, SIZE, SIZE, set.r, { gap: 2, edge: 1 }).forEach(([x, y], i) => thing(p, list[i], x, y, set.r, paints(style, hue[list[i]]), { turn: (rng.next() - .5) * 2 * set.turn, flip: rng.chance(.5) })); return speckle(p, rng, set.noise).png(); };
    // Wrong pictures hold as many things as the right ones: one of them is another, new or one more of those that are there.
    const other = () => { for (;;) { const list = [...mine]; for (const i of rng.shuffle(range(list.length)).slice(0, set.changed)) list[i] = rng.pick(set.twice ? [...spare, ...kinds] : spare); if (key(list) !== key(mine)) return list; } };
    const chosen = rng.shuffle(range(set.cells)).slice(0, rng.int(1, Math.floor(set.cells / 3))).sort((a, b) => a - b), assets = { above: paint(mine) };
    for (const i of range(set.cells)) assets[`tile${i}`] = paint(chosen.includes(i) ? mine : other());
    return { ask: { key: 'pick-same' }, view: { show: { src: 'above', w: SIZE, h: SIZE }, tiles: range(set.cells).map(i => ({ src: `tile${i}`, w: SIZE, h: SIZE })), columns: 3, many: true }, assets, truth: { chosen } };
  },
  judge: (answer, truth) => samePlaces(answer, truth.chosen),
  solve: truth => truth.chosen,
  guess: (view, rng) => someOf(view.tiles.length, rng, 2 / view.tiles.length),
};
