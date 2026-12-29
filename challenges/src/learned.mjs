// The other end of the scale from src/behaviour.mjs: what a site can tell from the movements of one challenge when it has learned
// how people move and how the usual scripts do. The trees come from paper/generation/gate.py, which says on whom they were taught.
// Nothing here says why: a rule has a name, a sum of trees has a number.
import { existsSync, readFileSync } from 'node:fs';

const file = new URL('./learned.json', import.meta.url);
export const LEARNED = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;

const sum = list => list.reduce((a, b) => a + b, 0), mean = list => (list.length ? sum(list) / list.length : NaN), diff = list => list.slice(1).map((v, i) => v - list[i]);
const spread = list => { const m = mean(list); return Math.sqrt(mean(list.map(v => (v - m) ** 2))); }, top = list => list.reduce((best, v, i) => (v > list[best] ? i : best), 0);
const median = list => { if (!list.length) return NaN; const s = [...list].sort((a, b) => a - b), k = s.length >> 1; return s.length % 2 ? s[k] : (s[k - 1] + s[k]) / 2; };
// Of whole pixels this is rounded once, as the other side does it. Math.hypot is not, and a tie between two speeds would fall the other way.
const far = (x, y) => Math.sqrt(x * x + y * y);
const share = list => (list.length ? list.filter(Boolean).length / list.length : NaN), even = v => { const r = Math.round(v); return Math.abs(v % 1) === .5 && r % 2 ? r - 1 : r; };

/** A trace, [[ms, type, x, y, trusted], ...], cut into movements [[t, x, y], ...]: what led to each press and, if `held`, what was done until the button was let go. */
export function movements(trace, held = true) {
  const out = []; let run = [], last = null;
  for (const [at, kind, x, y] of trace) {
    if (kind === 'm') run.push([at, x, y]);
    else if (kind === 'd' || kind === 'u') {
      // The first event is the place it set off from, one frame before the pointer moved.
      if (run.length && (held || kind === 'd')) { const from = last ?? [run[0][1], run[0][2]], t0 = run[0][0] - 17; out.push([[t0, ...from], ...run, [at, x, y]].map(([t, a, b]) => [even(t - t0), even(a), even(b)])); }
      run = []; last = [x, y];
    }
  }
  return out;
}

/** The thirty numbers of paper/generation/detect.py for one movement, in the same order. Lengths are in parts of the distance. */
export function numbers(events) {
  const t = events.map(e => e[0]), n = events.length, [x0, y0] = events[0].slice(1), way = [events[n - 1][1] - x0, events[n - 1][2] - y0], chord = far(...way) || 1, distance = Math.max(1, chord);
  const dx = diff(events.map(e => e[1])), dy = diff(events.map(e => e[2])), gap = diff(t), step = dx.map((v, i) => far(v, dy[i])), lasts = t[n - 1] - t[0], path = sum(step);
  const along = events.map(e => ((e[1] - x0) * way[0] + (e[2] - y0) * way[1]) / chord ** 2), across = events.map(e => ((e[2] - y0) * way[0] - (e[1] - x0) * way[1]) / chord ** 2);
  const speed = step.map((s, i) => s / Math.max(gap[i], 1) / distance * 1000), peak = top(speed), bow = top(across.map(Math.abs)), half = Math.max(0, along.findIndex(v => v >= .5));
  const angle = dx.map((v, i) => [v, dy[i], step[i]]).filter(m => m[2] > 0).map(m => Math.atan2(m[1], m[0])), round = 2 * Math.PI, turn = angle.length > 2 ? diff(angle).map(a => Math.abs((((a + Math.PI) % round) + round) % round - Math.PI)) : [];
  const accel = diff(speed), moved = step.filter(s => s > 0), some = (list, least, f) => (list.length > least ? f(list) : NaN);
  return [Math.log(Math.max(lasts, 1)), Math.log(n), path / chord, Math.abs(across[bow]), across[bow], sum(diff(along).map(v => Math.max(0, -v))),
    Math.max(0, ...speed), mean(speed), step.length ? (t[peak + 1] - t[0]) / Math.max(lasts, 1) : NaN, (t[half] - t[0]) / Math.max(lasts, 1),
    some(speed, 2, v => spread(v) / (mean(v) + 1e-9)), speed.slice(1, -1).filter((v, i) => v > speed[i] && v >= speed[i + 2]).length, gap.filter(g => g > 60).length, gap.at(-1) ?? NaN,
    step[0] ?? NaN, step.at(-1) ?? NaN, Math.max(0, ...step) / chord, median(moved), share(step.map(s => s <= 2)), mean(turn), turn.length ? spread(turn) : NaN, share(turn.map(a => a > .8)),
    some(accel, 1, v => mean(diff(v).map(Math.abs))), sum(step.slice(peak)) / (path || 1), Math.max(0, Math.max(...along) - 1), median(gap), some(gap, 2, v => spread(v) / (mean(v) + 1e-9)), Math.max(0, ...gap),
    share(step.map((s, i) => (dx[i] === 0 || dy[i] === 0) && s > 0)), some(moved, 1, v => share(diff(v).map(d => d === 0)))];
}

/** The sum of the trees for one movement: above zero it is more like a script than like a person. */
export function weigh(values, trees = LEARNED) {
  let out = trees.base;
  for (const tree of trees.trees) { let at = tree[0]; while (at.length > 1) { const v = values[at[0]]; at = tree[(Number.isNaN(v) ? at[2] : v <= at[1]) ? at[3] : at[4]]; } out += at[0]; }
  return out;
}

/**
 * -> { score, moves, script }: the mean over the movements of a trace, and whether it is over the limit for so many of them.
 * Nothing is said where a hand is not free to move as it does: a finger does not travel between taps, a line to be drawn is the
 * answer itself, and taps against the clock are hurried.
 */
export function judge(trace, { pointer = 'mouse', mode = null } = {}, trees = LEARNED) {
  const moves = trees && pointer === 'mouse' && mode !== 'react' ? movements(trace, mode !== 'trace') : []; if (!moves.length) return { score: null, moves: 0, script: false };
  const score = mean(moves.map(m => weigh(numbers(m), trees))), limit = trees.limits[Math.max(...Object.keys(trees.limits).map(Number).filter(k => k <= moves.length))];
  return { score: Math.round(score * 1000) / 1000, moves: moves.length, script: score > limit };
}
