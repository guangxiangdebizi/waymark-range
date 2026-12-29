import { Picture } from '../src/paint.mjs';
import { ground, nearest, range, smooth, tones } from '../src/draw-b.mjs';

const W = 316, H = 200, MOST = 6000;
const isLine = a => Array.isArray(a) && a.length > 1 && a.length <= MOST && a.every(p => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite));
/** A path to be drawn over from its ring to its square. The line may not leave it anywhere, and no part of it may be left out: both are looked at. */
export default {
  id: 'trace-line', group: 'move', mode: 'trace', skills: ['see', 'steer'], senses: ['sight'], instead: 'hear-count', atLeast: 700,
  like: { 'MotionCAPTCHA, 2011': 'drawing over a shape' },
  // `within` is how far the line may stray from the middle of the path; the path is drawn that wide. `loose` ends are paths that lead nowhere.
  levels: [{ turns: 2, swing: 34, within: 17, loose: 0 }, { turns: 3, swing: 44, within: 15, loose: 0 }, { turns: 4, swing: 54, within: 13, loose: 1 }, { turns: 5, swing: 62, within: 11, loose: 2 }, { turns: 6, swing: 68, within: 9, loose: 3 }],
  make({ rng, set, style }) {
    const t = tones(style), p = ground(new Picture(W, H, t.ground), rng, style, .5), up = rng.chance(.5) ? 1 : -1, back = rng.chance(.5), n = set.turns + 1;
    let knots = range(n + 1).map(i => [28 + (W - 56) * i / n, H / 2 + (i === 0 || i === n ? rng.int(-30, 30) : (i % 2 ? 1 : -1) * up * set.swing * (.65 + rng.next() * .35))]); if (back) knots = knots.reverse();
    const way = smooth(knots, 6), wide = 2 * set.within + 2;
    // A loose end leaves the path at a bend and stops at the rim; it has no square, so that nobody can take it for the way.
    for (const k of rng.shuffle(range(n - 1)).slice(0, set.loose)) { const [x, y] = knots[k + 1], out = Math.sign(y - H / 2); p.line(smooth([[x, y], [x + rng.int(-8, 8), y + out * 16], [x + rng.pick([-1, 1]) * rng.int(16, 24), H / 2 + out * (H / 2 - 3)]], 5), set.within * 1.3, t.panel); }
    p.line(way.filter((_, i) => i % 3 === 0 || i === way.length - 1), wide, t.panel); for (let i = 2; i < way.length - 2; i += 3) p.line([way[i], way[i + 1]], 1.6, t.soft);
    const [s, e] = [way[0], way.at(-1)]; p.circle(...s, 10, t.mark).circle(...s, 5.5, t.ground).rect(e[0] - 8, e[1] - 8, 16, 16, t.mark);
    return { ask: { key: 'trace-line' }, view: { picture: { src: 'way', w: W, h: H }, start: s.map(Math.round) }, assets: { way: p.png() }, truth: { way: way.map(q => q.map(v => Math.round(v * 10) / 10)), within: set.within } };
  },
  judge(answer, { way, within }) {
    if (!isLine(answer)) return { form: false };
    // Both ways: how far the drawn line strays from the path, and how far any part of the path is from the drawn line. Looked at between the points too, for a quick hand leaves few.
    const drawn = answer.slice(0, 1).concat(answer.slice(1).flatMap((b, i) => { const a = answer[i], n = Math.min(80, Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 6))); return range(n).map(k => [a[0] + (b[0] - a[0]) * (k + 1) / n, a[1] + (b[1] - a[1]) * (k + 1) / n]); })).slice(0, 3 * MOST);
    const stray = Math.max(...drawn.map(q => nearest(way, q).off)), missed = Math.max(...way.map(q => nearest(drawn, q).off)), begins = Math.hypot(drawn[0][0] - way[0][0], drawn[0][1] - way[0][1]), ends = Math.hypot(drawn.at(-1)[0] - way.at(-1)[0], drawn.at(-1)[1] - way.at(-1)[1]), off = Math.max(stray, missed);
    return { right: off <= within + 1 && begins <= within + 4 && ends <= within + 4, off: Math.round(off * 10) / 10 };
  },
  solve: truth => truth.way,
  guess: (view, rng) => [view.start, [W - view.start[0], rng.int(60, H - 60)]],
};
