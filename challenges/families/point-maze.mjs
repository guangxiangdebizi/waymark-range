import { hsl } from '../src/paint.mjs';
import { ground, ink, range, speckle } from '../src/draw-a.mjs';
import { nearPoints } from '../src/judge-a.mjs';

const EDGE = 16;
/** A maze with several ways out, of which one can be reached from the dot. No line leads there: the way has to be searched, and the
 * other ways out are closed off somewhere inside. */
export default {
  id: 'point-maze', group: 'point', mode: 'point', skills: ['see', 'reason', 'steer'], senses: ['sight'], instead: 'hear-count',
  like: { 'Open CaptchaWorld': 'Path Finder' },
  // `least`: squares on the right way at least. `deep` 0..1: how far inside, from the way out, the wrong ones are closed off.
  levels: [{ columns: 6, rows: 4, out: 3, least: 4, deep: .2, noise: 0 }, { columns: 7, rows: 5, out: 4, least: 6, deep: .4, noise: 8 }, { columns: 9, rows: 6, out: 5, least: 9, deep: .7, noise: 12 }, { columns: 11, rows: 7, out: 6, least: 13, deep: 1, noise: 18 }, { columns: 12, rows: 8, out: 7, least: 17, deep: 1, noise: 26 }],
  make({ rng, set, style }) {
    const { columns: C, rows: R } = set, pitch = Math.floor((320 - 2 * EDGE) / C), W = C * pitch + 2 * EDGE, H = R * pitch + 2 * EDGE, cells = C * R, name = (a, b) => (a < b ? `${a}-${b}` : `${b}-${a}`), beside = i => [i % C ? i - 1 : -1, i % C < C - 1 ? i + 1 : -1, i - C, i + C < cells ? i + C : -1].filter(j => j >= 0);
    let open, gates, start, right;
    for (;;) {
      // Every square can be reached at first: a tree grown at random. Then each wrong way out is cut off where its way has left the right one.
      open = new Set(); const seen = new Set([rng.int(0, cells - 1)]), stack = [...seen]; while (stack.length) { const i = stack.at(-1), next = beside(i).filter(j => !seen.has(j)); if (!next.length) { stack.pop(); continue; } const j = rng.pick(next); seen.add(j); open.add(name(i, j)); stack.push(j); }
      const way = (from, to) => { const back = new Map([[from, null]]), todo = [from]; while (todo.length) { const i = todo.shift(); if (i === to) { const out = []; for (let k = to; k !== null; k = back.get(k)) out.push(k); return out.reverse(); } for (const j of beside(i)) if (!back.has(j) && open.has(name(i, j))) { back.set(j, i); todo.push(j); } } return null; };
      const rim = [...range(C).flatMap(c => [[c, 0, -1], [(R - 1) * C + c, 0, 1]]), ...range(R).flatMap(r => [[r * C, -1, 0], [r * C + C - 1, 1, 0]])]; gates = [];
      for (const [i, dx, dy] of rng.shuffle(rim)) { const x = EDGE + (i % C + .5 + dx / 2) * pitch, y = EDGE + (Math.floor(i / C) + .5 + dy / 2) * pitch; if (gates.length < set.out && gates.every(g => g.i !== i && Math.hypot(g.x - x, g.y - y) > 1.7 * pitch)) gates.push({ i, x, y, dx, dy }); }
      if (gates.length < set.out) continue;
      start = rng.int(0, cells - 1); right = gates[0]; const good = way(start, right.i); if (good.length < set.least || gates.some(g => Math.hypot(g.i % C - start % C, Math.floor(g.i / C) - Math.floor(start / C)) < 1.5)) continue;
      const held = new Set(good); let fine = true;
      for (const g of gates.slice(1)) { const bad = way(start, g.i); if (!bad) continue; const free = range(bad.length - 1).filter(k => !held.has(bad[k + 1])); if (!free.length) { fine = false; break; } const k = free[Math.max(0, free.length - 1 - Math.round(rng.next() * set.deep * (free.length - 1)))]; open.delete(name(bad[k], bad[k + 1])); }
      if (fine) break;
    }
    const p = ground(rng, style, W, H, .25), line = ink(style), at = i => [EDGE + (i % C + .5) * pitch, EDGE + (Math.floor(i / C) + .5) * pitch], thick = 2.6;
    for (const i of range(cells)) { const [x, y] = at(i), h = pitch / 2; if (i % C < C - 1 && !open.has(name(i, i + 1))) p.line([[x + h, y - h], [x + h, y + h]], thick, line); if (i + C < cells && !open.has(name(i, i + C))) p.line([[x - h, y + h], [x + h, y + h]], thick, line); }
    for (const [i, dx, dy] of range(cells).flatMap(i => [[i, 0, -1], [i, 0, 1], [i, -1, 0], [i, 1, 0]])) { const c = i % C + dx, r = Math.floor(i / C) + dy; if ((c >= 0 && c < C && r >= 0 && r < R) || gates.some(g => g.i === i && g.dx === dx && g.dy === dy)) continue; const [x, y] = at(i), h = pitch / 2; p.line([[x + dx * h - dy * h, y + dy * h - dx * h], [x + dx * h + dy * h, y + dy * h + dx * h]], thick, line); }
    // Every way out has the same mark; the dot stands where one begins.
    for (const g of gates) { const [x, y, s] = [g.x + g.dx * 5, g.y + g.dy * 5, 6], c = hsl(style.second, .7, style.dark ? .66 : .42); p.polygon([[x + g.dx * s, y + g.dy * s], [x - g.dx * s + g.dy * s, y - g.dy * s + g.dx * s], [x - g.dx * s - g.dy * s, y - g.dy * s - g.dx * s]], c); }
    p.circle(...at(start), pitch * .26, hsl(12, .85, .52));
    return { ask: { key: 'point-maze' }, view: { picture: { src: 'picture', w: W, h: H }, count: 1 }, assets: { picture: speckle(p, rng, set.noise).png() }, truth: { at: [[right.x, right.y]], within: Math.min(20, .8 * pitch) } };
  },
  judge: (answer, truth) => nearPoints(answer, truth.at, truth.within),
  solve: truth => truth.at,
  // Ways out lie on the rim.
  guess(view, rng) { const { w, h } = view.picture, t = rng.next() * 2 * (w + h - 4 * EDGE), a = w - 2 * EDGE, b = h - 2 * EDGE; return [t < a ? [EDGE + t, EDGE] : t < 2 * a ? [EDGE + t - a, h - EDGE] : t < 2 * a + b ? [EDGE, EDGE + t - 2 * a] : [w - EDGE, EDGE + t - 2 * a - b]]; },
};
