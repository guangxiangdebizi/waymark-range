import { Picture, hsl } from '../src/paint.mjs';
import { base, ink, range, speckle } from '../src/draw-a.mjs';
import { isPoints } from '../src/judge-a.mjs';

const GAP = 6, W = 318;
const PATTERNS = { striped: (x, y) => (x + y) % 9 < 4.5, dotted: (x, y) => Math.hypot(x % 9 - 4.5, y % 9 - 4.5) < 2.6, checked: (x, y) => (x % 10 < 5) !== (y % 10 < 5) };
/** How deep a point of a field lies in a patch: below 0 inside, above 0 outside. A patch is made of circles that go out on one side and
 * come in on the other, so that no part of a field, and no corner, is safer than the rest for somebody who does not look. */
function depth(circles, f, x, y) { let least = Infinity; for (const [cx, cy, r] of circles) { const dx = Math.abs(x - cx), dy = Math.abs(y - cy), a = Math.min(dx, f.w - dx), b = Math.min(dy, f.h - dy); least = Math.min(least, Math.sqrt(a * a + b * b) - r); } return least; }
/** Click anywhere, only not there: one click in every field, off the patches with the named pattern. Several fields, or chance would do. */
export default {
  id: 'point-avoid', group: 'point', mode: 'point', skills: ['see', 'tell apart'], senses: ['sight'], instead: 'hear-count',
  like: { 'Open CaptchaWorld': 'Misleading Click' },
  // `share` of a field that is closed; `room` px around the best point of it; `decoys`: patches with another pattern, which are open.
  levels: [{ fields: 4, columns: 2, share: .45, room: 20, decoys: 0, noise: 0 }, { fields: 4, columns: 2, share: .55, room: 17, decoys: 1, noise: 8 }, { fields: 6, columns: 3, share: .55, room: 14, decoys: 1, noise: 14 }, { fields: 6, columns: 3, share: .6, room: 13, decoys: 2, noise: 20 }, { fields: 6, columns: 3, share: .66, room: 12, decoys: 3, noise: 28 }],
  make({ rng, set, style }) {
    const names = rng.shuffle(Object.keys(PATTERNS)), avoid = names[0], w = Math.floor((W - GAP * (set.columns - 1)) / set.columns), h = 100, rows = set.fields / set.columns, H = rows * h + (rows - 1) * GAP, p = new Picture(W, H, ink(style, .25)), fields = [], at = [];
    const circle = (low, high) => [rng.int(0, w), rng.int(0, h), rng.int(low, high)];
    for (const i of range(set.fields)) {
      const f = { x: (i % set.columns) * (w + GAP), y: Math.floor(i / set.columns) * (h + GAP), w, h }; let closed, best;
      do {
        closed = []; best = [0, 0, -1]; let share = 0;
        while (share < set.share) { closed.push(circle(16, 32)); let n = 0, all = 0; best = [0, 0, -1]; for (let y = 2; y < h; y += 4) for (let x = 2; x < w; x += 4) { all++; const d = Math.min(depth(closed, f, x, y), x, y, w - x, h - y); if (d < 0) n++; if (d > best[2]) best = [x, y, d]; } share = n / all; }
      } while (best[2] < set.room);
      fields.push({ ...f, closed }); at.push([f.x + best[0], f.y + best[1]]);
      const patches = [...range(set.decoys).map(k => [names[1 + k % 2], [circle(18, 30)]]), [avoid, closed]].map(([name, circles]) => { const hue = rng.int(0, 359); return { name, circles, one: hsl(hue, .5, style.dark ? .36 : .56), two: hsl(hue, .5, style.dark ? .6 : .86) }; }), plain = base(style), line = ink(style);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let c = plain; for (const q of patches) { const d = depth(q.circles, f, x + .5, y + .5); if (d < 0) c = d > -1.4 ? line : PATTERNS[q.name](x, y) ? q.one : q.two; } p.dot(f.x + x, f.y + y, [c[0], c[1], c[2], 1]); }
    }
    return { ask: { key: 'point-avoid', values: { pattern: `pattern.${avoid}` } }, view: { picture: { src: 'picture', w: W, h: H }, count: set.fields }, assets: { picture: speckle(p, rng, set.noise).png() }, truth: { fields, at } };
  },
  judge(answer, truth) {
    if (!isPoints(answer)) return { form: false };
    // Once in every field, in any order, and not deeper in a closed patch than its outline is thick.
    const good = truth.fields.filter(f => { const mine = answer.map(([x, y]) => [x - f.x, y - f.y]).filter(([x, y]) => x >= 0 && y >= 0 && x <= f.w && y <= f.h); return mine.length === 1 && depth(f.closed, f, ...mine[0]) > -2; }).length;
    return { right: good === truth.fields.length && answer.length === good, off: truth.fields.length - good };
  },
  solve: truth => truth.at,
  // The fields themselves are plain to see: one click somewhere in each.
  guess(view, rng) { const columns = view.count === 4 ? 2 : 3, w = view.picture.w / columns, h = view.picture.h / (view.count / columns); return range(view.count).map(i => [(i % columns + .15 + .7 * rng.next()) * w, (Math.floor(i / columns) + .15 + .7 * rng.next()) * h]); },
};
