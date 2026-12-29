import { THINGS, thing } from '../src/shapes.mjs';
import { ground, paints, scatter, speckle } from '../src/draw-a.mjs';
import { anywhere, nearPoints } from '../src/judge-a.mjs';

const W = 320, H = 210;
/** Things in a picture, to be clicked in the order the question names them. */
export default {
  id: 'point-order', group: 'point', mode: 'point', skills: ['see', 'find', 'remember'], senses: ['sight'], instead: 'hear-count',
  like: { 'Open CaptchaWorld': 'Click Order', MirrorCAPTCHA: 'Click Order' },
  levels: [{ asked: 2, others: 1, r: 30, turn: .1, noise: 0 }, { asked: 3, others: 1, r: 27, turn: .4, noise: 10 }, { asked: 3, others: 4, r: 23, turn: .7, noise: 18 }, { asked: 4, others: 6, r: 19, turn: 1.2, noise: 26 }, { asked: 5, others: 8, r: 16, turn: 3.14, noise: 40 }],
  make({ rng, set, style }) {
    const names = rng.shuffle(Object.keys(THINGS)).slice(0, set.asked + set.others), spots = scatter(rng, names.length, W, H, set.r), p = ground(rng, style, W, H, .6);
    names.forEach((name, i) => thing(p, name, ...spots[i], set.r, paints(style, rng.int(0, 359)), { turn: (rng.next() - .5) * 2 * set.turn, flip: rng.chance(.5) }));
    return { ask: { key: 'point-order', values: { what: names.slice(0, set.asked).map(n => `thing.${n}`) } }, view: { picture: { src: 'picture', w: W, h: H }, count: set.asked }, assets: { picture: speckle(p, rng, set.noise).png() }, truth: { at: spots.slice(0, set.asked), within: set.r } };
  },
  judge: (answer, truth) => nearPoints(answer, truth.at, truth.within),
  solve: truth => truth.at,
  guess: (view, rng) => Array.from({ length: view.count }, () => anywhere(view.picture, rng)),
};
