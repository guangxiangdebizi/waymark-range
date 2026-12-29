import { flows, register, requireValid, target, validate } from './contract.mjs';
import { collection, concurrency, fraction, office, rates, review, workUnits } from './metrics.mjs';

const outcomes = rows => ({
  measured: rows.filter(r => r.passed !== null).length,
  passed: rows.filter(r => r.passed === true).length,
  unknown: rows.filter(r => r.passed === null).length,
});
const strata = ['normal', 'fault'];
const isFault = j => !['normal', 'unknown'].includes(j.event);
const bucket = (rows, key) => rows.filter(j => key === 'fault' ? isFault(j) : j.event === 'normal');

function sample(rows, data, minimum) {
  const selected = new Map(), gaps = [];
  for (const flow of flows) {
    const jobs = rows.filter(r => r.flow === flow);
    for (const kind of strata) {
      const cases = bucket(jobs, kind).slice(0, target.perStratum);
      for (const job of cases) selected.set(job.id, job);
      gaps.push({ flow, kind, observed: cases.length, missing: target.perStratum - cases.length });
    }
  }
  const copies = new Map();
  for (const c of data.controls) {
    requireValid(selected.has(c.job), 'control is not tied to a selected natural case');
    requireValid(!copies.has(c.copy) || copies.get(c.copy) === c.job, 'control copy reused for a different case');
    copies.set(c.copy, c.job);
  }
  let paired = 0, bothKnown = 0, both = 0, humanOnly = 0, systemOnly = 0;
  for (const pair of Map.groupBy(data.controls, c => c.job).values()) {
    if (pair.length !== 2) continue;
    requireValid(pair[0].copy === pair[1].copy, 'control initial states do not match');
    paired++;
    if (pair.some(c => c.passed === null)) continue;
    bothKnown++;
    const human = pair.find(c => c.path === 'human'), system = pair.find(c => c.path === 'system');
    if (human.passed && system.passed) both++;
    else if (human.passed) humanOnly++;
    else if (system.passed) systemOnly++;
  }
  const populated = selected.size;
  const suppress = gaps.some(g => g.observed < minimum);
  return {
    counts: suppress ? null : { populated, missing: target.cases - populated, strata: gaps },
    enoughFaults: gaps.every(g => g.kind !== 'fault' || !g.missing),
    casesComplete: populated === target.cases,
    controls: {
      planned: target.controls,
      coverage: suppress || data.controls.length < minimum ? null : {
        provided: data.controls.length, missing: target.controls - data.controls.length, paired, bothKnown,
        discordance: bothKnown < minimum ? null : { both, neither: bothKnown - both - humanOnly - systemOnly, humanOnly, systemOnly },
      },
      complete: bothKnown === target.cases,
    },
  };
}

function breakdown(rows, source, minimum, familyOrder) {
  const cells = Map.groupBy(rows, j => j.day + '/' + j.family);
  // Do not emit the complements of small cells in a partial cross-tab.
  if ([...cells.values()].some(g => g.length < minimum)) return null;
  return [...cells.values()].map(g => ({
    day: g[0].day, familyOrdinal: familyOrder.indexOf(g[0].family) + 1, ...rates(g, source),
  }));
}

export function analyze(plan, data) {
  const verified = validate(plan, data);
  const { clock } = verified;
  const minimum = data.kind === 'synthetic' ? 0 : plan.minimumGroup;
  const rows = workUnits(plan, data, verified);
  const cohorts = {};
  for (const flow of flows) {
    const jobs = rows.filter(j => j.flow === flow), base = jobs.filter(j => j.at < clock.baseEnd);
    const source = data.complete[flow];
    const enough = jobs.length >= minimum;
    const complete = Object.values(source).every(Boolean);
    const metrics = () => {
      if (flow === 'review') return review(jobs);
      if (flow === 'collection') return collection(jobs, data, clock.end);
      return office(jobs, data);
    };
    const compare = Object.fromEntries(strata.map(s => [s, bucket(jobs, s).slice(0, target.perStratum)]));
    cohorts[flow] = {
      source, suppressed: !enough,
      base: base.length < minimum || (jobs.length !== base.length && jobs.length - base.length < minimum)
        ? null : rates(base, source),
      natural: enough ? rates(jobs, source) : null,
      byDayAndFamily: enough ? breakdown(jobs, source, minimum, plan.families[flow]) : null,
      checkedOnly: enough && !complete ? { listedWithEvidence: jobs.filter(j => j.evidence.length).length } : null,
      metrics: enough && complete ? metrics() : null,
      cases: complete && Object.values(compare).every(g => g.length >= minimum)
        ? Object.fromEntries(strata.map(k => [k, { selected: compare[k].length,
          verified: fraction(compare[k].filter(j => j.accepted).length, compare[k].length) }])) : null,
    };
  }
  const comparison = sample(rows, data, minimum);
  const missingSources = flows.filter(f => Object.values(data.complete[f]).includes(false));
  const missingPopulation = flows.filter(f => !rows.some(j => j.flow === f));
  const unclassified = flows.filter(f => rows.some(j => j.flow === f && j.event === 'unknown'));
  const completeSources = !missingSources.length && !missingPopulation.length && !unclassified.length;
  // Extra follow-up after the last tenth fault is reported, not silently discarded.
  const stopDays = completeSources && comparison.enoughFaults ? Math.max(target.days, ...flows.map(flow => {
    const tenth = rows.filter(j => j.flow === flow && isFault(j))[target.perStratum - 1];
    return Math.ceil(tenth.day / target.extensionDays) * target.extensionDays;
  })) : null;
  const action = !completeSources ? 'check-source-coverage'
    : stopDays !== null && data.days > stopDays ? 'review-extension'
    : !comparison.enoughFaults ? 'extend-seven-days'
    : !comparison.casesComplete ? 'normal-case-gap'
    : !comparison.controls.complete ? 'control-gap' : 'review-evidence';
  return {
    schema: 'waymark-field-report/1', sourceKind: data.kind, registration: register(plan),
    duration: { days: data.days, extensions: (data.days - target.days) / target.extensionDays, minutes: clock.end,
      firstEligibleStopDays: stopDays, nextWindowDays: action === 'extend-seven-days' ? data.days + target.extensionDays : null },
    action, missingSources, missingPopulation, unclassified, cohorts,
    observation: cohorts.office.suppressed ? null : concurrency(data, clock.end),
    comparison,
    drills: Object.fromEntries(flows.map(flow => {
      const trials = data.drills.filter(r => r.flow === flow);
      return [flow, trials.length >= minimum ? outcomes(trials) : null];
    })),
    limitations: [
      'Local aggregate for source review only. Approval, source completeness and business truth are external attestations.',
      'The first ten cases per stratum are not an incidence sample. Controls and drills do not fill natural cases.',
      'Null indicates unavailable, withheld or no denominator. Clock intervals are half-open; time is in minutes unless labelled.',
      'No participant counts, field validity or publication clearance inferred.',
    ],
  };
}
