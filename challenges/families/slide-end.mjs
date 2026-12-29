import { Picture, hsl, moved } from '../src/paint.mjs';
import { SHAPES } from '../src/shapes.mjs';
import { ground, isShare, nearest, onTrack, outlined, range, tones } from '../src/draw-b.mjs';

const W = 320, H = 130, FROM = 26, TO = 294, SIZE = 15;
/** A block is taken along a rail to the flag. There is nothing to work out, so all of it lies in the hand; the flag stands somewhere else each time. */
export default {
  id: 'slide-end', group: 'move', mode: 'slide', skills: ['see', 'steer'], senses: ['sight'], instead: 'hear-count',
  like: { MirrorCAPTCHA: 'Slide Line' },
  // `others` are marks that are no flag, `bend` how far the rail swings, `uneven` how much the block runs ahead of the knob or behind it.
  levels: [{ others: 0, bend: 0, uneven: 0, within: 12 }, { others: 1, bend: 10, uneven: 0, within: 10 }, { others: 2, bend: 18, uneven: .3, within: 9 }, { others: 3, bend: 26, uneven: .5, within: 8 }, { others: 4, bend: 32, uneven: .7, within: 7 }],
  make({ rng, set, style }) {
    const t = tones(style), swings = rng.pick([1, 1.5, 2]), sign = rng.chance(.5) ? 1 : -1, back = ground(new Picture(W, H, t.ground), rng, style, .6);
    const track = range(61).map(i => { const u = i / 60, s = u + set.uneven * Math.sin(2 * Math.PI * u) / (2 * Math.PI) * sign; return [FROM + (TO - FROM) * s, 78 + set.bend * Math.sin(Math.PI * swings * s) * sign]; });
    // Marks stand far enough apart that a block at one of them is not at the next.
    const slots = rng.shuffle(range(6)).slice(0, set.others + 1), at = slots.map(s => onTrack(track, nearest(track, [FROM + 62 + s * 40 + rng.int(-5, 5), 78]).along)), [goal, ...rest] = at;
    back.line(track, 9, t.panel).line(track, 2, t.soft);
    rest.forEach(([x, y], i) => outlined(back, ['circle', 'diamond', 'triangle', 'cross'][i], x, y - 24, 8, t.soft, t.ink));
    for (const [x, y] of rest) back.line([[x, y - 14], [x, y + 5]], 2, t.soft);
    back.line([[goal[0], goal[1] + 5], [goal[0], goal[1] - 42]], 2.4, t.ink).polygon([[goal[0], goal[1] - 42], [goal[0] + 20, goal[1] - 35], [goal[0], goal[1] - 27]], t.mark);
    const o = moved(SHAPES[style.piece], SIZE + 2, SIZE + 2, { scale: SIZE }), piece = new Picture(2 * SIZE + 4, 2 * SIZE + 4, [0, 0, 0, 0]).polygon(o, hsl(style.second, .6, style.dark ? .6 : .5, .8)).line([...o, o[0]], 1.8, t.ink);
    return { ask: { key: 'slide-end' }, view: { back: { src: 'back', w: W, h: H }, piece: { src: 'piece', w: piece.width, h: piece.height }, track, turns: 0 }, assets: { back: back.png(), piece: piece.png() }, truth: { goal, track, within: set.within } };
  },
  judge(answer, truth) { if (!isShare(answer)) return { form: false }; const [x, y] = onTrack(truth.track, answer), off = Math.hypot(x - truth.goal[0], y - truth.goal[1]); return { right: off <= truth.within, off: Math.round(off * 10) / 10 }; },
  solve: truth => nearest(truth.track, truth.goal).along,
  guess: (_view, rng) => .2 + rng.next() * .75,
};
