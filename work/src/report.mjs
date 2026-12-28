import { lang, locale, T, t } from './i18n.mjs';
import { median, share } from './judge.mjs';

const percent = new Intl.NumberFormat(locale, { style: 'percent' });
const seconds = new Intl.NumberFormat(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const plural = (n, one, many) => n === 1 ? one : many;

function success(rows) {
  if (!rows.length) return T.noRun;
  const { ok, n, low, high } = share(rows.filter(r => r.ok).length, rows.length);
  return `${ok}/${n}` + t('interval', { low: percent.format(low), high: percent.format(high) });
}

function stats(rows) {
  if (!rows.length) return '-';
  return [
    `${rows.filter(r => r.ok).length}/${rows.length}`,
    seconds.format(median(rows.map(r => r.ms)) / 1000),
    median(rows.map(r => r.used?.calls)) ?? '-',
    median(rows.map(r => r.used?.received)) ?? '-',
  ].join(T.comma);
}

// Driver messages and foreign-language table samples are raw evidence in results.jsonl.
function failures(row) {
  if (!row.lang) return [T.legacy];
  if (row.error) return [T.errorDetail];
  return row.checks.filter(c => !c.ok).map(c => {
    // Keep potentially multilingual driver diagnostics in the raw record only.
    if (row.scenario.startsWith('metadata/table-') || row.job === 'cron' || c.name === T.siteOK || c.name === T.judgeOK) return c.name;
    const got = c.got === undefined ? '-' : JSON.stringify(c.got);
    return c.name + T.colon + got + (c.want === undefined ? '' : T.wanted + JSON.stringify(c.want));
  });
}

export function report(results, { arms, facts }) {
  if (results.some(r => r.lang && r.lang !== lang)) throw new Error(T.wrongLanguage);
  const names = [...new Set(results.map(r => r.arm))], scenarios = Map.groupBy(results, r => r.scenario);
  const n = results.length, m = scenarios.size;
  const summary = t('overviewLine', { n, m, runs: plural(n, T.run, T.runPlural), scenarios: plural(m, T.scenarioUnit, T.scenariosUnit) });
  const info = Object.entries(facts).map(([k, v]) => (arms[k]?.title ?? (k === 'date' ? T.runDate : T[k]) ?? k) + T.colon + v);
  const lines = [`# ${T.workRange}`, '', summary, '', info.join(' · ')];
  function table(heading, column, title, groups, cell) {
    lines.push('', `## ${heading}`, '', `| ${column} | ${names.map(title).join(' | ')} |`, `|---|${names.map(() => '---').join('|')}|`);
    for (const [id, rows] of [...groups].sort(([a], [b]) => a.localeCompare(b))) {
      const issue = groups === scenarios && rows[0].known;
      const label = id + (issue ? t('known', { issue }) : '');
      lines.push(`| ${label} | ${names.map(name => cell(rows.filter(r => r.arm === name))).join(' | ')} |`);
    }
  }
  table(T.jobs, T.job, name => arms[name]?.title ?? name, Map.groupBy(results, r => r.job), success);
  lines.push('', T.intervalNote);
  table(T.scenarios, T.scenario, name => name + T.colon + T.stats, scenarios, stats);
  lines.push('', `## ${T.failures}`, '');
  if (results.every(r => r.ok)) lines.push(T.noFailures);
  for (const [key, rows] of Map.groupBy(results, r => `${r.scenario} · ${r.arm}`)) {
    const failed = rows.filter(r => !r.ok);
    if (!failed.length) continue;
    const counts = t('failureLine', { failed: failed.length, total: rows.length, seeds: plural(failed.length, T.seed, T.seedPlural), list: failed.map(r => r.seed).join(T.comma) });
    lines.push(`- **${key}**${T.comma}${counts}`);
    for (const text of new Set(failed.flatMap(failures).slice(0, 6))) lines.push(`  - ${text.slice(0, 400)}`);
  }
  return lines.join('\n') + '\n';
}
