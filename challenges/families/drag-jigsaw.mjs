import { Picture, hsl, moved } from '../src/paint.mjs';
import { SHAPES } from '../src/shapes.mjs';
import { patchwork, range, tones } from '../src/draw-b.mjs';

const W = 306, PLACE = 180, H = 252, R = 25;
/** Pieces cut out of a picture lie below it. At first each has an outline of its own; from level 3 all have the same one and only what is on them tells where they belong. */
export default {
  id: 'drag-jigsaw', group: 'move', mode: 'drag', skills: ['compare', 'find', 'steer'], senses: ['sight'], instead: 'hear-count',
  like: { 'Next-Gen CAPTCHAs': 'Static Jigsaw' },
  levels: [{ pieces: 2, alike: false, noise: 0, within: 13 }, { pieces: 3, alike: false, noise: 6, within: 12 }, { pieces: 3, alike: true, noise: 10, within: 11 }, { pieces: 4, alike: true, noise: 18, within: 10 }, { pieces: 5, alike: true, noise: 28, within: 9 }],
  make({ rng, set, style }) {
    const t = tones(style), picture = new Picture(W, PLACE), back = new Picture(W, H, t.panel), assets = {}, spots = patchwork(picture, rng, style, 3, 2, 37);
    if (set.noise) picture.each((r, g, b) => { const n = (rng.next() - .5) * 2 * set.noise; return [r + n, g + n, b + n]; });
    // Every hole lies over the middle of another thing, so that its rim still shows whose middle is missing.
    const holes = rng.shuffle(spots).slice(0, set.pieces).map(([x, y]) => [x + rng.int(-6, 6), y + rng.int(-6, 6)]), names = set.alike ? holes.map(() => style.piece) : rng.shuffle(['circle', 'square', 'triangle', 'star', 'cross', 'heart']).slice(0, set.pieces), outline = (i, x, y) => moved(SHAPES[names[i]], x, y, { scale: R }), loop = o => [...o, o[0]];
    const items = holes.map(([x, y], i) => {
      const s = 2 * R + 4, piece = picture.crop(Math.round(x) - R - 2, Math.round(y) - R - 2, s, s).cut(outline(i, s / 2, s / 2)).line(loop(outline(i, s / 2, s / 2)), 1.6, hsl(0, 0, style.dark ? .95 : .15)); assets[`piece${i}`] = piece.png();
      return { src: `piece${i}`, w: s, h: s, x: Math.round(W / set.pieces * (i + .5)), y: (PLACE + H) / 2 };
    });
    holes.forEach(([x, y], i) => picture.polygon(outline(i, x, y), t.ground).line(loop(outline(i, x, y)), 1.4, t.ink));
    back.data.set(picture.data); assets.back = back.png();
    return { ask: { key: 'drag-jigsaw' }, view: { back: { src: 'back', w: W, h: H }, items }, assets, truth: { holes: holes.map(h => h.map(Math.round)), within: set.within } };
  },
  judge(answer, truth) { if (!Array.isArray(answer) || answer.length !== truth.holes.length || answer.some(p => !Array.isArray(p) || p.length !== 2 || !p.every(Number.isFinite))) return { form: false }; const off = Math.max(...answer.map(([x, y], i) => Math.hypot(x - truth.holes[i][0], y - truth.holes[i][1]))); return { right: off <= truth.within, off: Math.round(off * 10) / 10 }; },
  solve: truth => truth.holes,
  guess: (view, rng) => view.items.map(() => [rng.int(40, W - 40), rng.int(40, PLACE - 40)]),
};
