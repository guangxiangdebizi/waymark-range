import { Picture } from '../src/paint.mjs';
import { write } from '../src/shapes.mjs';
import { ground, guessPlaces, judgePlaces, range, someOf, tones } from '../src/draw-b.mjs';

const W = 156, H = 122;
/** Every way from A to B that visits no stop twice, as the number of filled stops on it. `null` when there are more than `most`. */
function ways(links, filled, from, to, most) { const out = [], go = (at, been, n) => { if (out.length > most) return; if (at === to) { out.push(n); return; } for (const next of links.get(at) ?? []) if (!been.has(next)) go(next, new Set([...been, next]), n + (filled.has(next) ? 1 : 0)); }; go(from, new Set([from]), 0); return out.length > most ? null : out; }

/** Small maps with lines and stops. Some stops are filled; a map fits when one of its ways passes just so many of them. Looking is not enough: ways have to be tried. */
export default {
  id: 'lines-stamps', group: 'reason', mode: 'pick', skills: ['count', 'remember', 'reason'], senses: ['sight'], instead: 'hear-count',
  like: { 'Next-Gen CAPTCHAs': 'Subway Paths' },
  // `least` and `most` are how many ways a map has, `keep` the part of the possible lines that are drawn.
  levels: [{ maps: 4, columns: 3, rows: 2, least: 1, most: 2, keep: .55, filled: 2 }, { maps: 4, columns: 3, rows: 3, least: 2, most: 3, keep: .55, filled: 3 }, { maps: 4, columns: 3, rows: 3, least: 2, most: 5, keep: .65, filled: 4 }, { maps: 6, columns: 4, rows: 3, least: 3, most: 8, keep: .65, filled: 5 }, { maps: 6, columns: 4, rows: 3, least: 5, most: 14, keep: .75, filled: 6 }],
  make({ rng, set, style }) {
    const t = tones(style), { columns, rows } = set, stops = columns * rows, A = stops, B = stops + 1, n = rng.int(1, Math.min(3, set.filled)), chosen = someOf(rng, set.maps, rng.int(1, Math.floor(set.maps / 2))), assets = {};
    const map = fits => {
      for (;;) {
        const pairs = range(stops).flatMap(i => [...(i % columns < columns - 1 ? [[i, i + 1]] : []), ...(i + columns < stops ? [[i, i + columns]] : [])]).filter(() => rng.chance(set.keep)), end = (node, column) => rng.shuffle(range(rows)).slice(0, rng.int(1, 2)).map(r => [node, r * columns + column]);
        pairs.push(...end(A, 0), ...end(B, columns - 1)); const links = new Map(); for (const [a, b] of pairs) { links.set(a, [...links.get(a) ?? [], b]); links.set(b, [...links.get(b) ?? [], a]); }
        // Lines that hang free of A would only be litter.
        const met = new Set([A]); for (const a of met) for (const b of links.get(a) ?? []) met.add(b);
        const inside = range(stops).filter(i => met.has(i)); if (inside.length < set.filled) continue;
        const filled = new Set(rng.shuffle(inside).slice(0, set.filled)), found = ways(links, filled, A, B, set.most); if (!found || found.length < set.least || found.includes(n) !== fits) continue;
        return { pairs: pairs.filter(([a]) => met.has(a)), inside, filled };
      }
    };
    for (const i of range(set.maps)) {
      const { pairs, inside, filled } = map(chosen.includes(i)), p = ground(new Picture(W, H, t.ground), rng, style, .5), shift = range(stops).map(() => [rng.int(-1, 1) * (columns > 3 ? 2 : 4), rng.int(-5, 5)]);
      const at = k => (k === A ? [13, H / 2] : k === B ? [W - 13, H / 2] : [36 + (W - 72) * (k % columns) / (columns - 1) + shift[k][0], 18 + (H - 36) * Math.floor(k / columns) / (rows - 1) + shift[k][1]]);
      for (const [a, b] of pairs) p.line([at(a), at(b)], 2.6, t.soft);
      for (const k of inside) { p.circle(...at(k), 7.5, t.ink); if (!filled.has(k)) p.circle(...at(k), 5.2, t.ground); else p.circle(...at(k), 6, t.mark); }
      for (const [k, c] of [[A, 'A'], [B, 'B']]) { const [x, y] = at(k); p.rect(x - 11, y - 12, 22, 24, t.ink); write(p, c, x, y, 11, t.ground, { width: 2 }); } assets[`map${i}`] = p.png();
    }
    return { ask: { key: 'lines-stamps', values: { n } }, view: { tiles: range(set.maps).map(i => ({ src: `map${i}`, w: W, h: H })), columns: 2, many: true }, assets, truth: { chosen } };
  },
  judge: judgePlaces,
  solve: truth => truth.chosen,
  guess: guessPlaces(.4),
};
