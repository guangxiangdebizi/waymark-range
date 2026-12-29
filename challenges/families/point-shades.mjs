import { Picture, hsl, moved } from '../src/paint.mjs';
import { SHAPES } from '../src/shapes.mjs';
import { range } from '../src/draw-b.mjs';

const W = 312, H = 210;
/** Stars in many shades of one colour: the darkest and the lightest are asked for, in this order. */
export default {
  id: 'point-shades', group: 'point', mode: 'point', skills: ['see', 'compare'], senses: ['sight'], instead: 'hear-count',
  like: { 'MCA-Bench': 'Bright Dist' },
  // `apart` is the lightness between the darkest star and the next one, and at the light end alike; `slope` is how much the ground changes, which misleads the eye.
  levels: [{ stars: 5, apart: .16, slope: 0 }, { stars: 7, apart: .12, slope: .06 }, { stars: 9, apart: .09, slope: .14 }, { stars: 11, apart: .07, slope: .22 }, { stars: 12, apart: .055, slope: .3 }],
  make({ rng, set, style }) {
    const low = .2, high = .9, inner = range(set.stars - 2).map(() => low + set.apart + rng.next() * (high - low - 2 * set.apart)), shades = [low, high, ...inner], places = rng.shuffle(range(12)).slice(0, set.stars), way = rng.next() * 2 * Math.PI, p = new Picture(W, H), middle = style.dark ? .42 : .58;
    p.each((_r, _g, _b, x, y) => hsl(style.second, .18, middle + set.slope * ((x / W - .5) * Math.cos(way) + (y / H - .5) * Math.sin(way))));
    const spots = places.map(k => [39 + (k % 4) * 78 + rng.int(-9, 9), 36 + Math.floor(k / 4) * 69 + rng.int(-8, 8)]);
    spots.forEach(([x, y], i) => { const o = moved(SHAPES.star, x, y, { scale: 22, turn: rng.next() * 2 }); p.polygon(o, hsl(style.hue, .2, shades[i])).line([...o, o[0]], 1, hsl(style.second, .18, middle - .16)); });
    return { ask: { key: 'point-shades' }, view: { picture: { src: 'stars', w: W, h: H }, count: 2 }, assets: { stars: p.png() }, truth: { spots: spots.slice(0, 2), within: 22 } };
  },
  judge(answer, truth) { if (!Array.isArray(answer) || answer.length !== 2 || answer.some(p => !Array.isArray(p) || p.length !== 2 || !p.every(Number.isFinite))) return { form: false }; const off = Math.max(...answer.map(([x, y], i) => Math.hypot(x - truth.spots[i][0], y - truth.spots[i][1]))); return { right: off <= truth.within, off: Math.round(off) }; },
  solve: truth => truth.spots,
  guess: (view, rng) => range(view.count).map(() => [39 + rng.int(0, 3) * 78, 36 + rng.int(0, 2) * 69]),
};
