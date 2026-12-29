import { Picture, hsl, moved } from '../src/paint.mjs';
import { SHAPES } from '../src/shapes.mjs';
import { ground, guessPlaces, judgePlaces, plain, range, someOf, stacked, tones } from '../src/draw-b.mjs';

const SIZE = 96, NAMES = ['circle', 'square', 'triangle', 'star', 'cross', 'heart', 'moon'];
/** In every picture shapes lie on one another; what counts is the one at the very back, of which only a part is to be seen. */
export default {
  id: 'cells-behind', group: 'reason', mode: 'pick', skills: ['see', 'reason'], senses: ['sight'], instead: 'hear-count',
  like: { 'Next-Gen CAPTCHAs': 'Backmost Layer' },
  // `left` is the least part of the hindmost shape that stays visible, enough to name it; of the others at least .4 does. `bait` is how often a wrong picture holds the wanted shape further up. `hues`: with few colours the rims must do.
  levels: [{ shapes: 2, left: .66, bait: .5, hues: 6 }, { shapes: 3, left: .6, bait: .6, hues: 6 }, { shapes: 3, left: .54, bait: .8, hues: 4 }, { shapes: 4, left: .47, bait: .9, hues: 3 }, { shapes: 4, left: .4, bait: 1, hues: 1 }],
  make({ rng, set, style }) {
    const t = tones(style), wanted = rng.pick(NAMES), rest = NAMES.filter(n => n !== wanted), chosen = someOf(rng, 9, rng.int(2, 4)), assets = {}, first = rng.int(0, 359);
    for (const i of range(9)) {
      let stack, best = -Infinity;
      for (let tries = 0; tries < 160; tries++) {
        const names = rng.shuffle(rest).slice(0, set.shapes); if (chosen.includes(i)) names[0] = wanted; else if (rng.chance(set.bait)) names[rng.int(1, set.shapes - 1)] = wanted;
        const from = rng.next() * 7, next = names.map((name, k) => { const a = from + (k + (rng.next() - .5) * .4) / (set.shapes - 1) * 2 * Math.PI, far = k ? rng.int(17, 25) : 0; return { name, x: SIZE / 2 + far * Math.cos(a), y: SIZE / 2 + far * Math.sin(a), size: k ? rng.int(15, 20) : 28, turn: (rng.next() - .5) * .5 }; });
        const lines = next.map(s => moved(SHAPES[s.name], s.x, s.y, { scale: s.size, turn: s.turn })); if (tries < 150 && !plain(lines, .3)) continue;
        const { seen, under } = stacked(SIZE, SIZE, lines), worst = Math.min(seen[0] - set.left, ...seen.slice(1).map(v => v - .4));
        // Every shape above touches the hindmost one, or there would be two that lie at the back.
        if (worst > best && next.every((_, k) => !k || under(0, k) > .06 || tries > 150)) { best = worst; stack = next; } if (best >= 0) break;
      }
      const p = ground(new Picture(SIZE, SIZE, t.ground), rng, style, .5);
      stack.forEach((s, k) => { const o = moved(SHAPES[s.name], s.x, s.y, { scale: s.size, turn: s.turn }), h = first + (set.hues === 1 ? 0 : rng.int(0, set.hues - 1) * 360 / set.hues); p.polygon(o, hsl(h, .5, (style.dark ? .5 : .62) + (k % 2) * .1)).line([...o, o[0]], 2, t.ink); }); assets[`tile${i}`] = p.png();
    }
    return { ask: { key: 'cells-behind', values: { what: `shape.${wanted}` } }, view: { tiles: range(9).map(i => ({ src: `tile${i}`, w: SIZE, h: SIZE })), columns: 3, many: true }, assets, truth: { chosen } };
  },
  judge: judgePlaces,
  solve: truth => truth.chosen,
  guess: guessPlaces(1 / 3),
};
