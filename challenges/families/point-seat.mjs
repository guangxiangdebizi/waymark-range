import { hsl } from '../src/paint.mjs';
import { write } from '../src/shapes.mjs';
import { ground, ink, range, speckle } from '../src/draw-a.mjs';
import { nearPoints } from '../src/judge-a.mjs';

const EDGE = 24, AISLE = 14, NAMES = 'ABCDEFGHIJKLM';
/** Rows of seats as in a hall: click the one that is named. By its letter and number, by counting from a side, or by a walk from another. */
export default {
  id: 'point-seat', group: 'point', mode: 'point', skills: ['find', 'count'], senses: ['sight'], instead: 'hear-count',
  like: { 'Open CaptchaWorld': 'Coordinates' },
  // `way` 1: letter and number. 2: counted from two sides, nothing is written at the edge. 3: a walk. `bow`: px by which a row is bent.
  levels: [{ columns: 5, rows: 4, pitch: 50, aisles: 0, bow: 0, way: 1, noise: 0 }, { columns: 7, rows: 5, pitch: 38, aisles: 1, bow: 0, way: 1, noise: 8 }, { columns: 8, rows: 6, pitch: 33, aisles: 1, bow: 10, way: 2, noise: 12 }, { columns: 9, rows: 7, pitch: 29, aisles: 2, bow: 16, way: 2, noise: 18 }, { columns: 9, rows: 8, pitch: 29, aisles: 2, bow: 22, way: 3, noise: 26 }],
  make({ rng, set, style }) {
    // An aisle is a gap in the raster: whoever divides the width by the number of columns misses.
    const cuts = rng.shuffle(range(set.columns - 1)).slice(0, set.aisles), x = c => EDGE + set.pitch * (c + .5) + AISLE * cuts.filter(k => k < c).length, W = Math.ceil(x(set.columns - 1) + set.pitch / 2 + 6), H = Math.ceil(EDGE + set.pitch * set.rows + set.bow + 6), up = rng.chance(.5);
    const seat = (c, r) => { const t = (x(c) - (W + EDGE) / 2) / ((W - EDGE) / 2); return [x(c), EDGE + set.pitch * (r + .5) + set.bow * (up ? t * t : 1 - t * t)]; };
    const p = ground(rng, style, W, H, .4), half = set.pitch * .39, dark = ink(style);
    for (const c of range(set.columns)) for (const r of range(set.rows)) { const [sx, sy] = seat(c, r), h = style.hue + rng.int(0, 1) * 150; p.rect(sx - half, sy - half, 2 * half, 2 * half, hsl(h, .45, style.dark ? .5 : .62)); p.rect(sx - half, sy + half * .45, 2 * half, half * .55, hsl(h, .45, style.dark ? .36 : .46)); }
    if (set.way !== 2) { for (const c of range(set.columns)) write(p, NAMES[c], x(c), Math.min(11, seat(c, 0)[1] - half - 9), 9, dark, { width: 1.7 }); for (const r of range(set.rows)) write(p, String(r + 1), 11, seat(0, r)[1], 9, dark, { width: 1.7 }); }
    let c = rng.int(0, set.columns - 1), r = rng.int(0, set.rows - 1), ask;
    if (set.way === 1) ask = { key: 'point-seat-name', values: { column: NAMES[c], row: r + 1 } };
    else if (set.way === 2) { const right = rng.chance(.5), bottom = rng.chance(.5); ask = { key: 'point-seat-count', values: { row: bottom ? set.rows - r : r + 1, side: `from.${bottom ? 'bottom' : 'top'}`, column: right ? set.columns - c : c + 1, other: `from.${right ? 'right' : 'left'}` } }; }
    else {
      const from = [c, r]; let a, b; do { a = rng.int(-6, 6); b = rng.int(-5, 5); } while (Math.abs(a) < 2 || Math.abs(b) < 2 || c + a < 0 || c + a >= set.columns || r + b < 0 || r + b >= set.rows);
      c += a; r += b; ask = { key: 'point-seat-walk', values: { column: NAMES[from[0]], row: from[1] + 1, a: Math.abs(a), across: `side.${a > 0 ? 'right' : 'left'}`, b: Math.abs(b), down: `side.${b > 0 ? 'down' : 'up'}` } };
    }
    return { ask, view: { picture: { src: 'picture', w: W, h: H }, count: 1 }, assets: { picture: speckle(p, rng, set.noise).png() }, truth: { at: [seat(c, r)], within: set.pitch / 2 - .5 } };
  },
  judge: (answer, truth) => nearPoints(answer, truth.at, truth.within),
  solve: truth => truth.at,
  guess: (view, rng) => [[rng.int(EDGE + 10, view.picture.w - 16), rng.int(EDGE + 10, view.picture.h - 16)]],
};
