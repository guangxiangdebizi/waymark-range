import { hsl } from '../src/paint.mjs';
import { ground, range, ribbon, soft, speckle } from '../src/draw-a.mjs';
import { sameNumber } from '../src/judge-a.mjs';

const FINE = 6;
/** Closed bands in a plait: how many are there? A band runs along the diagonals of a net and is thrown back at the rim and at breaks
 * inside. The breaks are chosen by chance, so a small change somewhere makes two bands of one: only following them tells. */
export default {
  id: 'count-loops', group: 'count', mode: 'type', skills: ['see', 'count', 'steer'], senses: ['sight'], instead: 'hear-count',
  like: { 'Next-Gen CAPTCHAs': 'Illusory Ribbons' },
  // `tones`: colours for all bands together. With one colour for each the colours can be counted; with one for all they cannot.
  levels: [{ columns: 3, rows: 3, unit: 36, most: 5, tones: 5, noise: 0 }, { columns: 3, rows: 3, unit: 36, most: 5, tones: 2, noise: 6 }, { columns: 4, rows: 3, unit: 33, most: 6, tones: 1, noise: 10 }, { columns: 5, rows: 3, unit: 28, most: 7, tones: 1, noise: 14 }, { columns: 5, rows: 4, unit: 26, most: 8, tones: 1, noise: 20 }],
  make({ rng, set, style }) {
    const X = 2 * set.columns, Y = 2 * set.rows, u = set.unit, EDGE = 12, W = X * u + 2 * EDGE, H = Y * u + 2 * EDGE, nodes = range((X + 1) * (Y + 1)).map(i => [i % (X + 1), Math.floor(i / (X + 1))]).filter(([x, y]) => (x + y) % 2), free = nodes.filter(([x, y]) => x > 0 && y > 0 && x < X && y < Y), wanted = rng.int(1, set.most);
    // A band is a list of [x, y, what the place does to it, direction in which it arrives].
    const bands = breaks => {
      const out = [], seen = new Set();
      for (const start of nodes) for (const way of [[1, 1], [1, -1]]) {
        let [x, y] = start, [dx, dy] = way; const band = [];
        if (x + dx > X || y + dy > Y || y + dy < 0) continue;
        for (;;) {
          x += dx; y += dy; const does = x === 0 || x === X ? '|' : y === 0 || y === Y ? '-' : breaks.get(`${x},${y}`) ?? '+', mark = `${x},${y},${dx},${dy}`; if (seen.has(mark)) break;
          band.push([x, y, does, dx, dy]); seen.add(mark); const [nx, ny] = [does === '|' ? -dx : dx, does === '-' ? -dy : dy]; seen.add(`${x},${y},${-nx},${-ny}`); dx = nx; dy = ny;
        }
        if (band.length) out.push(band);
      }
      return out;
    };
    // Some breaks by chance, then one place after another is changed until the number is right. A step away from it is taken now and
    // then: two bands that cross only one another could never become three otherwise.
    const breaks = new Map(rng.shuffle(free).slice(0, rng.int(1, Math.ceil(free.length * .4))).map(([x, y]) => [`${x},${y}`, rng.pick(['|', '-'])])); let found = bands(breaks);
    while (found.length !== wanted) {
      const at = rng.pick(free).join(), was = breaks.get(at), now = rng.pick(['|', '-', '+']); if (now === '+') breaks.delete(at); else breaks.set(at, now);
      const got = bands(breaks); if (Math.abs(got.length - wanted) <= Math.abs(found.length - wanted) || rng.chance(.25)) found = got; else if (was) breaks.set(at, was); else breaks.delete(at);
    }
    const p = ground(rng, style, W, H, .3), hue = rng.int(0, 359), wide = u * .3, dark = hsl(hue, .4, style.dark ? .06 : .16), over = [];
    found.forEach((band, i) => {
      const fill = hsl(hue + (i % set.tones) * 360 / set.tones, .55, style.dark ? .64 : .56), shine = hsl(hue + (i % set.tones) * 360 / set.tones, .5, style.dark ? .8 : .76);
      // Where it is thrown back it stays on its own side of the break, so that two bands there do not touch.
      const line = soft(band.map(([x, y, does, dx, dy]) => [EDGE + u * (x - (does === '|' ? .3 * dx : 0)), EDGE + u * (y - (does === '-' ? .3 * dy : 0))]), { closed: true, fine: FINE }), coats = [[wide + 4, dark], [wide, fill], [wide * .3, shine]];
      for (const [w, c] of coats) ribbon(p, line, w, c, { closed: true });
      const again = k => coats.forEach(([w, c], i) => ribbon(p, range(i ? 7 : 5).map(j => line[(k * FINE + j - (i ? 3 : 2) + line.length) % line.length]), w, c));
      // Over and under in turn: the band that falls passes above where columns meet, the one that rises where rows meet.
      band.forEach(([x, , does, dx, dy], k) => { if (does === '+' && (dx === dy) === (x % 2 === 0)) over.push(() => again(k)); });
    });
    for (const paint of over) paint();
    return { ask: { key: 'count-loops' }, view: { picture: { src: 'picture', w: W, h: H }, kind: 'number' }, assets: { picture: speckle(p, rng, set.noise).png() }, truth: { sum: wanted } };
  },
  judge: (answer, truth) => sameNumber(answer, truth.sum),
  solve: truth => String(truth.sum),
  guess: (_view, rng) => String(rng.int(1, 7)),
};
