import { hsl, moved } from '../src/paint.mjs';
import { SHAPES } from '../src/shapes.mjs';
import { ground, range, speckle } from '../src/draw-a.mjs';
import { samePlaces, someOf } from '../src/judge-a.mjs';

const SIZE = 92, KNOWN = ['square', 'triangle', 'star', 'cross', 'heart', 'moon', 'drop', 'arrow'];
// Forms of joined squares: [[x, y], ...]. Two are the same form if turning or turning over makes one of the other.
const at0 = f => { const x = Math.min(...f.map(c => c[0])), y = Math.min(...f.map(c => c[1])); return f.map(c => [c[0] - x, c[1] - y]).sort((a, b) => a[0] - b[0] || a[1] - b[1]); };
const id = f => range(8).map(k => { let g = k > 3 ? f.map(([x, y]) => [-x, y]) : f; for (let i = 0; i < k % 4; i++) g = g.map(([x, y]) => [-y, x]); return at0(g).join(' '); }).sort()[0];
const beside = f => { const has = new Set(f.map(String)); return [...new Set(f.flatMap(([x, y]) => [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]).map(String))].filter(c => !has.has(c)).map(c => c.split(',').map(Number)); };
const joined = f => { const todo = [f[0]], left = new Set(f.slice(1).map(String)); while (todo.length) { const [x, y] = todo.pop(); for (const c of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) if (left.delete(String(c))) todo.push(c); } return left.size === 0; };
const grown = (rng, n) => { let f = [[0, 0]]; while (f.length < n) f = [...f, rng.pick(beside(f))]; return f; };
/** The same form with one square put somewhere else. */
const near = (rng, f) => { for (;;) { const rest = [...f]; rest.splice(rng.int(0, f.length - 1), 1); if (!joined(rest)) continue; const g = [...rest, rng.pick(beside(rest))]; if (id(g) !== id(f)) return g; } };

/** Shapes in every turn, colour and filling; one shape occurs more often than each of the others. */
export default {
  id: 'pick-most', group: 'choose', mode: 'pick', skills: ['turn in mind', 'compare', 'count'], senses: ['sight'], instead: 'hear-count',
  like: { 'Next-Gen CAPTCHAs': 'Rotation Match' },
  // `squares` 0: plain shapes. Else forms of so many squares. `lead`: how many more there are of the most frequent than of the next.
  levels: [{ cells: 9, kinds: 3, lead: 3, squares: 0, fillings: 1, noise: 0 }, { cells: 9, kinds: 4, lead: 2, squares: 0, fillings: 3, noise: 10 }, { cells: 9, kinds: 3, lead: 2, squares: 4, fillings: 1, noise: 14 }, { cells: 12, kinds: 3, lead: 2, squares: 5, fillings: 3, noise: 18 }, { cells: 12, kinds: 4, lead: 1, squares: 6, fillings: 3, noise: 26 }],
  make({ rng, set, style }) {
    let forms;
    if (!set.squares) forms = rng.shuffle(KNOWN).slice(0, set.kinds).map(name => [SHAPES[name]]);
    else {
      const list = [grown(rng, set.squares)], seen = new Set([id(list[0])]);
      while (list.length < set.kinds) { const g = set.squares > 4 ? near(rng, list[0]) : grown(rng, set.squares); if (!seen.has(id(g))) { seen.add(id(g)); list.push(g); } }
      // Drawn about their middle, a hair larger than a square, so that no seam shows between two.
      forms = list.map(f => { const mx = (Math.min(...f.map(c => c[0])) + Math.max(...f.map(c => c[0]))) / 2, my = (Math.min(...f.map(c => c[1])) + Math.max(...f.map(c => c[1]))) / 2, reach = Math.max(...f.map(([x, y]) => Math.hypot(Math.abs(x - mx) + .5, Math.abs(y - my) + .5))); return f.map(([x, y]) => [[-.52, -.52], [.52, -.52], [.52, .52], [-.52, .52]].map(([a, b]) => [(x - mx + a) / reach, (y - my + b) / reach])); });
    }
    let counts; do { counts = Array(set.kinds).fill(1); for (let i = set.kinds; i < set.cells; i++) counts[rng.int(0, set.kinds - 1)]++; counts.sort((a, b) => b - a); } while (counts[0] - counts[1] !== set.lead || counts[0] > set.cells - 3);
    const which = rng.shuffle(counts.flatMap((n, k) => Array(n).fill(k))), assets = {};
    which.forEach((k, i) => {
      const p = ground(rng, style, SIZE, SIZE, .4), h = rng.int(0, 359), one = hsl(h, .6, style.dark ? .62 : .42), two = hsl(h, .5, style.dark ? .8 : .66), filling = rng.int(0, set.fillings - 1), how = { turn: rng.next() * 2 * Math.PI, scale: 37 };
      for (const part of forms[k]) p.polygon(moved(part, SIZE / 2, SIZE / 2, how), filling === 0 ? one : filling === 1 ? (x, y) => ((x + y) % 8 < 4 ? one : two) : (x, y) => (Math.hypot(x % 8 - 4, y % 8 - 4) < 2.2 ? two : one));
      assets[`tile${i}`] = speckle(p, rng, set.noise).png();
    });
    return { ask: { key: 'pick-most' }, view: { tiles: which.map((_, i) => ({ src: `tile${i}`, w: SIZE, h: SIZE })), columns: 3, many: true }, assets, truth: { chosen: range(set.cells).filter(i => which[i] === 0) } };
  },
  judge: (answer, truth) => samePlaces(answer, truth.chosen),
  solve: truth => truth.chosen,
  guess: (view, rng) => someOf(view.tiles.length, rng, .5),
};
