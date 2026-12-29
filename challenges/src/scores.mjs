// What a frozen set says about those who answered it.
import { FAMILIES, GROUPS } from './families.mjs';
import { share } from './report.mjs';
import { overKinds } from './set.mjs';

const table = (head, rows) => [`| ${head.join(' | ')} |`, `|${head.map((_, i) => (i ? '---:' : '---')).join('|')}|`, ...rows.map(r => `| ${r.join(' | ')} |`)].join('\n');
const pct = v => `${(v * 100).toFixed(1)}%`, signed = v => `${v >= 0 ? '+' : ''}${(v * 100).toFixed(1)}`;
const count = rows => share(rows.filter(r => r.right).length, rows.length);

/** Visits to questions of the set, by those who acted on the page themselves -> { name: one row for each question }. A visit that broke is no answer. */
export function onThePage(items, key, rows) {
  const place = r => [r.family, r.level, r.seed, r.epoch].join('|'), who = {}, at = new Map(items.map((q, i) => [place({ ...q, seed: key.get(q.id).seed }), i])), hands = new Map();
  for (const r of rows) { const [kind, ...name] = r.how.split(':'); if (!['acts', 'own'].includes(kind)) continue; const motion = r.motion?.name ?? r.motion, as = `${name.join(':')} (on the page)`; hands.set(as, (hands.get(as) ?? new Set()).add(motion)); }
  for (const r of rows) {
    const [kind, ...name] = r.how.split(':'), i = at.get(place(r)); if (!['acts', 'own'].includes(kind) || i === undefined) continue;
    const as = `${name.join(':')} (on the page)`, full = hands.get(as).size > 1 ? `${as}, ${r.motion?.name ?? r.motion}` : as, blank = ({ id, family, level, epoch }) => ({ id, family, level, epoch, right: false, missing: true });
    who[full] ??= items.map(blank); if (!r.broken) who[full][i] = { ...blank(items[i]), missing: false, right: r.right === true, gaveUp: Boolean(r.gaveUp), form: r.layers?.form, off: r.off ?? null };
  }
  return who;
}

/** `who`: name -> one row for each question, in the same order. `people`: what people did with questions of the set, or null. */
export function scores(manifest, who, people = null) {
  const names = Object.keys(who), whole = names.filter(n => who[n].every(r => !r.missing)); if (people?.length) { who = { ...who, people }; names.push('people'); }
  const rows = Object.values(who).flat(), split = (title, keys, pick) => ['', `## By ${title}`, '', table([title, ...names], keys.map(k => [k, ...names.map(n => count(who[n].filter(r => pick(r, k))))]))];
  const out = [`# Frozen set "${manifest.name}"`, '', `${manifest.items} questions of ${manifest.families} kinds, levels ${manifest.levels.join(', ')}, epochs ${manifest.epochs.join(', ')}, frozen ${manifest.frozen.slice(0, 10)} from ${manifest.commit?.slice(0, 10) ?? 'no checkout'}${manifest.changed ? ' with changes that were not committed' : ''}. One first answer each. Only the answer counts here, not the hand.`, '',
    '## All kinds', '', 'The mean gives every kind the same weight, and its interval draws whole kinds: it says how the result could look with other kinds like these.', '',
    table(['who', 'right', 'mean over kinds', '95%', 'gave up', 'answer not usable', 'not answered'], names.map(n => { const all = overKinds(who[n]); return [n, count(who[n]), pct(all.mean), `${pct(all.low)} to ${pct(all.high)}`, who[n].filter(r => r.gaveUp).length, who[n].filter(r => r.form === false).length, who[n].filter(r => r.missing).length]; }))];
  if (names.length > whole.length) out.push('', `Not finished, so not compared below: ${names.filter(n => !whole.includes(n)).join(', ')}.`);
  if (whole.length > 1) { const pairs = []; for (const [i, a] of whole.entries()) for (const b of whole.slice(i + 1)) { const d = overKinds(who[a], who[b]); pairs.push([`${a} – ${b}`, signed(d.mean), `${signed(d.low)} to ${signed(d.high)}`]); } out.push('', '## Differences on the same questions', '', table(['pair', 'points', '95%'], pairs)); }
  if (people?.length) { const each = [...new Set(people.map(r => r.who))].map(p => people.filter(r => r.who === p)); out.push('', `People: ${each.length}, each on some of the questions, ${people.length} shown in all. Skipped (${people.filter(r => r.outcome === 'skipped').length}) and out of time (${people.filter(r => r.outcome === 'late').length}) count as not right. ${people.filter(r => !r.id).length ? '' : `${new Set(people.map(r => r.id)).size} of ${manifest.items} questions were shown to somebody.`} Answers of one person are not independent, and the intervals here do not know that.`); }
  const of = r => FAMILIES.get(r.family);
  out.push(...split('level', manifest.levels, (r, k) => r.level === k), ...split('epoch', manifest.epochs, (r, k) => r.epoch === k), ...split('group', GROUPS.filter(g => rows.some(r => of(r).group === g)), (r, k) => of(r).group === k), ...split('sense', ['sight', 'hearing', 'neither'].filter(s => rows.some(r => (of(r).senses[0] ?? 'neither') === s)), (r, k) => (of(r).senses[0] ?? 'neither') === k), ...split('what it takes', [...new Set(rows.flatMap(r => of(r).skills))], (r, k) => of(r).skills.includes(k)), ...split('kind', [...new Set(rows.map(r => r.family))].sort((a, b) => GROUPS.indexOf(FAMILIES.get(a).group) - GROUPS.indexOf(FAMILIES.get(b).group) || (a < b ? -1 : 1)), (r, k) => r.family === k));
  const csv = ['who,id,family,group,level,epoch,right,gave_up,usable,answered,off', ...names.flatMap(n => who[n].map(r => [n, r.id, r.family, of(r).group, r.level, r.epoch, Number(r.right), Number(Boolean(r.gaveUp)), Number(r.form !== false), Number(!r.missing), typeof r.off === 'number' ? r.off : ''].join(',')))].join('\n');
  return { text: `${out.join('\n')}\n`, csv: `${csv}\n` };
}
