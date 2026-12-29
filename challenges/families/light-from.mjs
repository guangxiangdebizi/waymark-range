import { Picture, hsl } from '../src/paint.mjs';
import { FACE, SIDES, camera, dot, ground, guessPlaces, hull, judgePlaces, nearest, plus, range, someOf, tones } from '../src/draw-b.mjs';

// Solids on a plain. Their shadows are worked out, not drawn by eye: every point goes down along the light until it meets the ground.
const round = (r, y, n = 18) => range(n).map(i => [r * Math.cos(i / n * 2 * Math.PI), y, r * Math.sin(i / n * 2 * Math.PI)]);
const SOLIDS = {
  post: h => ({ r: .17, parts: [[...round(.17, 0), ...round(.17, -h)]], top: round(.17, -h) }),
  drum: h => ({ r: .34, parts: [[...round(.34, 0), ...round(.34, -h * .75)]], top: round(.34, -h * .75) }),
  cone: h => ({ r: .36, parts: [[...round(.36, 0), [0, -h * 1.1, 0]]] }),
  ball: h => ({ r: .27, parts: [[...round(.07, 0), ...round(.07, -h * .7)], range(7).flatMap(i => { const a = i / 6 * Math.PI; return round(.27 * Math.sin(a), -h * .75 - .27 * Math.cos(a), 14); })] }),
  tent: h => ({ r: .36, parts: [[[-.33, 0, -.33], [.33, 0, -.33], [.33, 0, .33], [-.33, 0, .33], [0, -h, 0]]] }),
  box: h => ({ r: .3, box: [.26, h], parts: [[-1, 1].flatMap(x => [-1, 1].flatMap(z => [0, -h].map(y => [x * .26, y, z * .26])))] }),
};
const turn = (a, [x, y, z]) => [x * Math.cos(a) - z * Math.sin(a), y, x * Math.sin(a) + z * Math.cos(a)], PITCH = .86;
/** One scene. `sides[i]` is where the shadow of solid i falls to, in radians on the ground. */
function scene(w, h, rng, style, sides, long) {
  // Three solids are drawn smaller: they need room for their shadows.
  const UNIT = sides.length > 2 ? 26 : 33, t = tones(style), p = ground(new Picture(w, h, t.panel), rng, style, .6), cam = camera(0, PITCH, w / 2, h / 2 + UNIT * .24, UNIT), wide = w / UNIT / 2 - .55, deep = (h / 2 - UNIT * .7) / UNIT / Math.sin(PITCH); let things, best = null;
  // No solid stands in the shadow of another, and shadows end inside the picture where that can be had.
  for (let tries = 0; tries < 300; tries++) {
    things = sides.map(side => { const tall = .72 + rng.next() * .4; return { ...SOLIDS[rng.pick(Object.keys(SOLIDS))](tall), tall, side, at: [(rng.next() * 2 - 1) * wide, 0, (rng.next() * 2 - 1) * deep], spin: rng.next() * 1.5, hue: rng.int(0, 359) }; });
    const ends = things.map(s => [s.at[0] + Math.cos(s.side) * s.tall * long, s.at[2] + Math.sin(s.side) * s.tall * long]), clash = things.some((a, i) => things.some((b, k) => i !== k && (Math.hypot(a.at[0] - b.at[0], a.at[2] - b.at[2]) < a.r + b.r + .25 || nearest([[a.at[0], a.at[2]], ends[i]], [b.at[0], b.at[2]]).off < a.r + b.r + .08))), out = Math.max(...ends.map(([x, z]) => Math.max(Math.abs(x) - wide - .3, Math.abs(z) - deep - .1, 0)));
    if (!clash && (!best || out < best.out)) best = { out, things }; if (best && best.out === 0) break;
  }
  things = (best ?? { things }).things.sort((a, b) => b.at[2] - a.at[2]); const shade = hsl(style.hue, .25, style.dark ? .1 : .5);
  for (const s of things) for (const part of s.parts) p.polygon(hull(part.map(v => { const [x, y, z] = plus(turn(s.spin, v), s.at); return cam.flat([x - y * long * Math.cos(s.side), 0, z - y * long * Math.sin(s.side)]); })), shade);
  for (const s of things) {
    const light = [-Math.cos(s.side) * .75, -.66, -Math.sin(s.side) * .75], [cx] = cam.flat(s.at), tint = l => hsl(s.hue, .5, l);
    if (s.box) for (const side of SIDES) { const out = turn(s.spin, side.out); if (side.out[1] > 0 || dot(out, cam.eye) <= 0) continue; const [b, tall] = s.box, m = [0, -tall / 2, 0], corner = FACE.map(([x, y]) => plus(turn(s.spin, plus(m, [side.out[0] * b + side.right[0] * x * b + side.down[0] * y * b, side.out[1] * tall / 2 + side.down[1] * y * tall / 2, side.out[2] * b + side.right[2] * x * b + side.down[2] * y * b])), s.at)); p.polygon(corner.map(cam.flat), tint(.38 + .32 * Math.max(0, dot(out, light)))); }
    else { for (const part of s.parts) p.polygon(hull(part.map(v => cam.flat(plus(turn(s.spin, v), s.at)))), x => tint(.52 + .16 * light[0] * Math.max(-1, Math.min(1, (x - cx) / (s.r * UNIT))))); if (s.top) p.polygon(s.top.map(v => cam.flat(plus(v, s.at))), tint(.66)); }
  }
  return p;
}
const TILE = [104, 92], RAD = Math.PI / 180, wobble = rng => (rng.next() - .5) * 2;
/** A side that is wrong by at least `apart` degrees, mostly by little more: that is where a level is easy or hard. */
const astray = (rng, apart) => (rng.chance(.6) ? (rng.chance(.5) ? 1 : -1) * (apart + rng.next() * 10) : apart + rng.next() * (360 - 2 * apart));
const shared = { group: 'reason', mode: 'pick', skills: ['see', 'compare', 'reason'], senses: ['sight'], instead: 'hear-count', judge: judgePlaces, solve: truth => truth.chosen, guess: guessPlaces(.42) };
const tiles = assets => ({ tiles: range(6).map(i => ({ src: `scene${i}`, w: TILE[0], h: TILE[1] })), columns: 3, many: true, ...(assets.show ? { show: { src: 'show', w: 150, h: 104 } } : {}) });

export default [{
  /** Which scenes are lit from the same side as the first one? Solids and lengths differ, so that no picture can be laid on another. */
  ...shared, id: 'light-from', like: { 'Next-Gen CAPTCHAs': 'Shadow Direction' },
  // `apart` is the least difference in degrees between a right and a wrong side, `loose` how far a right one may be off.
  levels: [{ apart: 120, loose: 0, solids: 1 }, { apart: 90, loose: 3, solids: 2 }, { apart: 70, loose: 4, solids: 2 }, { apart: 50, loose: 5, solids: 3 }, { apart: 38, loose: 5, solids: 3 }],
  make({ rng, set, style }) {
    const side = rng.next() * 360, chosen = someOf(rng, 6, rng.int(2, 3)), all = n => Array(set.solids).fill(n * RAD), long = () => 1.35 + rng.next() * .5, assets = { show: scene(150, 104, rng, style, all(side), long()).png() };
    for (const i of range(6)) assets[`scene${i}`] = scene(...TILE, rng, style, all(chosen.includes(i) ? side + wobble(rng) * set.loose : side + astray(rng, set.apart)), long()).png();
    return { ask: { key: 'light-from' }, view: tiles(assets), assets, truth: { chosen } };
  },
}, {
  /** Which scenes can be true? One sun throws all shadows the same way; in the others one shadow falls elsewhere. */
  ...shared, id: 'light-true', like: { 'Next-Gen CAPTCHAs': 'Shadow Plausible' },
  levels: [{ apart: 140, solids: 2 }, { apart: 105, solids: 2 }, { apart: 80, solids: 3 }, { apart: 62, solids: 3 }, { apart: 48, solids: 3 }],
  make({ rng, set, style }) {
    const chosen = someOf(rng, 6, rng.int(2, 4)), assets = {};
    for (const i of range(6)) { const side = rng.next() * 360, sides = Array(set.solids).fill(side); if (!chosen.includes(i)) sides[rng.int(0, set.solids - 1)] += astray(rng, set.apart); assets[`scene${i}`] = scene(...TILE, rng, style, sides.map(s => s * RAD), 1.35 + rng.next() * .5).png(); }
    return { ask: { key: 'light-true' }, view: tiles(assets), assets, truth: { chosen } };
  },
}];
