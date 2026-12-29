import { APART, PLAIN, ground, ink, named, outlined, scatter, speckle } from '../src/draw-a.mjs';
import { anywhere, nearPoints } from '../src/judge-a.mjs';

const W = 320, H = 210;
/** One shape among others, named by its form and, from level 2, by its colour too: then the same form is there in other colours. */
export default {
  id: 'point-shape', group: 'point', mode: 'point', skills: ['see', 'find'], senses: ['sight'], instead: 'hear-count',
  like: { 'Open CaptchaWorld': 'Geometry Click', 'MCA-Bench': 'Geometry Shape' },
  // `twins`: how many others share the form, and how many share the colour.
  levels: [{ shapes: 4, twins: 0, r: 30, turn: .1, noise: 0 }, { shapes: 7, twins: 1, r: 25, turn: .4, noise: 10 }, { shapes: 11, twins: 2, r: 20, turn: .8, noise: 18 }, { shapes: 17, twins: 3, r: 16, turn: 3.14, noise: 26 }, { shapes: 26, twins: 4, r: 13, turn: 3.14, noise: 40 }],
  make({ rng, set, style }) {
    const form = rng.pick(PLAIN), colour = rng.pick(APART), forms = PLAIN.filter(f => f !== form), colours = APART.filter(c => c !== colour), all = [[form, colour]];
    for (let i = 0; i < set.twins; i++) all.push([form, colours[i % colours.length]], [rng.pick(forms), colour]);
    while (all.length < set.shapes) all.push([rng.pick(forms), rng.pick(set.twins ? colours : APART)]);
    const spots = scatter(rng, all.length, W, H, set.r, { gap: 3 }), p = ground(rng, style, W, H, .6);
    all.forEach(([f, c], i) => outlined(p, f, ...spots[i], set.r * .95, named(c), ink(style, .6), { turn: (rng.next() - .5) * 2 * set.turn }));
    return { ask: { key: set.twins ? 'point-shape-colour' : 'point-shape', values: { shape: `shape.${form}`, ...(set.twins ? { colour: `colour.${colour}` } : {}) } }, view: { picture: { src: 'picture', w: W, h: H }, count: 1 }, assets: { picture: speckle(p, rng, set.noise).png() }, truth: { at: [spots[0]], within: set.r } };
  },
  judge: (answer, truth) => nearPoints(answer, truth.at, truth.within),
  solve: truth => truth.at,
  guess: (view, rng) => [anywhere(view.picture, rng)],
};
