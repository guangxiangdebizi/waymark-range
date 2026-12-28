import { median } from './judge.mjs';
import { T, t } from './i18n.mjs';
import { canonical, phaseJobs } from './campaign-plan.mjs';

const phases = ['baseline', 'followUp', 'holdout'];
const count = items => Object.fromEntries([...Map.groupBy(items, x => x)].map(([key, rows]) => [key, rows.length]));

function stats(jobs, index) {
  const rows = jobs.map(j => index.get(j.key)).filter(Boolean);
  const passed = rows.filter(r => r.ok);
  return {
    planned: jobs.length, observed: rows.length, missing: jobs.length - rows.length,
    passed: passed.length, failedChecks: rows.filter(r => !r.ok && !r.failure).length,
    errors: count(rows.filter(r => r.failure).map(r => r.failure)),
    observedOutcomes: count(rows.map(r => r.metrics.outcome ?? 'unknown')),
    passedMedianMs: median(passed.map(r => r.ms)) ?? null,
    passedMedianCalls: median(passed.map(r => r.used?.calls)) ?? null,
    passedMedianReceived: median(passed.map(r => r.used?.received)) ?? null,
    distinctSeeds: new Set(rows.map(r => r.seed)).size,
  };
}

// Permute nothing: a pair includes the exact scenario, factors, phase, seed and driver.
export function compare(previous, current) {
  const left = new Map(previous.map(r => [r.key, r]));
  const pairs = current.filter(r => left.has(r.key)).map(r => [left.get(r.key), r]);
  const pass = pairs.filter(([a, b]) => a.ok && b.ok);
  return {
    matched: pairs.length, onlyPrevious: previous.length - pairs.length, onlyCurrent: current.length - pairs.length,
    bothPassed: pass.length, bothFailed: pairs.filter(([a, b]) => !a.ok && !b.ok).length,
    regressions: pairs.filter(([a, b]) => a.ok && !b.ok).map(([, b]) => b.key),
    recovered: pairs.filter(([a, b]) => !a.ok && b.ok).map(([, b]) => b.key),
    medianPairedDeltaMs: median(pass.map(([a, b]) => b.ms - a.ms)) ?? null,
  };
}

export function summarize(plan, rows, previous) {
  const index = new Map(rows.map(r => [r.key, r]));
  const baseline = phaseJobs(plan, 'baseline');
  const ready = baseline.every(job => index.has(job.key));
  const groups = [], strata = [];
  for (const phase of phases) {
    if (phase === 'followUp' && !ready) continue;
    const jobs = phaseJobs(plan, phase, rows);
    for (const arm of plan.arms) {
      const subset = jobs.filter(j => j.arm === arm);
      const observed = rows.filter(r => r.phase === phase && r.arm === arm);
      const prior = previous?.filter(r => r.phase === phase && r.arm === arm);
      const comparison = prior ? compare(prior, observed) : undefined;
      groups.push({ phase, arm, ...stats(subset, index), ...(comparison && { comparison }) });
      for (const [id, block] of Map.groupBy(subset, j => j.cell)) {
        const { scenario, factors } = block[0];
        strata.push({ phase, arm, cell: id, scenario, factors, ...stats(block, index) });
      }
    }
  }
  return { adaptiveDecided: ready, groups, strata };
}

export function markdown(summary, manifest, previous, snapshot) {
  const names = { baseline: T.expBase, followUp: T.expFollow, holdout: T.expHoldout };
  const evidence = record => record.fingerprint + ' / ' + record.count + ' / ' + record.evidence;
  const lines = ['# ' + T.expTitle, '', T.expInterpret, '', T.expEvidence + ': ' + evidence(snapshot), '',
    ...Object.entries(manifest.runtime.drivers).map(([arm, details]) => '- ' + arm + ': ' + details.version),
    '', '| ' + T.expHeader + ' |', '|---|---|---:|---:|---:|---:|---:|---:|'];
  for (const r of summary.groups) {
    const errors = Object.values(r.errors).reduce((n, x) => n + x, 0);
    lines.push('| ' + [names[r.phase], r.arm, r.passed, r.failedChecks, errors, r.missing, r.planned,
      r.passedMedianMs ?? '-'].join(' | ') + ' |');
  }
  if (!summary.adaptiveDecided) lines.push('', T.expWaiting);
  if (previous) {
    lines.push('', '## ' + T.expCompare, '', t('expFrom', { id: evidence(previous) }), '',
      '| ' + T.expPairHeader + ' |', '|---|---|---:|---:|---:|---:|---:|---:|');
    for (const { phase, arm, comparison: c } of summary.groups)
      lines.push('| ' + [names[phase], arm, c.matched, c.regressions.length, c.recovered.length, c.onlyPrevious,
        c.onlyCurrent, c.medianPairedDeltaMs ?? '-'].join(' | ') + ' |');
  }
  lines.push('', '## ' + T.expCells, '', '| ' + T.expCellHeader + ' |', '|---|---|---|---|---:|---:|---|');
  for (const r of summary.strata) {
    const axes = Object.entries(canonical(r.factors)).map(([k, v]) => k + '=' + v).join(', ');
    lines.push('| ' + [names[r.phase], r.arm, r.scenario, axes || '-', r.passed + '/' + r.planned, r.missing,
      Object.entries(r.observedOutcomes).map(([k, n]) => k + ':' + n).join(', ') || '-'].join(' | ') + ' |');
  }
  return lines.join('\n') + '\n';
}
