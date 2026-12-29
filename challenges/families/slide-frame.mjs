import { Picture, sheet } from '../src/paint.mjs';
import { THINGS, thing } from '../src/shapes.mjs';
import { ground, isShare, palette, range, smooth, tones } from '../src/draw-b.mjs';

const W = 240, H = 156;
/** The knob goes through pictures in which a line joins two things, another two each time. One of them joins the two that are asked for. */
export default {
  id: 'slide-frame', group: 'move', mode: 'slide', skills: ['compare', 'find', 'steer'], senses: ['sight'], instead: 'hear-count',
  like: { 'Open CaptchaWorld': 'Connect Icon' },
  // `near` pictures join one of the two with something else; `bow` is how far the line leaves the straight way; `grey` takes the colours from the reference.
  levels: [{ frames: 5, things: 4, near: 1, bow: 6, grey: false }, { frames: 7, things: 5, near: 3, bow: 14, grey: false }, { frames: 9, things: 6, near: 5, bow: 22, grey: false }, { frames: 11, things: 7, near: 7, bow: 30, grey: true }, { frames: 13, things: 8, near: 10, bow: 38, grey: true }],
  make({ rng, set, style }) {
    const t = tones(style), names = rng.shuffle(Object.keys(THINGS)).slice(0, set.things), hues = names.map(() => rng.int(0, 359)), from = rng.next() * 7, size = set.things > 6 ? 15 : 18;
    const spots = names.map((_, i) => { const a = from + i / set.things * 2 * Math.PI; return [W / 2 + 94 * Math.cos(a), H / 2 + 54 * Math.sin(a)]; }), base = ground(new Picture(W, H, t.ground), rng, style, .5);
    spots.forEach(([x, y], i) => { base.circle(x, y, size + 4, t.panel); thing(base, names[i], x, y, size - 1, palette(hues[i], style.dark)); });
    const pairs = rng.shuffle(range(set.things).flatMap(a => range(a).map(b => [b, a]))), asked = pairs.pop(), touches = p => p.some(i => asked.includes(i)), near = pairs.filter(touches).slice(0, set.near), others = [...near, ...pairs.filter(p => !near.includes(p)).sort((a, b) => touches(a) - touches(b))].slice(0, set.frames - 1);
    // The first picture is never the right one: a knob nobody touched must not be an answer.
    const right = rng.int(1, set.frames - 1), order = rng.shuffle(others); order.splice(right, 0, asked);
    const join = (p, a, b, k, r) => { const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], to = [W / 2 - mid[0], H / 2 - mid[1]], n = Math.hypot(...to) || 1, m = [mid[0] + to[0] / n * k, mid[1] + to[1] / n * k], end = (q, w) => { const e = Math.hypot(m[0] - q[0], m[1] - q[1]); return [q[0] + (m[0] - q[0]) / e * w, q[1] + (m[1] - q[1]) / e * w]; }, s = end(a, r), e = end(b, r); return p.line(smooth([s, m, e]), 3, t.mark).circle(...s, 4, t.mark).circle(...e, 4, t.mark); };
    const frames = order.map(([a, b]) => join(base.copy(), spots[a], spots[b], set.bow * (.5 + rng.next() * .5), size + 5));
    const show = new Picture(170, 60, t.panel);
    rng.shuffle(asked).forEach((k, i) => { thing(show, names[k], 32 + 106 * i, 30, 20, palette(hues[k], style.dark)); }); show.line([[60, 30], [110, 30]], 3, t.mark).circle(60, 30, 4, t.mark).circle(110, 30, 4, t.mark);
    if (set.grey) show.each((r, g, b) => { const v = (r + g + b) / 3; return [v, v, v]; });
    return { ask: { key: 'slide-frame' }, view: { show: { src: 'show', w: 170, h: 60 }, frames: { src: 'frames', w: W, h: H, frames: set.frames, step: 100 } }, assets: { show: show.png(), frames: sheet(frames).png() }, truth: { right, frames: set.frames } };
  },
  judge(answer, truth) { if (!isShare(answer)) return { form: false }; const got = Math.min(truth.frames - 1, Math.floor(answer * truth.frames)); return { right: got === truth.right, off: got - truth.right }; },
  solve: truth => (truth.right + .5) / truth.frames,
  guess: (view, rng) => (rng.int(1, view.frames.frames - 1) + .5) / view.frames.frames,
};
