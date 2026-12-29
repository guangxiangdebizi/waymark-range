import { Picture, hsl, ring } from '../src/paint.mjs';
import { shape, thing } from '../src/shapes.mjs';
import { isShare, palette, range } from '../src/draw-b.mjs';

const W = 288, H = 200, R = 96, UPRIGHT = ['house', 'tower', 'tree', 'flower', 'cactus', 'car', 'boat', 'cup', 'umbrella', 'lamp', 'cat', 'turtle'], SHAPES = ['arrow', 'moon', 'drop', 'heart', 'triangle'];
/** A round picture that has to be turned: back to upright, which everybody knows, or from level 4 until it lies like another one, which has no upright. */
export default {
  id: 'slide-turn', group: 'move', mode: 'slide', skills: ['turn in mind', 'steer'], senses: ['sight'], instead: 'hear-count',
  like: { 'MCA-Bench': 'Rotate Block', 'Open CaptchaWorld': 'Rotation Match', MirrorCAPTCHA: 'Rotation Match', 'Next-Gen CAPTCHAs': 'Rotation Match' },
  // `cues` counts what shows the upright: things that stand, sky and sun, a level ground. `within` is in degrees.
  levels: [{ cues: 3, noise: 0, within: 14 }, { cues: 2, noise: 14, within: 12 }, { cues: 1, noise: 26, within: 10 }, { cues: 0, parts: 4, noise: 14, within: 9 }, { cues: 0, parts: 5, noise: 30, within: 8 }],
  make({ rng, set, style }) {
    const S = 2 * R, h = style.hue + 360, dark = style.dark, disc = new Picture(S, S, hsl(h, .4, dark ? .22 : .84)), assets = {}, away = rng.int(50, 310);
    if (set.cues > 2) disc.each((_r, _g, _b, _x, y) => hsl(h, .5, (dark ? .16 : .66) + y / S * .22));
    if (set.cues > 1) { disc.circle(rng.chance(.5) ? 52 : 140, 46, 14, hsl(46, .9, dark ? .75 : .6)); disc.rect(0, 136, S, S, hsl(100, .35, dark ? .3 : .55)); }
    if (set.cues) for (const i of range(set.cues)) thing(disc, rng.pick(UPRIGHT), [96, 48, 146][i] + rng.int(-4, 4), [112, 138, 140][i], [44, 22, 22][i], palette(rng.int(0, 359), dark));
    else {
      // Every part is of another kind and colour and lies at another distance: no turn but the whole one brings it back.
      const from = rng.next() * 7, names = rng.shuffle(SHAPES); for (const i of range(set.parts)) { const a = from + i / set.parts * 2 * Math.PI + (rng.next() - .5) * .5, far = 40 + (i % 3) * 9; shape(disc, names[i], R + far * Math.cos(a), R + far * Math.sin(a), 21 - (i % 2) * 5, hsl(h + i * 71, .55, dark ? .65 : .45), { turn: rng.next() * 7 }); }
    }
    if (set.noise) disc.each((r, g, b) => { const n = (rng.next() - .5) * 2 * set.noise; return [r + n, g + n, b + n]; });
    disc.cut(ring(R, R, R - 1, 80));
    // The reference lies at an angle of its own; an upright picture needs none.
    const lies = set.cues ? 0 : rng.int(0, 359), view = {}, rim = (p, r) => p.line([...ring(p.width / 2, p.height / 2, r, 80), [p.width / 2 + r, p.height / 2]], 2, hsl(h, .3, dark ? .7 : .4));
    if (!set.cues) { assets.show = rim(new Picture(128, 128, [0, 0, 0, 0]).put(disc, 64, 64, { turn: lies * Math.PI / 180, scale: 60 / R }), 60).png(); view.show = { src: 'show', w: 128, h: 128 }; }
    assets.turning = rim(new Picture(W, H, [0, 0, 0, 0]).put(disc, W / 2, H / 2, { turn: (lies - away) * Math.PI / 180 }), R).png();
    return { ask: { key: set.cues ? 'slide-turn' : 'slide-turn.match' }, view: { ...view, turning: { src: 'turning', w: W, h: H, turns: 1 } }, assets, truth: { away, within: set.within } };
  },
  judge(answer, truth) { if (!isShare(answer)) return { form: false }; const off = answer * 360 - truth.away; return { right: Math.abs(off) <= truth.within, off: Math.round(off * 10) / 10 }; },
  solve: truth => truth.away / 360,
  guess: (_view, rng) => .1 + rng.next() * .8,
};
