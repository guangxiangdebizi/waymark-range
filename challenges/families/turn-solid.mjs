import { Picture, hsl } from '../src/paint.mjs';
import { HUES, TURNS, camera, cube, ground, guessPlaces, hull, judgePlaces, plus, range, someOf, stacked, tones, turned } from '../src/draw-b.mjs';

const SIZE = 100, STEPS = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
const grow = (rng, n) => { const at = [[0, 0, 0]]; while (at.length < n) { const next = plus(rng.pick(at), rng.pick(STEPS)); if (!at.some(a => a.join() === next.join())) at.push(next); } return at; };
const joined = at => { const got = [at[0]], left = at.slice(1); for (let i = 0; i < got.length; i++) for (let k = left.length - 1; k >= 0; k--) if (Math.abs(got[i][0] - left[k][0]) + Math.abs(got[i][1] - left[k][1]) + Math.abs(got[i][2] - left[k][2]) === 1) got.push(...left.splice(k, 1)); return !left.length; };
/** The solid whatever way it lies, as text: two solids are the same when one can be turned into the other. A mirror image cannot. */
const name = (at, hues) => TURNS.map(m => { const p = at.map(a => turned(m, a)), low = range(3).map(i => Math.min(...p.map(a => a[i]))); return p.map((a, i) => `${a.map((v, j) => v - low[j])}:${hues[i]}`).sort().join('|'); }).sort()[0];
const centred = at => { const mid = range(3).map(i => (Math.min(...at.map(a => a[i])) + Math.max(...at.map(a => a[i]))) / 2); return at.map(a => plus(a, mid, -1)); };
/** Hindmost first, as [middle, colour]. Cubes of one size can be drawn in the order of how far away they are. */
const ordered = (at, hues, cam) => at.map((a, i) => [a, hues[i]]).sort((a, b) => cam.far(b[0]) - cam.far(a[0]));
/** The least part of a cube that is still to be seen: a view that hides one cannot be judged. */
const least = (at, cam) => Math.min(...stacked(SIZE, SIZE, ordered(at, at, cam).map(([a]) => { const all = []; cube(cam, a, o => all.push(...o)); return hull(all); })).seen);

/** One solid of coloured cubes, seen from elsewhere: which pictures show the same one? */
export default {
  id: 'turn-solid', group: 'reason', mode: 'pick', skills: ['turn in mind', 'compare'], senses: ['sight'], instead: 'hear-count',
  like: { 'Next-Gen CAPTCHAs': '3D Viewpoint' },
  // `free` lets the solid lie on any side; before that it only turns about its upright axis. `hues` is how many colours there are for the cubes. `wrong`: how the others differ.
  levels: [{ cubes: 4, hues: 5, free: false, wrong: ['swap', 'move'] }, { cubes: 5, hues: 5, free: false, wrong: ['swap', 'move'] }, { cubes: 5, hues: 4, free: false, wrong: ['swap', 'move', 'mirror'] }, { cubes: 5, hues: 3, free: true, wrong: ['move', 'mirror'] }, { cubes: 6, hues: 2, free: true, wrong: ['move', 'mirror'] }],
  make({ rng, set, style }) {
    const t = tones(style), choice = rng.shuffle(HUES), ways = TURNS.slice(0, set.free ? 24 : 4), scale = set.cubes > 5 ? 21 : 25, rim = scale * .8, look = (yaw, k = 1) => camera(yaw, .52, SIZE * k / 2, SIZE * k / 2, scale * k);
    const change = (at, hues) => {
      const kind = rng.pick(set.wrong); if (kind === 'mirror') return [at.map(([x, y, z]) => [-x, y, z]), hues];
      if (kind === 'swap') { const [a, b] = rng.shuffle(range(at.length)), h = [...hues]; [h[a], h[b]] = [h[b], h[a]]; return [at, h]; }
      const i = rng.int(0, at.length - 1), rest = at.filter((_, k) => k !== i), next = plus(rng.pick(rest), rng.pick(STEPS)), out = at.map((a, k) => (k === i ? next : a)); return rest.some(a => a.join() === next.join()) || !joined(out) ? [at, hues] : [out, hues];
    };
    // A view is taken only when every cube can be seen well, and never the same way twice.
    const views = (at, hues, taken) => { for (const m of rng.shuffle(ways)) for (let k = 0; k < 2; k++) { const yaw = .42 + rng.next() * .5, cam = look(yaw), p = centred(at.map(a => turned(m, a))); if (taken.has(m) || p.some(a => { const [x, y] = cam.flat(a); return x < rim || y < rim || x > SIZE - rim || y > SIZE - rim; }) || least(p, cam) < .2) continue; taken.add(m); return { at: p, hues, yaw }; } return null; };
    for (;;) {
      const at = grow(rng, set.cubes), hues = range(set.cubes).map(i => choice[i % set.hues]), self = name(at, hues), flat = range(3).some(i => new Set(at.map(a => a[i])).size === 1), taken = new Set(), chosen = someOf(rng, 6, rng.int(2, 3));
      if (flat || (set.wrong.includes('mirror') && name(at.map(([x, y, z]) => [-x, y, z]), hues) === self)) continue;
      const show = views(at, hues, taken); if (!show) continue;
      const tiles = [], used = new Set(); for (const i of range(6)) { let v = null; if (chosen.includes(i)) v = views(at, hues, taken); else for (let k = 0; k < 30 && !v; k++) { const [a, h] = change(at, hues), id = name(a, h); if (id === self || (used.has(id) && k < 20)) continue; v = views(a, h, new Set()); if (v) used.add(id); } if (!v) break; tiles.push(v); }
      if (tiles.length < 6) continue;
      const paint = ({ at: a, hues: h, yaw }, k) => { const p = ground(new Picture(SIZE * k, SIZE * k, t.ground), rng, style, .5), cam = look(yaw, k); for (const [m, hue] of ordered(a, h, cam)) cube(cam, m, (o, side) => p.polygon(o, hsl(hue, .6, side.out[1] ? .66 : Math.abs(side.out[2]) ? .53 : .4)).line([...o, o[0]], 1.2, hsl(hue, .5, .14))); return p.png(); };
      const assets = { show: paint(show, 1.3) }; tiles.forEach((v, i) => { assets[`view${i}`] = paint(v, 1); });
      return { ask: { key: 'turn-solid' }, view: { show: { src: 'show', w: SIZE * 1.3, h: SIZE * 1.3 }, tiles: range(6).map(i => ({ src: `view${i}`, w: SIZE, h: SIZE })), columns: 3, many: true }, assets, truth: { chosen } };
    }
  },
  judge: judgePlaces,
  solve: truth => truth.chosen,
  guess: guessPlaces(.42),
};
