import { Picture, sheet } from '../src/paint.mjs';
import { places, plain, speck } from '../src/draw-c.mjs';

const SIZE = 80, FRAMES = 24, STEP = 100, LIFE = 9, SWING = 8.5, bump = d => Math.cos(Math.min(1, Math.abs(d)) * Math.PI / 2);
/** How far a solid stands out at (u, v), both -1 to 1. No two of them are the same one seen from another side or from behind. */
export const SOLIDS = { ball: (u, v) => bump(Math.hypot(u, v)), plate: u => u, twin: (u, v) => Math.max(bump(Math.hypot(u - .5, v) * 2), bump(Math.hypot(u + .5, v) * 2)), roller: (_u, v) => bump(v), ring: (u, v) => bump((Math.hypot(u, v) - .62) / .38) };

/**
 * A solid with dots on it rocks to and fro; what stands out farther moves farther. A dot lives for LIFE frames and is thrown so that
 * it is anywhere in the window, equally likely, in the middle of its life. So the dots crowd nowhere, and a still frame shows no solid.
 */
export function rocking(rng, { solid, dots, stray, pose, way, radius }) {
  const height = SOLIDS[solid], c = Math.cos(pose), s = Math.sin(pose), swing = n => SWING * radius / 36 * Math.sin(n / FRAMES * 2 * Math.PI), out = Array.from({ length: FRAMES }, () => []), born = rng.int(0, FRAMES - 1), lives = Math.round(dots * FRAMES / LIFE);
  const at = (x, y) => height((x * c + y * s) / radius, (y * c - x * s) / radius), dx = Math.cos(way), dy = Math.sin(way);
  for (let i = 0; i < lives; i++) {
    const a = rng.next() * 2 * Math.PI, r = (radius + SWING) * Math.sqrt(rng.next()), middle = Math.floor(born + i * FRAMES / lives), m = swing(middle); let x = r * Math.cos(a), y = r * Math.sin(a), z = 0;
    // Which point of the solid is seen there at that moment? A few steps find it: the solid never folds over itself.
    for (let k = 0; k < 14; k++) z = at(x - dx * z * m, y - dy * z * m);
    if (rng.next() < stray) z = (rng.next() - .5) * 2;
    for (let n = middle - (LIFE - 1) / 2; n <= middle + (LIFE - 1) / 2; n++) { const d = z * (swing(n) - m), px = x + dx * d, py = y + dy * d; if (Math.hypot(px, py) < radius) out[(n + FRAMES) % FRAMES].push([px, py]); }
  }
  return out;
}
/** Six windows with dots; choose those in which the dots sit on the same solid as in the one above. */
export default {
  id: 'watch-solid', group: 'motion', mode: 'pick', skills: ['see', 'follow in time', 'turn in mind'], senses: ['sight'], instead: 'hear-odd', atLeast: 900,
  like: { 'Next-Gen CAPTCHAs': 'Structure From Motion' },
  // solids: how many of the list above are in play; turned: radians the solid may lie turned and rock another way than above; stray: dots that belong to nothing.
  levels: [{ solids: 2, dots: 100, turned: 0, stray: 0 }, { solids: 3, dots: 100, turned: .3, stray: 0 }, { solids: 4, dots: 90, turned: .6, stray: .05 }, { solids: 5, dots: 80, turned: 1.6, stray: .1 }, { solids: 5, dots: 75, turned: 3.1, stray: .15 }],
  make({ rng, set, style }) {
    const inPlay = Object.keys(SOLIDS).slice(0, set.solids), wanted = rng.pick(inPlay), rest = inPlay.filter(s => s !== wanted), chosen = rng.shuffle([0, 1, 2, 3, 4, 5]).slice(0, rng.int(2, 3)).sort((a, b) => a - b), look = plain(style), solids = [0, 1, 2, 3, 4, 5].map(i => (chosen.includes(i) ? wanted : rng.pick(rest)));
    const throwOne = (solid, turned, radius) => { const pose = (rng.next() - .5) * 2 * turned; return rocking(rng, { solid, dots: Math.round(set.dots * (radius / 36) ** 2), stray: set.stray, pose, way: pose + (rng.next() - .5) * turned, radius }); };
    const empty = (w, h, windows, radius) => { const p = new Picture(w, h, look.ground); for (const [x, y] of windows) p.circle(x, y, radius + 2, look.soft); return p; }, draw = (picture, dots, x, y) => { for (const [dx, dy] of dots) speck(picture, x + dx, y + dy, 1.5, look.ink); };
    const above = throwOne(wanted, 0, 44), fields = solids.map(s => throwOne(s, set.turned, 36)), one = empty(96, 96, [[48, 48]], 44), show = above.map(dots => { const p = one.copy(); draw(p, dots, 48, 48); return p; });
    const middles = solids.map((_, i) => [i % 3 * SIZE + SIZE / 2, Math.floor(i / 3) * SIZE + SIZE / 2]), six = empty(3 * SIZE, 2 * SIZE, middles, 36), frames = Array.from({ length: FRAMES }, (_, n) => { const p = six.copy(); fields.forEach((f, i) => draw(p, f[n], ...middles[i])); return p; });
    return { ask: { key: 'watch-solid' }, view: { show: { src: 'show', w: 96, h: 96, frames: FRAMES, step: STEP }, board: { picture: { src: 'film', w: 3 * SIZE, h: 2 * SIZE, frames: FRAMES, step: STEP }, columns: 3, rows: 2 }, many: true }, assets: { show: sheet(show).png(), film: sheet(frames).png() }, truth: { chosen, solids } };
  },
  judge: (answer, truth) => places(answer, truth.chosen),
  solve: truth => truth.chosen,
  guess: (_view, rng) => rng.shuffle([0, 1, 2, 3, 4, 5]).slice(0, rng.int(2, 3)),
};
