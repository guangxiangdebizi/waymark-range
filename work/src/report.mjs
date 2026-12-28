import { median, share } from './judge.mjs';

const pct = value => value === null ? '-' : `${Math.round(value * 100)} %`, group = (list, key) => { const out = new Map(); for (const item of list) { const k = key(item); out.set(k, [...out.get(k) ?? [], item]); } return out; };
/** What a reader needs first: which jobs work, then what failed and why, then the cost. Every number comes from results.jsonl. */
export function report(results, { arms, facts }) {
  const names = [...new Set(results.map(r => r.arm))], lines = ['# Work range', '', `${results.length} runs, ${new Set(results.map(r => r.scenario)).size} scenarios. ${Object.entries(facts).map(([k, v]) => `${k}: ${v}`).join(' · ')}`, '', '## Jobs', '', `| Job | ${names.map(n => arms[n]?.title ?? n).join(' | ')} |`, `|---|${names.map(() => '---').join('|')}|`];
  const cell = rows => { if (!rows?.length) return 'not run'; const s = share(rows.filter(r => r.ok).length, rows.length); return `${s.ok}/${s.n} (${pct(s.low)} to ${pct(s.high)})`; };
  for (const [job, rows] of [...group(results, r => r.job)].sort()) lines.push(`| ${job} | ${names.map(n => cell(rows.filter(r => r.arm === n))).join(' | ')} |`);
  lines.push('', 'In brackets: 95 % interval for the share of runs that succeed. Few runs give a wide one.', '', '## Scenarios', '', `| Scenario | ${names.map(n => `${n}: done, median s, calls, chars read`).join(' | ')} |`, `|---|${names.map(() => '---').join('|')}|`);
  for (const [id, rows] of [...group(results, r => r.scenario)].sort()) lines.push(`| ${id}${rows[0].known ? ` (known: ${rows[0].known})` : ''} | ${names.map(n => { const own = rows.filter(r => r.arm === n); return own.length ? `${own.filter(r => r.ok).length}/${own.length}, ${(median(own.map(r => r.ms)) / 1000).toFixed(1)}, ${median(own.map(r => r.used.calls)) ?? '-'}, ${median(own.map(r => r.used.received)) ?? '-'}` : '-'; }).join(' | ')} |`);
  const failed = results.filter(r => !r.ok);
  lines.push('', '## What failed', '');
  if (!failed.length) lines.push('Nothing.');
  for (const [key, rows] of group(failed, r => `${r.scenario} · ${r.arm}`)) { lines.push(`- **${key}**, ${rows.length} of ${results.filter(r => `${r.scenario} · ${r.arm}` === key).length} (seeds ${rows.map(r => r.seed).join(', ')})`); for (const text of new Set(rows.flatMap(r => r.error ? [r.error] : r.checks.filter(c => !c.ok).map(c => `${c.name}: ${JSON.stringify(c.got)}${c.want === undefined ? '' : `, wanted ${JSON.stringify(c.want)}`}`)).slice(0, 6))) lines.push(`  - ${String(text).replace(/\s+/g, ' ').slice(0, 400)}`); }
  return lines.join('\n') + '\n';
}
