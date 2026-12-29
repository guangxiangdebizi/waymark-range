import { Picture, hsl, moved } from '../src/paint.mjs';
import { SHAPES } from '../src/shapes.mjs';
import { ground, guessPlaces, judgePlaces, plain, range, someOf, stacked, tones } from '../src/draw-b.mjs';

const SIZE = 100, NAMES = ['circle', 'square', 'triangle', 'star', 'cross', 'heart', 'moon'], FRONT = NAMES.filter(n => n !== 'moon'); // a moon in front would lie on hardly anything
/** One shape in front, several half hidden behind it. A picture fits when the front one is right and, from level 3, when the number of a kind behind it is right too. */
export default {
  id: 'cells-layers', group: 'reason', mode: 'pick', skills: ['see', 'count', 'reason'], senses: ['sight'], instead: 'hear-count',
  like: { 'Next-Gen CAPTCHAs': 'Layered Stack' },
  // `behind` shapes lie under the front one, each still visible by at least `left`; `count` asks for a number of them.
  levels: [{ behind: 2, left: .6, count: false, hues: 6 }, { behind: 3, left: .55, count: false, hues: 6 }, { behind: 4, left: .5, count: true, hues: 4 }, { behind: 5, left: .45, count: true, hues: 3 }, { behind: 6, left: .4, count: true, hues: 1 }],
  make({ rng, set, style }) {
    const t = tones(style), top = rng.pick(FRONT), [under, ...rest] = rng.shuffle(NAMES.filter(k => k !== top)), n = set.count ? rng.int(1, set.behind - 1) : 1, chosen = someOf(rng, 9, rng.int(2, 4)), assets = {}, first = rng.int(0, 359);
    for (const i of range(9)) {
      const fits = chosen.includes(i), wrongTop = !fits && rng.chance(.4), front = wrongTop ? rng.pick([under, ...rest].filter(k => FRONT.includes(k))) : top;
      // A wrong picture has another shape in front, or another number of the kind behind it. Without a count "one behind it" means any number.
      let many = set.count ? n : rng.int(1, set.behind); if (!fits && !wrongTop) { if (set.count) { do many = rng.int(0, set.behind); while (many === n); } else many = 0; }
      const kinds = rng.shuffle([...Array(many).fill(under), ...Array.from({ length: set.behind - many }, () => rng.pick([top, ...rest].filter(k => k !== front)))]);
      // Each one behind is moved until the front one covers it a little, and leaves enough of it and of its corners to name and count it.
      const line = q => moved(SHAPES[q.name], q.x, q.y, { scale: q.size, turn: q.turn }), over = { name: front, x: SIZE / 2, y: SIZE / 2, size: 25, turn: (rng.next() - .5) * .4 }, from = rng.next() * 7, stack = [];
      kinds.forEach((name, k) => {
        let best = null;
        for (let tries = 0; tries < 60; tries++) {
          const a = from + (k + (rng.next() - .5) * .3) / set.behind * 2 * Math.PI, far = rng.int(23, 33), q = { name, x: SIZE / 2 + far * Math.cos(a), y: SIZE / 2 + far * Math.sin(a), size: set.behind > 4 ? 13 : 15, turn: (rng.next() - .5) * .7 };
          // What costs little is asked first: how near the last ones are, then the corners, and the area only when it still matters.
          const lines = [line(q), line(over)], near = Math.min(...stack.map(o => Math.hypot(o.x - q.x, o.y - q.y) / q.size - 1.7), 0); let worth = near + (plain(lines, .5) ? 0 : -.5);
          if (!best || worth > best.worth) { const { seen, under } = stacked(SIZE, SIZE, lines); worth += Math.min(seen[0] - set.left, 0) + Math.min(under(0, 1) - .06, 0) * 9; }
          if (!best || worth > best.worth) best = { worth, q }; if (best.worth === 0) break;
        }
        stack.push(best.q);
      });
      stack.push(over);
      const p = ground(new Picture(SIZE, SIZE, t.ground), rng, style, .5);
      stack.forEach((s, k) => { const o = moved(SHAPES[s.name], s.x, s.y, { scale: s.size, turn: s.turn }), h = first + (set.hues === 1 ? 0 : rng.int(0, set.hues - 1) * 360 / set.hues); p.polygon(o, hsl(h, .5, (style.dark ? .48 : .6) + (k === set.behind ? .14 : 0))).line([...o, o[0]], 2, t.ink); }); assets[`tile${i}`] = p.png();
    }
    return { ask: set.count ? { key: 'cells-layers.count', values: { top: `shape.${top}`, n, under: `shape.${under}` } } : { key: 'cells-layers', values: { top: `shape.${top}`, under: `shape.${under}` } }, view: { tiles: range(9).map(i => ({ src: `tile${i}`, w: SIZE, h: SIZE })), columns: 3, many: true }, assets, truth: { chosen } };
  },
  judge: judgePlaces,
  solve: truth => truth.chosen,
  guess: guessPlaces(1 / 3),
};
