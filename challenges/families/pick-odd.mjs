import { hsl } from '../src/paint.mjs';
import { ground, outlined, range, speckle } from '../src/draw-a.mjs';
import { samePlaces } from '../src/judge-a.mjs';

const SIZE = 92, BASES = ['circle', 'square', 'hexagon', 'pentagon'];
const apart = (a, b) => Math.abs(((a - b) % 360 + 540) % 360 - 180);
/** A sign of our own: a plain body with a hand, a dot and a small triangle at three angles. The angles are what makes it this sign. */
function sign(p, { body, angles }, x, y, r, turn, style, hue) {
  const to = (deg, far) => { const a = deg * Math.PI / 180 + turn; return [x + far * r * Math.cos(a), y + far * r * Math.sin(a)]; }, dark = hsl(hue, .5, .2), light = hsl(hue, .3, .95);
  outlined(p, body, x, y, r, hsl(hue, .5, style.dark ? .6 : .52), dark, { turn });
  p.line([[x, y], to(angles[0], .76)], r * .15, light); p.circle(x, y, r * .13, light); p.circle(...to(angles[1], .56), r * .17, dark);
  p.polygon([to(angles[2], .78), to(angles[2] + 26, .46), to(angles[2] - 26, .46)], light);
}
/** The same sign many times; in one of them a part has moved. From level 4 each is turned and coloured in its own way. */
export default {
  id: 'pick-odd', group: 'choose', mode: 'pick', skills: ['tell apart', 'compare'], senses: ['sight'], instead: 'hear-count',
  like: { 'Open CaptchaWorld': 'Unusual Detection', MirrorCAPTCHA: 'Semantic Area' },
  // `moved` in degrees, `turn` in radians to either side.
  levels: [{ cells: 6, moved: 130, turn: 0, tones: 1, noise: 0 }, { cells: 9, moved: 90, turn: 0, tones: 1, noise: 10 }, { cells: 9, moved: 65, turn: .12, tones: 1, noise: 18 }, { cells: 9, moved: 100, turn: 3.14, tones: 4, noise: 18 }, { cells: 12, moved: 75, turn: 3.14, tones: 6, noise: 26 }],
  make({ rng, set, style }) {
    let angles, other, body = rng.pick(BASES);
    do { angles = range(3).map(() => rng.int(0, 359)); const part = rng.int(0, 2), by = set.moved * (rng.chance(.5) ? 1 : -1); other = angles.map((a, i) => (i === part ? (a + by + 360) % 360 : a)); } while ([angles, other].some(l => l.some((a, i) => l.slice(0, i).some(b => apart(a, b) < 48))));
    const odd = rng.int(0, set.cells - 1), hues = range(set.tones).map(i => (style.hue + 40 + i * 360 / set.tones) % 360), assets = {};
    for (const i of range(set.cells)) { const p = ground(rng, style, SIZE, SIZE, .4); sign(p, { body, angles: i === odd ? other : angles }, SIZE / 2 + rng.int(-3, 3), SIZE / 2 + rng.int(-3, 3), 33, (rng.next() - .5) * 2 * set.turn, style, rng.pick(hues)); assets[`tile${i}`] = speckle(p, rng, set.noise).png(); }
    return { ask: { key: set.turn > 1 ? 'pick-odd-turned' : 'pick-odd' }, view: { tiles: range(set.cells).map(i => ({ src: `tile${i}`, w: SIZE, h: SIZE })), columns: 3, many: false }, assets, truth: { chosen: [odd] } };
  },
  judge: (answer, truth) => samePlaces(answer, truth.chosen),
  solve: truth => truth.chosen,
  guess: (view, rng) => [rng.int(0, view.tiles.length - 1)],
};
