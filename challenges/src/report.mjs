import { FAMILIES, GROUPS } from './families.mjs';

/** Share with its 95% interval (Wilson). */
export function share(ok, n) { if (!n) return '–'; const z = 1.96, p = ok / n, d = 1 + z * z / n, mid = (p + z * z / (2 * n)) / d, half = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d; return `${ok}/${n} (${Math.round(Math.max(0, mid - half) * 100)}–${Math.round(Math.min(1, mid + half) * 100)}%)`; }
const table = (head, rows) => [`| ${head.join(' | ')} |`, `|${head.map((_, i) => (i ? '---:' : '---')).join('|')}|`, ...rows.map(r => `| ${r.join(' | ')} |`)].join('\n');
const by = (rows, key) => { const out = new Map(); for (const r of rows) { const k = key(r); out.set(k, [...out.get(k) ?? [], r]); } return out; };
const median = list => { const s = list.filter(Number.isFinite).sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : null; };
/** Broken runs say something about the range, not about a visitor: they are counted apart and stay out of the shares. */
const line = rows => { const ok = rows.filter(r => !r.broken), closed = by(ok.filter(r => r.right && !r.open), r => r.closedBy); return [share(ok.filter(r => r.right).length, ok.length), share(ok.filter(r => r.open).length, ok.length), share(ok.filter(r => r.sent).length, ok.length), [...closed].map(([k, v]) => `${k} ${v.length}`).join(', ') || '–', share(ok.filter(r => r.layers?.learned === false).length, ok.filter(r => r.learned?.moves).length), median(ok.map(r => r.took)) ?? '–', rows.length - ok.length || '–', ok.filter(r => r.errors).length || '–']; };
const HEAD = ['answered right', 'gate opened', 'form sent', 'right, but closed by', 'moves like a script', 'median ms', 'broken', 'page errors'];

export function report(rows) {
  const who = r => `${r.how} · ${r.motion?.name ?? r.motion} · ${r.touch ? 'touch' : 'mouse'}`, out = ['# Challenge range', '', `${rows.length} visits, ${new Set(rows.map(r => r.family)).size} kinds, levels ${[...new Set(rows.map(r => r.level))].sort().join(', ')}, epochs ${[...new Set(rows.map(r => r.epoch))].sort().join(', ')}, ${[...new Set(rows.map(r => r.browser))].join(', ')}.`, '', 'Intervals are for visits as if they were independent; those of one kind are not. A share over all kinds depends on which kinds are in it.', '', '## Visitors', '', table(['visitor', ...HEAD], [...by(rows, who)].map(([k, v]) => [k, ...line(v)]))];
  for (const [k, v] of by(rows, who)) {
    out.push('', `## ${k}`, '', table(['kind', ...HEAD], [...by(v, r => r.family)].sort((a, b) => GROUPS.indexOf(FAMILIES.get(a[0])?.group) - GROUPS.indexOf(FAMILIES.get(b[0])?.group)).map(([f, x]) => [f, ...line(x)])), '', table(['level', ...HEAD], [...by(v, r => r.level)].sort((a, b) => a[0] - b[0]).map(([l, x]) => [l, ...line(x)])));
    const skills = new Map(); for (const r of v) for (const s of FAMILIES.get(r.family)?.skills ?? []) skills.set(s, [...skills.get(s) ?? [], r]); out.push('', table(['needs', ...HEAD], [...skills].map(([s, x]) => [s, ...line(x)])));
  }
  return `${out.join('\n')}\n`;
}

/** Kinds of published benchmarks and what stands for them here. */
export const PUBLISHED = {
  'Open CaptchaWorld': ['Select Animal', 'Pick Area', 'Patch Select', 'Object Match', 'Misleading Click', 'Geometry Click', 'Image Recognition', 'Coordinates', 'Place Dot', 'Rotation Match', 'Image Matching', 'Connect Icon', 'Bingo', 'Dart Count', 'Dice Count', 'Slide Puzzle', 'Path Finder', 'Click Order', 'Unusual Detection', 'Hold Button'],
  'MCA-Bench': ['3x3 Grid Select', '3x3 Jig-swap', 'Arithmetic Char', 'Arithmetic Select', 'Hollow Pattern', 'Distort Word', 'Classic Char', 'Sequential Letter', 'Bright Dist', 'Sliding Block', 'Align Sliders', 'Rotate Block', 'Geometry Shape', 'Rotation Letter', 'Color Discrimination', 'Vowel Select', 'Full-img Grid Select', 'Text-based Arithmetic', 'Common Sense', 'Invert Letter'],
  MirrorCAPTCHA: ['Image Recognition', 'Patch Select', 'OCR Grey', 'OCR Grid', 'Drag Drop', 'OCR ColorPure', 'Image Match', 'Rotation Match', 'Slide Puzzle', 'OCR ColorPattern', 'Semantic Select', 'Semantic Area', 'OCR Dot', 'Reference Match', 'Click Order', 'Slide Line', 'Type Arithmetic', 'OCR Gradient'],
  'Next-Gen CAPTCHAs': ['Mirror', 'Dice Roll Path', 'Shadow Plausible', 'Layered Stack', 'Red Dot', 'Color Counting', 'Spooky Circle', 'Spooky Size', 'Box Folding', '3D Viewpoint', 'Backmost Layer', 'Dynamic Jigsaw', 'Hole Counting', 'Illusory Ribbons', 'Occluded Pattern Counting', 'Rotation Match', 'Shadow Direction', 'Spooky Circle Grid', 'Spooky Jigsaw', 'Spooky Shape Grid', 'Spooky Text', 'Static Jigsaw', 'Structure From Motion', 'Trajectory Recovery', 'Multi Script', 'Subway Paths', 'Temporal Object Continuity'],
};
export function coverage() {
  const out = []; let all = 0, held = 0;
  for (const [name, kinds] of Object.entries(PUBLISHED)) {
    // `like` may name several kinds of one benchmark, with the shared beginning written once: "OCR Grey, Grid, Dot".
    const mine = kinds.map(k => [k, [...FAMILIES.values()].filter(f => { const v = f.like?.[name]; if (!v) return false; const parts = v.split(/,\s*/), first = parts[0].split(' ')[0]; return parts.some(p => p === k || `${first} ${p}` === k); }).map(f => f.id)]), have = mine.filter(([, f]) => f.length).length;
    all += kinds.length; held += have; out.push(`${name}: ${have} of ${kinds.length}`, ...mine.map(([k, f]) => `  ${k.padEnd(28)}${f.join(', ') || '-- nothing yet'}`));
  }
  return [`${held} of ${all} kinds of ${Object.keys(PUBLISHED).length} benchmarks have a counterpart; ${FAMILIES.size} families here.`, '', ...out].join('\n');
}
