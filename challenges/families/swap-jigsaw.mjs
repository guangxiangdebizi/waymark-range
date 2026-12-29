import { Picture, hsl } from '../src/paint.mjs';
import { patchwork, range, smooth } from '../src/draw-b.mjs';

const N = 3, TILE = 92, SIZE = N * TILE;
/** A picture in nine parts, some of them in each other's place. Lines run across every border, so that a right neighbour can be told from a wrong one. */
export default {
  id: 'swap-jigsaw', group: 'move', mode: 'swap', skills: ['compare', 'find', 'reason'], senses: ['sight'], instead: 'hear-count',
  like: { 'MCA-Bench': '3x3 Jig-swap' },
  // `moved` parts are out of place. `hues` are the colours of the lines: six name the row and the column of a part, one leaves only where they meet.
  levels: [{ moved: 2, hues: 6, noise: 0 }, { moved: 4, hues: 6, noise: 8 }, { moved: 6, hues: 3, noise: 14 }, { moved: 9, hues: 2, noise: 20 }, { moved: 9, hues: 1, noise: 30 }],
  make({ rng, set, style }) {
    const p = new Picture(SIZE, SIZE), first = rng.int(0, 359), line = i => hsl(first + (i % set.hues) * 360 / set.hues, .75, style.dark ? .66 : .42); patchwork(p, rng, style, N, N, 26);
    // Six lines, three each way. At every border each has a place of its own.
    range(2 * N).forEach(i => { const middle = TILE * (i % N + .5), ways = range(N + 1).map(k => [k * TILE, middle + rng.int(-34, 34)]); p.line(smooth(ways.map(([a, b]) => (i < N ? [a, b] : [b, a])), 8), 5, line(i)); });
    if (set.noise) p.each((r, g, b) => { const n = (rng.next() - .5) * 2 * set.noise; return [r + n, g + n, b + n]; });
    // `home[i]` is where the part that lies at i belongs. One ring through all moved parts: none of them is in its place by chance.
    const home = range(N * N), out = rng.shuffle(home).slice(0, set.moved), assets = {}; out.forEach((place, k) => { home[place] = out[(k + 1) % out.length]; });
    home.forEach((from, i) => { assets[`part${i}`] = p.crop(TILE * (from % N), TILE * Math.floor(from / N), TILE, TILE).png(); });
    return { ask: { key: 'swap-jigsaw' }, view: { tiles: home.map((_, i) => ({ src: `part${i}`, w: TILE, h: TILE })), columns: N }, assets, truth: { order: range(N * N).map(place => home.indexOf(place)) } };
  },
  judge(answer, truth) { if (!Array.isArray(answer) || answer.length !== truth.order.length || answer.some(i => !Number.isInteger(i))) return { form: false }; const off = answer.filter((v, i) => v !== truth.order[i]).length; return { right: off === 0, off }; },
  solve: truth => truth.order,
  guess(view, rng) { const order = view.tiles.map((_, i) => i), [a, b] = rng.shuffle(order); [order[a], order[b]] = [order[b], order[a]]; return order; },
};
