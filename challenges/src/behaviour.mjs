// What a site can tell from how an answer was given, when it looks at nothing but the events of this one challenge.
// Rules with their numbers written down beforehand, each with a name, so that a closed gate says why. Learned detectors read the
// same traces from the log (paper/generation): these rules are the simple end of the scale, not the measure of it.

/** A trace is [[ms, type, x, y, trusted], ...]; type: m move, d down, u up, k key down, K key up, w wheel. */
const drags = trace => { const out = []; let open = null; for (const e of trace) { if (e[1] === 'd') open = [e]; else if (open && e[1] === 'm') open.push(e); else if (open && e[1] === 'u') { open.push(e); out.push(open); open = null; } } return out; };
const length = points => points.slice(1).reduce((n, p, i) => n + Math.hypot(p[2] - points[i][2], p[3] - points[i][3]), 0);
const spread = list => { const mean = list.reduce((a, b) => a + b, 0) / list.length; return mean ? Math.sqrt(list.reduce((a, b) => a + (b - mean) ** 2, 0) / list.length) / mean : 0; };

/** For every press of a mouse: how many moves led to it, and how far it was from where the pointer was before (null when nobody knows). */
const approaches = trace => { const out = []; let last = null, moves = 0, from = null; for (const e of trace) { if (e[1] === 'm') { if (!moves) from = last; moves++; } else if (e[1] === 'd') out.push({ moves, far: from ? Math.hypot(e[2] - from[2], e[3] - from[3]) : null }); if (e[1] === 'd' || e[1] === 'u') moves = 0; if ('mdu'.includes(e[1])) last = e; } return out; };

export const RULES = {
  made_by_script: { weight: 1, of: t => t.length > 0 && t.some(e => !e[4]) },
  nothing_happened: { weight: 1, of: (t, x) => x.asks !== 'nothing' && t.length === 0 },
  press_without_approach: { weight: .5, of: (t, x) => x.pointer === 'mouse' && t.some(e => e[1] === 'd') && !t.slice(0, t.findIndex(e => e[1] === 'd')).some(e => e[1] === 'm') },
  // Of 64,698 recorded movements to a click by 175 people (Zenodo 6559329), 127 had fewer than 4 events: 2 in 1,000. One leap may
  // happen to a person; half of all presses do not.
  leaps_to_the_target: { weight: .7, of: (t, x) => { const far = x.pointer === 'mouse' ? approaches(t).filter(a => a.far > 60) : []; return far.length > 0 && far.filter(a => a.moves <= 2).length >= far.length / 2; } },
  // The first press alone says less: the pointer may have rested there when the challenge came.
  there_from_the_start: { weight: .4, of: (t, x) => x.pointer === 'mouse' && t.some(e => e[1] === 'd') && [1, 2].includes(approaches(t)[0].moves) },
  drag_at_once: { weight: .7, of: t => drags(t).some(d => length(d) > 40 && d.at(-1)[0] - d[0][0] < 120) },
  drag_without_points: { weight: .5, of: t => drags(t).some(d => length(d) > 60 && d.length < 6) },
  drag_on_a_ruler: { weight: .4, of: t => drags(t).some(d => { const w = Math.hypot(d.at(-1)[2] - d[0][2], d.at(-1)[3] - d[0][3]); return w > 60 && d.length >= 6 && Math.max(...d.map(p => Math.abs((p[2] - d[0][2]) * (d.at(-1)[3] - d[0][3]) - (p[3] - d[0][3]) * (d.at(-1)[2] - d[0][2])) / w)) < .5; }) },
  drag_at_one_speed: { weight: .5, of: t => drags(t).some(d => { const v = d.slice(1).map((p, i) => Math.hypot(p[2] - d[i][2], p[3] - d[i][3]) / Math.max(1, p[0] - d[i][0])).filter(Boolean); return length(d) > 60 && v.length >= 6 && spread(v) < .12; }) },
  keys_by_the_clock: { weight: .5, of: t => { const k = t.filter(e => e[1] === 'k').map(e => e[0]), gaps = k.slice(1).map((b, i) => b - k[i]); return gaps.length >= 3 && spread(gaps) < .05; } },
  keys_not_held: { weight: .4, of: t => { const holds = t.flatMap((e, i) => { if (e[1] !== 'k') return []; const up = t.slice(i + 1).find(f => f[1] === 'K'); return up ? [up[0] - e[0]] : []; }); return holds.length >= 3 && Math.max(...holds) < 5; } },
};
/** -> { score 0..1, found: [names] }. The gate closes at `limit`; 1 says that one certain sign is enough. */
export function look(trace, about = {}) {
  const found = Object.keys(RULES).filter(name => RULES[name].of(trace, about));
  return { score: Math.min(1, Math.round(found.reduce((n, name) => n + RULES[name].weight, 0) * 100) / 100), found };
}
