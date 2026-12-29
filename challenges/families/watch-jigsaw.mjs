import { Picture, sheet } from '../src/paint.mjs';
import { shape } from '../src/shapes.mjs';
import { DOT, WAYS, back, film, mask, packed, plain, speck, streaming, tones } from '../src/draw-c.mjs';

const CELL = 40, SIZE = CELL * DOT, STEP = 90;
const swapping = { // `order` says which tile belongs at each place; both kinds are judged by that
  judge(answer, truth) { if (!Array.isArray(answer) || answer.length !== truth.order.length || [...answer].sort((a, b) => a - b).some((v, i) => v !== i)) return { form: false }; const off = truth.order.filter((t, i) => answer[i] !== t).length; return { right: off === 0, off }; },
  solve: truth => truth.order,
  guess: (view, rng) => rng.shuffle([...view.tiles.keys()]),
};
/** Tiles in a mixed order in which at most one lies where it belongs. `order[place]` is the tile that belongs there. */
const mix = (rng, n) => { for (;;) { const order = rng.shuffle([...Array(n).keys()]); if (order.filter((t, i) => t === i).length <= 1) return order; } };
const tiles = (n, frames) => Array.from({ length: n }, (_, i) => ({ src: `tile${i}`, w: SIZE, h: SIZE, frames, step: STEP }));
const common = { group: 'motion', mode: 'swap', senses: ['sight'], instead: 'hear-odd', atLeast: 1500 };

/** One large figure, seen only by the way its dots stream, cut into tiles. */
const hidden = {
  id: 'watch-jigsaw', ...common, skills: ['see', 'follow in time', 'compare'], like: { 'Next-Gen CAPTCHAs': 'Spooky Jigsaw' },
  levels: [{ columns: 2, rows: 2, keep: 1 }, { columns: 3, rows: 2, keep: .95 }, { columns: 3, rows: 2, keep: .85 }, { columns: 3, rows: 3, keep: .85 }, { columns: 3, rows: 3, keep: .75 }],
  make({ rng, set, style }) {
    const { columns, rows } = set, n = columns * rows, w = columns * CELL, h = rows * CELL, frames = 20, look = tones(style), way = rng.pick(WAYS), order = mix(rng, n);
    const part = (figure, i) => { const out = new Uint8Array(CELL * CELL), ox = i % columns * CELL, oy = Math.floor(i / columns) * CELL; for (let y = 0; y < CELL; y++) out.set(figure.subarray((oy + y) * w + ox, (oy + y) * w + ox + CELL), y * CELL); return out; };
    // No two tiles may look alike, or a right order would be judged wrong: figures are thrown until every pair differs in a good part of its dots.
    const alike = figure => { const all = [...Array(n).keys()].map(i => part(figure, i)); let least = 1; for (let a = 0; a < n; a++) for (let b = 0; b < a; b++) { let d = 0; for (let k = 0; k < all[a].length; k++) d += all[a][k] !== all[b][k]; least = Math.min(least, d / all[a].length); } return least; };
    let figure, best = -1; for (let k = 0; k < 40 && best < .2; k++) { const f = mask(w, h, p => shape(p, rng.pick(['circle', 'triangle', 'square', 'heart', 'moon', 'drop', 'hexagon']), w / 2 + rng.int(-8, 8), h / 2 + rng.int(-8, 8), Math.min(w, h) * (columns === rows ? .5 : .56), [0, 0, 0, 1], { turn: rng.next() * 6.28 })), d = alike(f); if (d > best) { best = d; figure = f; } }
    const all = streaming(rng, { w, h, frames, keep: set.keep, figure, way, ground: back(way), lit: look.lit }), assets = {}, parts = [];
    order.forEach((tile, place) => { assets[`tile${tile}`] = film(all.map(f => part(f, place)), CELL, CELL, look).png(); parts[tile] = { tile, w: CELL, h: CELL, figure: packed(part(figure, place)), way }; });
    return { ask: { key: 'watch-jigsaw' }, view: { tiles: tiles(n, frames), columns }, assets, truth: { order, hidden: parts, differ: best } };
  }, ...swapping,
};
/** A ball that rolls through every tile once. The tiles are plain: only the order in which the ball leaves one and enters another says how they lie. */
const relay = {
  id: 'watch-relay', ...common, skills: ['follow in time', 'remember', 'reason'], like: { 'Next-Gen CAPTCHAs': 'Dynamic Jigsaw' },
  // each: frames the ball is in one tile.
  levels: [{ columns: 2, rows: 2, each: 8 }, { columns: 3, rows: 2, each: 6 }, { columns: 3, rows: 2, each: 4 }, { columns: 3, rows: 3, each: 4 }, { columns: 3, rows: 3, each: 3 }],
  make({ rng, set, style }) {
    const { columns, rows } = set, n = columns * rows, look = plain(style), order = mix(rng, n), next = i => [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([x, y]) => [i % columns + x, Math.floor(i / columns) + y]).filter(([x, y]) => x >= 0 && y >= 0 && x < columns && y < rows).map(([x, y]) => y * columns + x);
    let way; do { way = [rng.int(0, n - 1)]; for (;;) { const free = next(way.at(-1)).filter(i => !way.includes(i)); if (!free.length) break; way.push(rng.pick(free)); } } while (way.length < n);
    // The ball crosses an edge somewhere on it, and between two frames: no frame shows it in two tiles.
    const middle = i => [i % columns * SIZE + SIZE / 2, Math.floor(i / columns) * SIZE + SIZE / 2], gates = way.slice(1).map((b, k) => { const p = middle(way[k]), q = middle(b), side = rng.int(-20, 20); return [(p[0] + q[0]) / 2 + (p[0] === q[0] ? side : 0), (p[1] + q[1]) / 2 + (p[1] === q[1] ? side : 0)]; });
    const spots = way.flatMap((tile, k) => { const c = middle(tile), a = gates[k - 1] ?? gates[k].map((v, j) => 2 * c[j] - v), b = gates[k] ?? gates[k - 1].map((v, j) => 2 * c[j] - v); return Array.from({ length: set.each }, (_, m) => { const t = .16 + .68 * m / (set.each - 1); return [0, 1].map(j => (1 - t) ** 2 * a[j] + 2 * t * (1 - t) * c[j] + t * t * b[j]); }); }), frames = [...spots, null, null, null, null];
    const assets = {}; order.forEach((tile, place) => { const ox = place % columns * SIZE, oy = Math.floor(place / columns) * SIZE; assets[`tile${tile}`] = sheet(frames.map(s => { const p = new Picture(SIZE, SIZE, look.ground); if (s) speck(p, s[0] - ox, s[1] - oy, 9, look.main); return p; })).png(); });
    return { ask: { key: 'watch-relay' }, view: { tiles: tiles(n, frames.length), columns }, assets, truth: { order, way } };
  }, ...swapping,
};
export default [hidden, relay];
