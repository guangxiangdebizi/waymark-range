import { hsl, moved } from '../src/paint.mjs';
import { APART, ground, ink, named, range, scatter, speckle } from '../src/draw-a.mjs';
import { sameNumber } from '../src/judge-a.mjs';

const W = 320, H = 210, PIPS = { 1: [[0, 0]], 2: [[-1, -1], [1, 1]], 3: [[-1, -1], [0, 0], [1, 1]], 4: [[-1, -1], [1, -1], [-1, 1], [1, 1]], 5: [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]], 6: [[-1, -1], [-1, 0], [-1, 1], [1, -1], [1, 0], [1, 1]] };
const BODY = [[-1, -.72], [-.92, -.92], [-.72, -1], [.72, -1], [.92, -.92], [1, -.72], [1, .72], [.92, .92], [.72, 1], [-.72, 1], [-.92, .92], [-1, .72]];
/** Dice seen from above: how many pips together? From level 4 only the dice of one colour count. */
export default {
  id: 'count-dice', group: 'count', mode: 'type', skills: ['see', 'count', 'reason'], senses: ['sight'], instead: 'hear-count',
  like: { 'Open CaptchaWorld': 'Dice Count' },
  levels: [{ dice: 2, others: 0, r: 29, turn: .2, noise: 0 }, { dice: 4, others: 0, r: 26, turn: .6, noise: 10 }, { dice: 6, others: 0, r: 22, turn: 3.14, noise: 18 }, { dice: 5, others: 4, r: 19, turn: 3.14, noise: 24 }, { dice: 7, others: 6, r: 16, turn: 3.14, noise: 32 }],
  make({ rng, set, style }) {
    const colours = rng.shuffle(APART), faces = range(set.dice + set.others).map(() => rng.int(1, 6)), p = ground(rng, style, W, H, .5), spots = scatter(rng, faces.length, W, H, set.r * 1.3, { gap: 2, edge: 0 });
    faces.forEach((face, i) => {
      const c = colours[i < set.dice ? 0 : 1 + i % 2], turn = (rng.next() - .5) * 2 * set.turn, [x, y] = spots[i], body = moved(BODY, x, y, { scale: set.r, turn }), pip = c === 'yellow' ? hsl(40, .5, .14) : hsl(0, 0, .98);
      p.polygon(moved(BODY, x + 2, y + 3, { scale: set.r, turn }), [0, 0, 0, .3]); p.polygon(body, named(c)); p.line([...body, body[0]], 1.4, ink(style, .8));
      for (const [px, py] of moved(PIPS[face], x, y, { scale: set.r * .54, turn })) p.circle(px, py, set.r * .17, pip);
    });
    return { ask: set.others ? { key: 'count-dice-colour', values: { colour: `colour.${colours[0]}` } } : { key: 'count-dice' }, view: { picture: { src: 'picture', w: W, h: H }, kind: 'number' }, assets: { picture: speckle(p, rng, set.noise).png() }, truth: { sum: faces.slice(0, set.dice).reduce((a, b) => a + b, 0) } };
  },
  judge: (answer, truth) => sameNumber(answer, truth.sum),
  solve: truth => String(truth.sum),
  // The middle of what some dice give.
  guess: (_view, rng) => String(rng.int(6, 27)),
};
