import { Picture, hsl, moved } from '../src/paint.mjs';
import { SHAPES } from '../src/shapes.mjs';
import { ground, isShare, nearest, onTrack, outlined, range, tones } from '../src/draw-b.mjs';

const W = 320, H = 190, PW = 108, PH = 92, APART = 98, NAMES = ['circle', 'square', 'triangle', 'star', 'cross', 'heart', 'drop', 'moon'];
/** Two layers: shapes below, their frames above. The upper one is moved along a curve until every shape sits in its frame. */
export default {
  id: 'slide-align', group: 'move', mode: 'slide', skills: ['compare', 'steer'], senses: ['sight'], instead: 'hear-count',
  like: { 'MCA-Bench': 'Align Sliders' },
  // `false` groups agree with the frames in all places but one; `dust` lies between the groups.
  levels: [{ shapes: 2, bend: 10, false: 0, dust: 0, within: 8 }, { shapes: 3, bend: 20, false: 0, dust: 6, within: 7 }, { shapes: 3, bend: 28, false: 1, dust: 12, within: 7 }, { shapes: 4, bend: 36, false: 1, dust: 20, within: 6 }, { shapes: 4, bend: 42, false: 1, dust: 32, within: 5 }],
  make({ rng, set, style }) {
    const t = tones(style), back = ground(new Picture(W, H, t.ground), rng, style, .6), sign = rng.chance(.5) ? 1 : -1, waves = rng.pick([1, 1.5]), track = range(41).map(i => [PW / 2 + (W - PW) * i / 40, H / 2 + set.bend * Math.sin(Math.PI * waves * i / 40) * sign]);
    // Of two groups one stands left and one right; which of them is false is chance. Nothing is right where the layer lies at first,
    // and all pairs of places that do not touch are as likely as one another.
    const last = W - PW / 2, first = PW / 2 + 22, room = last - APART - first, [near, far] = [rng.int(0, room), rng.int(0, room)].sort((a, b) => a - b), places = set.false ? rng.shuffle([first + near, first + APART + far]) : [rng.int(first + rng.int(0, 18), last)], goal = onTrack(track, nearest(track, [places[0], H / 2]).along), aside = set.false ? onTrack(track, nearest(track, [places[1], H / 2]).along) : null;
    const corners = rng.shuffle([[-30, -20], [30, -20], [-30, 21], [30, 21], [0, 0]].slice(0, set.shapes > 3 ? 4 : 5)).slice(0, set.shapes), names = rng.shuffle(NAMES), group = corners.map(([x, y], i) => ({ x: x + rng.int(-4, 4), y: y + rng.int(-4, 4), name: names[i], size: rng.int(12, 15), turn: rng.next() * .8 - .4, hue: rng.int(0, 359) }));
    for (let i = 0; i < set.dust; i++) back.circle(rng.int(0, W), rng.int(0, H), rng.int(2, 4), hsl(rng.int(0, 359), .35, style.dark ? .45 : .72));
    const odd = rng.int(0, set.shapes - 1), draw = ([x, y], swap) => group.forEach((g, i) => outlined(back, swap && i === odd ? names[set.shapes] : g.name, x + g.x, y + g.y, g.size, hsl(g.hue, .5, style.dark ? .6 : .55), t.ink, 1, { turn: g.turn }));
    draw(goal, false); if (aside) draw(aside, true);
    const piece = new Picture(PW, PH, [0, 0, 0, 0]).rect(1, 1, PW - 2, PH - 2, hsl(style.second, .5, style.dark ? .6 : .5, .14)).line([[1, 1], [PW - 1, 1], [PW - 1, PH - 1], [1, PH - 1], [1, 1]], 1.6, t.mark);
    for (const g of group) { const o = moved(SHAPES[g.name], PW / 2 + g.x, PH / 2 + g.y, { scale: g.size + 5, turn: g.turn }); piece.line([...o, o[0]], 2.4, t.mark); }
    return { ask: { key: 'slide-align' }, view: { back: { src: 'back', w: W, h: H }, piece: { src: 'piece', w: PW, h: PH }, track, turns: 0 }, assets: { back: back.png(), piece: piece.png() }, truth: { goal, track, within: set.within } };
  },
  judge(answer, truth) { if (!isShare(answer)) return { form: false }; const [x, y] = onTrack(truth.track, answer), off = Math.hypot(x - truth.goal[0], y - truth.goal[1]); return { right: off <= truth.within, off: Math.round(off * 10) / 10 }; },
  solve: truth => nearest(truth.track, truth.goal).along,
  guess: (_view, rng) => rng.next(),
};
