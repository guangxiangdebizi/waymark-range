import { SHAPES, shape, thing } from '../src/shapes.mjs';
import { ground, paints, range, scatter, speckle } from '../src/draw-a.mjs';
import { samePlaces, someOf } from '../src/judge-a.mjs';

// Only things that look another way when left and right are exchanged, at a small size too.
const SIDED = ['plane', 'fish', 'bird', 'cup', 'key', 'boat', 'arrow', 'moon'], SIZE = 100;
/** Ways to be wrong, from plain to sly. A part is { name, x, y, flip }; `list` is the true mirror image. */
const WRONG = {
  1: (_rng, _list, plain) => plain, // not mirrored at all
  2: (rng, list) => { const [i, j] = rng.shuffle(range(list.length)); return list.map((a, k) => (k === i || k === j ? { ...a, x: list[k === i ? j : i].x, y: list[k === i ? j : i].y } : a)); }, // two have changed places
  3: (rng, list) => { const i = rng.int(0, list.length - 1); return list.map((a, k) => (k === i ? { ...a, flip: !a.flip } : a)); }, // one looks the other way
};
/** A picture above; below it mirror images, and some that are not. Choose those that are not. */
export default {
  id: 'pick-mirror', group: 'choose', mode: 'pick', skills: ['turn in mind', 'compare'], senses: ['sight'], instead: 'hear-count',
  like: { 'Next-Gen CAPTCHAs': 'Mirror' },
  levels: [{ cells: 4, parts: 2, sly: [1], r: 23, noise: 0 }, { cells: 4, parts: 3, sly: [1, 2], r: 20, noise: 8 }, { cells: 6, parts: 4, sly: [1, 2], r: 18, noise: 14 }, { cells: 6, parts: 5, sly: [2, 3], r: 16, noise: 20 }, { cells: 9, parts: 6, sly: [3], r: 15, noise: 26 }],
  make({ rng, set, style }) {
    const names = rng.shuffle(SIDED).slice(0, set.parts), hue = names.map(() => rng.int(0, 359)); let plain;
    // Things in one upright line would stand at the same places in the mirror: the picture has to have a left and a right.
    do plain = scatter(rng, set.parts, SIZE, SIZE, set.r, { gap: 1, edge: 1 }).map(([x, y], i) => ({ name: names[i], hue: hue[i], x, y, flip: rng.chance(.5) })); while (Math.max(...plain.map(a => Math.abs(a.x - SIZE / 2))) < 16);
    const mirrored = plain.map(a => ({ ...a, x: SIZE - a.x, flip: !a.flip }));
    const paint = list => { const p = ground(rng, style, SIZE, SIZE, .3); for (const a of list) (SHAPES[a.name] ? shape(p, a.name, a.x, a.y, set.r * .9, paints(style, a.hue)[0], { flip: a.flip }) : thing(p, a.name, a.x, a.y, set.r, paints(style, a.hue), { flip: a.flip })); return speckle(p, rng, set.noise).png(); };
    const chosen = rng.shuffle(range(set.cells)).slice(0, rng.int(1, Math.floor(set.cells / 2))).sort((a, b) => a - b), assets = { above: paint(plain) };
    for (const i of range(set.cells)) assets[`tile${i}`] = paint(chosen.includes(i) ? WRONG[rng.pick(set.sly)](rng, mirrored, plain) : mirrored);
    return { ask: { key: 'pick-mirror' }, view: { show: { src: 'above', w: SIZE, h: SIZE }, tiles: range(set.cells).map(i => ({ src: `tile${i}`, w: SIZE, h: SIZE })), columns: set.cells === 4 ? 2 : 3, many: true }, assets, truth: { chosen } };
  },
  judge: (answer, truth) => samePlaces(answer, truth.chosen),
  solve: truth => truth.chosen,
  guess: (view, rng) => someOf(view.tiles.length, rng, .4),
};
