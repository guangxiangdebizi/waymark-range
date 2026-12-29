import { Picture, hsl, moved } from '../src/paint.mjs';
import { SHAPES, shape } from '../src/shapes.mjs';

const W = 320, H = 180;
/** A piece is cut out of a picture; a slider brings it back. Levels add clutter, make the gap fainter and put false gaps beside it. */
export default {
  id: 'slide-gap', group: 'move', mode: 'slide', skills: ['find', 'steer'], senses: ['sight'], instead: 'hear-count',
  like: { 'Open CaptchaWorld': 'Slide Puzzle', 'MCA-Bench': 'Sliding Block', MirrorCAPTCHA: 'Slide Puzzle' },
  levels: [{ clutter: 8, shade: .55, false: 0, within: 7 }, { clutter: 16, shade: .45, false: 0, within: 6 }, { clutter: 26, shade: .36, false: 1, within: 5 }, { clutter: 36, shade: .28, false: 2, within: 5 }, { clutter: 48, shade: .2, false: 3, within: 4 }],
  make({ rng, set, style }) {
    const size = 24, x = rng.int(110, W - size - 14), y = rng.int(size + 10, H - size - 10), back = new Picture(W, H), base = style.hue + rng.int(-15, 15);
    back.each((_r, _g, _b, px, py) => hsl(base + py / 4, .35, (style.dark ? .3 : .78) - py / H * .15));
    for (let i = 0; i < set.clutter; i++) shape(back, rng.pick(Object.keys(SHAPES)), rng.int(0, W), rng.int(0, H), rng.int(8, 30), hsl(base + rng.int(-70, 70), .4, style.dark ? .25 + rng.next() * .3 : .5 + rng.next() * .35, .8), { turn: rng.next() * 6 });
    const outline = (cx, cy) => moved(SHAPES[style.piece], cx, cy, { scale: size }), piece = back.crop(x - size - 2, y - size - 2, 2 * size + 4, 2 * size + 4).cut(outline(size + 2, size + 2));
    const loop = o => [...o, o[0]], hole = (cx, cy, k) => { back.polygon(outline(cx, cy), [0, 0, 0, set.shade * k]); back.line(loop(outline(cx, cy)), 1.2, [255, 255, 255, set.shade]); };
    piece.line(loop(outline(size + 2, size + 2)), 1.6, [255, 255, 255, .9]);
    hole(x, y, 1);
    // A false gap has another height or another shape: whoever looks at the piece can tell.
    for (let i = 0; i < set.false; i++) { const fx = rng.int(90, W - size - 10); if (Math.abs(fx - x) < 2 * size) continue; back.polygon(moved(SHAPES[style.piece === 'triangle' ? 'square' : 'triangle'], fx, y + rng.int(-6, 6), { scale: size, turn: rng.next() * 6 }), [0, 0, 0, set.shade]); }
    return { ask: { key: 'slide-gap' }, view: { back: { src: 'back', w: W, h: H }, piece: { src: 'piece', w: piece.width, h: piece.height }, track: [[size + 2, y], [W - size - 2, y]], turns: 0 }, assets: { back: back.png(), piece: piece.png() }, truth: { x, within: set.within, from: size + 2, to: W - size - 2 } };
  },
  // The answer is how far along the track the piece stands, 0 to 1.
  judge(answer, truth) { if (typeof answer !== 'number' || !(answer >= 0 && answer <= 1)) return { form: false }; const off = truth.from + answer * (truth.to - truth.from) - truth.x; return { right: Math.abs(off) <= truth.within, off: Math.round(off * 10) / 10 }; },
  solve: truth => (truth.x - truth.from) / (truth.to - truth.from),
  guess: (_view, rng) => rng.next(),
};
