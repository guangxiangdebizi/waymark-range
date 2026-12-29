import { Picture, hsl, moved, ring } from '../src/paint.mjs';
import { camera, cube, dot, ground, minus, onFace, plus, range, SIDES, tones } from '../src/draw-b.mjs';

const W = 316, STEPS = [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1]], UP = [0, -1, 0];
const PIPS = { 1: [[0, 0]], 2: [[-.5, -.5], [.5, .5]], 3: [[-.5, -.5], [0, 0], [.5, .5]], 4: [[-.5, -.5], [.5, -.5], [-.5, .5], [.5, .5]], 5: [[-.5, -.5], [.5, -.5], [0, 0], [-.5, .5], [.5, .5]], 6: [[-.5, -.55], [.5, -.55], [-.5, 0], [.5, 0], [-.5, .55], [.5, .55]] };
/** Rolled over one edge: what was on top now looks the way the die went, and what looked that way lies below. */
const roll = (die, step) => new Map([...die].map(([out, n]) => { const o = out.split(',').map(Number), to = dot(o, UP) === 1 ? step : dot(o, step) === 1 ? minus(UP) : dot(o, UP) === -1 ? minus(step) : dot(o, step) === -1 ? UP : o; return [to.map(v => v + 0).join(), n]; }));

/** A die stands on a board and rolls along a way, over one edge at a time. Three sides are to be seen, the others follow from them; the number on top at the end is asked for. */
export default {
  id: 'roll-die', group: 'reason', mode: 'type', skills: ['turn in mind', 'remember', 'reason'], senses: ['sight'], instead: 'hear-count',
  like: { 'Next-Gen CAPTCHAs': 'Dice Roll Path' },
  levels: [{ steps: 1, board: 3, bends: 0 }, { steps: 2, board: 3, bends: 1 }, { steps: 3, board: 4, bends: 1 }, { steps: 5, board: 4, bends: 2 }, { steps: 8, board: 5, bends: 4 }],
  make({ rng, set, style }) {
    const t = tones(style), n = set.board, unit = Math.min(56, (W - 20) / (n * Math.SQRT2)), pitch = .82, H = Math.round(n * Math.SQRT2 * unit * Math.sin(pitch) + unit * .95 + 14), cam = camera(Math.PI / 4, pitch, W / 2, H / 2 + unit * .36, unit), half = (n - 1) / 2, on = ([x, , z]) => [x - half, 0, z - half];
    // On the board, never over the same field twice, with at least so many bends, and not behind the die, where nobody could see it.
    let way;
    for (;;) { way = [[rng.int(0, n - 1), 0, rng.int(0, n - 1)]]; let bends = 0, last = null; while (way.length <= set.steps) { const free = STEPS.filter(s => { const q = plus(way.at(-1), s); return q[0] >= 0 && q[2] >= 0 && q[0] < n && q[2] < n && !way.some(w => w.join() === q.join()); }); if (!free.length) break; const s = rng.pick(free); if (last && last !== s) bends++; last = s; way.push(plus(way.at(-1), s)); } if (way.length > set.steps && bends >= set.bends && !way.slice(1).some(([x, , z]) => x - way[0][0] <= 0 && x - way[0][0] >= -1 && z - way[0][2] >= 0 && z - way[0][2] <= 1)) break; }
    const [a, b, c] = rng.shuffle([1, 2, 3]).map(v => (rng.chance(.5) ? v : 7 - v)), key = v => v.map(x => x + 0).join(), start = new Map([[UP, a], [minus(UP), 7 - a], [SIDES[0].out, b], [SIDES[3].out, 7 - b], [SIDES[1].out, c], [SIDES[4].out, 7 - c]].map(([o, v]) => [key(o), v]));
    const end = way.slice(1).reduce((die, q, i) => roll(die, plus(q, way[i], -1)), start), p = ground(new Picture(W, H, t.ground), rng, style, .5);
    for (const x of range(n)) for (const z of range(n)) { const m = on([x, 0, z]), o = [[-.5, -.5], [.5, -.5], [.5, .5], [-.5, .5]].map(([u, v]) => cam.flat(plus(m, [u, 0, v]))); p.polygon(o, hsl(style.hue, .22, (style.dark ? .27 : .86) + ((x + z) % 2 ? .04 : 0))).line([...o, o[0]], 1.2, t.soft); }
    const points = way.map(q => cam.flat(on(q))), [ex, ey] = points.at(-1), [fx, fy] = points.at(-2), d = Math.hypot(ex - fx, ey - fy), u = [(ex - fx) / d, (ey - fy) / d], turn = Math.atan2(u[1], u[0]);
    p.line([...points.slice(0, -1), [ex - u[0] * 9, ey - u[1] * 9]], 3.2, t.mark).polygon(moved([[-11, -8], [5, 0], [-11, 8]], ex, ey, { turn }), t.mark); for (const q of points.slice(1, -1)) p.circle(...q, 4.5, t.mark);
    const middle = plus(on(way[0]), UP, .5);
    cube(cam, middle, (o, side) => { p.polygon(o, hsl(style.second, .25, side.out[1] ? .97 : side.out[2] ? .88 : .78)).line([...o, o[0]], 1.6, [40, 40, 44]); const v = start.get(key(side.out)); for (const [x, y] of PIPS[v]) p.polygon(onFace(cam, middle, side, moved(ring(0, 0, 1, 16), x, y, { scale: .17 })), v === 1 ? [190, 40, 40] : [34, 34, 40]); });
    return { ask: { key: 'roll-die' }, view: { picture: { src: 'board', w: W, h: H }, kind: 'number' }, assets: { board: p.png() }, truth: { text: String(end.get(key(UP))) } };
  },
  judge(answer, truth) { if (typeof answer !== 'string') return { form: false }; return { right: answer.trim() === truth.text }; },
  solve: truth => truth.text,
  guess: (_view, rng) => String(rng.int(1, 6)),
};
