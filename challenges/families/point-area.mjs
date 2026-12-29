import { Picture, hsl } from '../src/paint.mjs';
import { base, ink, range, scatter, speckle } from '../src/draw-a.mjs';
import { anywhere, isPoints } from '../src/judge-a.mjs';

const W = 312, H = 224, STEP = 4;
/** Whose ground is this? [region, next region, how far from the line between the two]. Regions belong to centres with weights, and a
 * soft bend of the plane makes their borders curves. The judge asks the same question as the painter. */
function owner({ centres, bend: [by, k, a, m, b] }, x, y) {
  const u = x + by * Math.sin(y / k + a), v = y + by * Math.sin(x / m + b); let first = -1, second = -1, d1 = Infinity, d2 = Infinity;
  for (let i = 0; i < centres.length; i++) { const [cx, cy, w] = centres[i], d = (u - cx) ** 2 + (v - cy) ** 2 - w; if (d < d1) { second = first; d2 = d1; first = i; d1 = d; } else if (d < d2) { second = i; d2 = d; } }
  return [first, second, (d2 - d1) / 2 / Math.hypot(centres[first][0] - centres[second][0], centres[first][1] - centres[second][1])];
}
/** Sizes of all regions, and for each its innermost point with the room around it. */
function survey(map, step = STEP) {
  const size = map.centres.map(() => 0), inner = map.centres.map(() => [0, 0, 0]);
  for (let y = step / 2; y < H; y += step) for (let x = step / 2; x < W; x += step) { const [i, , far] = owner(map, x, y), room = Math.min(far, x, y, W - x, H - y); size[i]++; if (room > inner[i][2]) inner[i] = [x, y, room]; }
  return { size, inner };
}
/** A plane cut into regions: click the largest, then the smallest. Two clicks, because the largest alone is hit by chance too often. */
export default {
  id: 'point-area', group: 'point', mode: 'point', skills: ['see', 'compare'], senses: ['sight'], instead: 'hear-count',
  like: { 'Open CaptchaWorld': 'Pick Area' },
  // `lead`: how many times larger the largest is than the next, and the smallest smaller. `tones`: colours beside the lines.
  levels: [{ regions: 4, lead: 1.9, tones: 4, bend: 6, noise: 0 }, { regions: 6, lead: 1.7, tones: 6, bend: 9, noise: 8 }, { regions: 8, lead: 1.55, tones: 4, bend: 12, noise: 12 }, { regions: 10, lead: 1.45, tones: 2, bend: 15, noise: 16 }, { regions: 12, lead: 1.35, tones: 1, bend: 18, noise: 22 }],
  make({ rng, set, style }) {
    let map, inner, big, small;
    for (;;) {
      map = { centres: scatter(rng, set.regions, W, H, 14, { gap: 12 }).map(([x, y]) => [x, y, 0]), bend: [set.bend, 34 + rng.next() * 16, rng.next() * 6, 34 + rng.next() * 16, rng.next() * 6] };
      // Weights are moved until every region has about the size it was given: one small, one large, the others between.
      const wanted = range(set.regions).map(i => (i === 0 ? 1 : i === 1 ? set.lead ** 2 * 1.5 : set.lead * (1.08 + rng.next() * .3))), sum = wanted.reduce((a, b) => a + b, 0) / (W * H);
      for (let t = 0; t < 24; t++) { const { size } = survey(map, 8); map.centres.forEach((c, i) => { c[2] += .45 * (wanted[i] / sum - 64 * size[i]); }); }
      const got = survey(map); const order = range(set.regions).sort((a, b) => got.size[b] - got.size[a]); inner = got.inner; [big, small] = [order[0], order.at(-1)];
      if (got.size[big] >= set.lead * got.size[order[1]] && got.size[order.at(-2)] >= set.lead * got.size[small] && inner[small][2] >= 12 && inner[big][2] >= 12) break;
    }
    const p = new Picture(W, H, base(style)), line = ink(style), hue = rng.int(0, 359), fills = range(set.tones).map(i => hsl(hue + i * 360 / set.tones, set.tones > 1 ? .42 : .1, style.dark ? .32 : .8)), tone = map.centres.map((_, i) => fills[i % set.tones]);
    p.each((_r, _g, _b, x, y) => { const [i, , far] = owner(map, x + .5, y + .5), k = Math.max(0, Math.min(1, 1.9 - far)), edge = Math.min(x, y, W - 1 - x, H - 1 - y) < 2 ? 1 : k; const t = tone[i], m = 1 - edge; return [t[0] * m + line[0] * edge, t[1] * m + line[1] * edge, t[2] * m + line[2] * edge]; });
    return { ask: { key: 'point-area' }, view: { picture: { src: 'picture', w: W, h: H }, count: 2 }, assets: { picture: speckle(p, rng, set.noise).png() }, truth: { map, wanted: [big, small], at: [inner[big].slice(0, 2), inner[small].slice(0, 2)] } };
  },
  judge(answer, truth) {
    if (!isPoints(answer)) return { form: false };
    // A finger on the line has hit the region it wanted.
    const hit = ([x, y], i) => { const [first, second, far] = owner(truth.map, x, y); return first === i || (second === i && far < 3); }, off = truth.wanted.filter((w, i) => !answer[i] || !hit(answer[i], w)).length;
    return { right: answer.length === 2 && off === 0, off };
  },
  solve: truth => truth.at,
  guess: (view, rng) => [anywhere(view.picture, rng), anywhere(view.picture, rng)],
};
