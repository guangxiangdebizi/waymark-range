import { Picture, sheet } from '../src/paint.mjs';
import { places, plain, speck } from '../src/draw-c.mjs';

const W = 240, H = 150, TW = 128, TH = 80, STEP = 90, MOVING = 36, PAUSE = 4; // as many frames for every way: their number must not say how long it is
const smooth = way => { const at = i => way[Math.max(0, Math.min(way.length - 1, i))], out = []; for (let i = 0; i + 1 < way.length; i++) for (let k = 0; k < 12; k++) { const t = k / 12, [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)]; out.push([0, 1].map(j => .5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t * t + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t ** 3))); } out.push(way.at(-1)); return out; };
/** A dot runs once along a way it does not show; which of the drawn lines did it take? */
export default {
  id: 'watch-path', group: 'motion', mode: 'pick', skills: ['follow in time', 'remember', 'compare'], senses: ['sight'], instead: 'hear-odd', atLeast: 900,
  like: { 'Next-Gen CAPTCHAs': 'Trajectory Recovery' },
  // changed: points in which a wrong line differs, 0 for a line of its own; others: crosses that wander about and are not meant.
  levels: [{ points: 3, lines: 4, changed: 0, others: 0 }, { points: 4, lines: 4, changed: 0, others: 0 }, { points: 5, lines: 4, changed: 2, others: 0 }, { points: 6, lines: 6, changed: 2, others: 1 }, { points: 7, lines: 6, changed: 1, others: 2 }],
  make({ rng, set, style }) {
    const look = plain(style), columns = 5, rows = 3, place = ([c, r]) => [28 + c * (W - 56) / (columns - 1), 25 + r * (H - 50) / (rows - 1)], away = (a, b) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]) * 1.01), spot = () => [rng.int(0, columns - 1), rng.int(0, rows - 1)];
    // No turning back along nearly the same line and no point on another part of the way: a drawn way must be one that an eye can follow.
    const beside = (p, a, b) => { const [dx, dy] = [b[0] - a[0], b[1] - a[1]], t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy))); return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy); };
    const fine = way => way.every((p, i) => way.every((q, k) => !k || k === i || k === i + 1 || beside(place(p), place(way[k - 1]), place(q)) > 14)) && way.every((p, i) => { if (!i) return true; const q = way[i - 1]; if (away(p, q) < 1.5) return false; if (i < 2) return true; const [a, b, c] = [way[i - 2], q, p].map(place), u = [a[0] - b[0], a[1] - b[1]], v = [c[0] - b[0], c[1] - b[1]]; return (u[0] * v[0] + u[1] * v[1]) / Math.hypot(...u) / Math.hypot(...v) < .9; });
    // Points lie on a rough grid: where a wrong line is wrong it is wrong by a third of the picture at least.
    const line = () => { for (;;) { const out = rng.shuffle([...Array(columns * rows).keys()]).slice(0, set.points).map(i => [i % columns, Math.floor(i / columns)]); if (fine(out)) return out; } };
    const far = (a, b) => a.filter((p, i) => away(p, b[i]) > 1.5).length, other = way => { if (!set.changed) return line(); const out = [...way]; for (const i of rng.shuffle([...way.keys()]).slice(0, set.changed)) out[i] = spot(); return out; };
    // Not every way has enough wrong ones close to it; then another way is drawn.
    let way, ways = []; while (ways.length < set.lines) { way = line(); ways = [way]; for (let k = 0; k < 600 && ways.length < set.lines; k++) { const next = other(way); if (fine(next) && far(way, next) >= (set.changed || Math.ceil(set.points / 2)) && ways.every(w => far(w, next))) ways.push(next); } }
    const order = rng.shuffle([...ways.keys()]), assets = {}, run = smooth(way.map(place)), long = run.slice(1).reduce((n, p, i) => n + Math.hypot(p[0] - run[i][0], p[1] - run[i][1]), 0);
    const along = (points, part) => { let left = part * long; for (let i = 1; i < points.length; i++) { const d = Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]); if (left <= d) return points[i - 1].map((v, j) => v + (points[i][j] - v) * (d ? left / d : 0)); left -= d; } return points.at(-1); };
    const wander = Array.from({ length: set.others }, () => { const [x, y] = place(spot()), a = rng.next() * 6, k = 1 + rng.next(); return n => [x + 26 * Math.sin(a + n * .21 * k), y + 20 * Math.cos(a * 2 + n * .27 * k)]; });
    const frames = Array.from({ length: MOVING + PAUSE }, (_, n) => { const p = new Picture(W, H, look.ground); for (const w of wander) { const [x, y] = w(n); p.line([[x - 5, y - 5], [x + 5, y + 5]], 3, look.ink); p.line([[x + 5, y - 5], [x - 5, y + 5]], 3, look.ink); } if (n < MOVING) speck(p, ...along(run, n / (MOVING - 1)), 7, look.main); return p; });
    order.forEach((w, i) => { const p = new Picture(TW, TH, look.ground), scaled = smooth(ways[w].map(place)).map(([x, y]) => [x * TW / W, y * TH / H]); p.line(scaled, 3, look.ink); speck(p, ...scaled[0], 6, look.ink); speck(p, ...scaled[0], 3.2, look.ground); assets[`line${i}`] = p.png(); });
    assets.film = sheet(frames).png();
    return { ask: { key: set.others ? 'watch-path-others' : 'watch-path' }, view: { show: { src: 'film', w: W, h: H, frames: frames.length, step: STEP }, tiles: order.map((_, i) => ({ src: `line${i}`, w: TW, h: TH })), columns: 2 }, assets, truth: { chosen: [order.indexOf(0)], way: way.map(place) } };
  },
  judge: (answer, truth) => places(answer, truth.chosen),
  solve: truth => truth.chosen,
  guess: (view, rng) => [rng.int(0, view.tiles.length - 1)],
};
