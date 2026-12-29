import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, digest, hour, minute, plan, slots, writeCount } from './protocol.mjs';

const count = x => Number.isSafeInteger(x) && x >= 0;
const dict = x => x && typeof x === 'object' && !Array.isArray(x);
const fingerprint = x => typeof x === 'string' && /^[a-f0-9]{64}$/.test(x);
const timestamp = s => typeof s === 'string' && Number.isFinite(Date.parse(s)) &&
  new Date(s).toISOString() === s ? Date.parse(s) : NaN;
const parse = text => JSON.parse(text.replace(/^\uFEFF/, ''));
const lines = text => text ? text.trimEnd().split('\n').map(parse) : [];
const sum = values => values.reduce((n, x) => n + x, 0);
const requiredMinutes = plan.hours * 60;

export function protocolId(m, engine, proof) {
  return digest(JSON.stringify([m.version, m.commit, m.os, m.cpu, m.cores, m.memoryGb, m.power,
    m.node, engine, m.headless, proof.build, proof.browser, proof.harness]));
}

export function analyze(state, samples, gaps, expectedSlot) {
  if (state?.schema !== 'wm-longrun/1' || !dict(state.manifest) ||
      !count(state.segment) || !count(state.workedMs) || !Array.isArray(samples) || !Array.isArray(gaps))
    throw Error('Invalid wm-longrun/1 record');
  const reasons = new Set(), check = (value, reason) => { if (!value) reasons.add(reason); };
  const proof = state.range, m = state.manifest, slot = slots.find(s => s.id === proof?.slot);
  const start = timestamp(m.startedAt), end = timestamp(state.finishedAt), measured = timestamp(proof?.measuredAt);
  const native = proof?.schema === plan.schema;
  const smoke = native && proof.mode === 'smoke';
  check(native, 'legacy-no-load-or-monotonic-evidence');
  check(slot && (!expectedSlot || slot.id === expectedSlot) && slot.load === proof.load, 'unbound-load');
  check(proof?.mode === 'formal', 'not-formal');
  check(state.engine === plan.engine && m.headless === true && state.hours === plan.hours &&
    state.sampleMinutes === plan.sampleMinutes && state.agents === plan.agents, 'protocol-mismatch');
  check(m.dirty === false && typeof m.version === 'string' && m.version &&
    typeof m.commit === 'string' && /^[a-f0-9]{7,40}$/.test(m.commit) &&
    fingerprint(proof?.build) && fingerprint(proof?.browser) && fingerprint(proof?.harness), 'unfrozen-artifacts');
  check(typeof proof?.id === 'string' && proof.id.length > 0, 'missing-attempt-id');
  check(count(m.seededBytes) && m.seededBytes >= plan.seedBytes &&
    count(proof?.afterWarmupBytes) && proof.afterWarmupBytes >= plan.seedBytes, 'ledger-not-established');
  check(state.segment === 1 && !gaps.length && !state.stopped, 'interrupted');
  check(Number.isFinite(start) && measured >= start + plan.warmupMinutes * minute &&
    end >= measured + plan.hours * hour && end <= Date.now(), 'incomplete-wall-time');
  check(state.workedMs >= plan.hours * hour && state.workedMs < plan.hours * hour + minute, 'insufficient-continuous-time');
  check(samples.length === requiredMinutes, 'wrong-sample-count');
  check(gaps.every(g => timestamp(g?.to) >= timestamp(g?.from) && count(g?.segment)), 'invalid-gap');

  let previous = null, last = -Infinity, elapsed = 0, previousSegment = 0, attempts = 0, failed = 0;
  const rows = [], indices = new Set();
  for (const sample of samples) {
    const at = timestamp(sample?.at);
    const monotonic = native ? sample?.elapsedMs : Math.round(sample?.hours * hour);
    const index = native ? sample?.minuteIndex : Math.round(sample?.hours * 60);
    if (!sample || !count(sample.segment) || sample.segment < 1 ||
        !Number.isFinite(sample.hours) || !Number.isFinite(at) || !count(monotonic) ||
        !count(index) || !['attempts', 'right', 'failed', 'strays'].every(k => count(sample[k])) ||
        !dict(sample.failures) || !Object.values(sample.failures).every(count) ||
        sum(Object.values(sample.failures)) !== sample.failed ||
        !Number.isFinite(sample.stepsPerMinute) || sample.stepsPerMinute < 0) {
      reasons.add('invalid-sample');
      continue;
    }
    if (at <= last || monotonic <= elapsed || previousSegment > sample.segment || indices.has(index)) {
      reasons.add('duplicate-or-out-of-order');
      continue;
    }
    indices.add(index);
    if (index < 1 || index > requiredMinutes) { reasons.add('outside-schedule'); continue; }
    if (native) {
      check(sample.segment === 1 && index === rows.length + 1, 'missing-minute');
      check((smoke || Math.floor(monotonic / minute) === index) &&
        Math.round(monotonic / 3600) / 1000 === sample.hours &&
        at >= measured && Math.abs(at - measured - monotonic) < minute && (!state.finishedAt || at <= end),
      'clock-disagreement');
      check(monotonic <= state.workedMs, 'sample-beyond-state');
      check(count(sample.ledgerBytes) && sample.ledgerBytes > 0 && Number.isFinite(sample.ledgerMiB) &&
        sample.ledgerMiB === Math.round(sample.ledgerBytes / 1024 ** 2 * 10) / 10, 'missing-ledger');
      check(count(sample.receipts) && sample.receipts >= sample.strays, 'missing-site-observations');
      check(sample.privateMb > 0 && Number.isFinite(sample.privateMb) && count(sample.handles) &&
        count(sample.processes) && sample.processes > 0 && dict(sample.breakers) &&
        Object.values(sample.breakers).every(count), 'missing-telemetry');
      attempts += sample.attempts;
      failed += sample.failed;
      const lanes = sample.lanes;
      if (slot && Array.isArray(lanes) && lanes.length === state.agents &&
          lanes.every((n, i) => count(n) && n >= (previous?.lanes?.[i] ?? 0))) {
        const total = sum(lanes);
        const writes = sum(lanes.map((n, i) => writeCount(slot.load, i, n)));
        check(writes === sample.writesStarted && attempts <= writes && sample.right <= sample.attempts &&
          writes - attempts <= failed + sample.inFlight,
          'load-mismatch');
        check(count(sample.inFlight) && sample.inFlight <= plan.agents && count(sample.completed) &&
          total === sample.completed + sample.inFlight && sample.completed >= (previous?.completed ?? 0) &&
          sample.failed <= sample.completed - (previous?.completed ?? 0) &&
          sample.attempts <= sample.completed - (previous?.completed ?? 0),
        'turn-accounting');
      } else reasons.add('invalid-lane-counters');
    }
    rows.push({ ...sample, minuteIndex: index });
    previous = sample;
    previousSegment = sample.segment;
    last = at;
    elapsed = monotonic;
  }
  if (native) {
    check(previous && elapsed === state.workedMs, 'unobserved-tail');
    check(Array.isArray(previous?.lanes) && previous.lanes.every(n => n > 0) && previous.writesStarted > 0, 'no-load');
    check(sum(rows.map(r => r.attempts)) <= (previous?.writesStarted ?? 0), 'write-accounting');
    check(sum(rows.map(r => r.failed)) <= (previous?.completed ?? 0), 'failure-accounting');
  }
  const complete = reasons.size === 0;
  return {
    slot: slot?.id ?? null, runId: native ? proof.id : null, version: m.version, commit: m.commit,
    protocolId: native ? protocolId(m, state.engine, proof) : null,
    startMs: Number.isFinite(start) ? start : null, endMs: Number.isFinite(end) ? end : null,
    status: smoke ? 'diagnostic' : complete ? 'observed' : 'incomplete', reasons: [...reasons],
    creditedHours: complete ? plan.hours : 0, reportedWorkedHours: state.workedMs / hour,
    observedSlots: smoke ? 0 : rows.length, missingSlots: smoke ? requiredMinutes : requiredMinutes - rows.length,
    largestSamplingGapMs: !smoke && rows.length && native
      ? rows.reduce((largest, row, i) => Math.max(largest, row.elapsedMs - (rows[i - 1]?.elapsedMs ?? 0)), 0) : null,
    interruptions: gaps.length, segments: state.segment,
    ...describe(rows, complete), ...(smoke && { hours: [] }),
  };
}

export function inspect(dir, expectedSlot) {
  const read = file => readFileSync(join(dir, file), 'utf8');
  const optional = name => existsSync(join(dir, name)) ? read(name) : '';
  const state = parse(read('state.json')), raw = optional('samples.jsonl'), gaps = optional('gaps.jsonl');
  const summary = analyze(state, lines(raw), lines(gaps), expectedSlot);
  if (state.range?.schema === plan.schema && state.finishedAt &&
      (state.range.samplesDigest !== digest(raw) || state.range.gapsDigest !== digest(gaps))) {
    summary.reasons.push('digest-mismatch');
    summary.status = 'incomplete';
    summary.creditedHours = 0;
    summary.trends = null;
  }
  return { ...summary, samplesDigest: digest(raw) };
}

// Every failed attempt is visible. Only one complete, non-overlapping attempt per slot can count.
export function verify(root) {
  const errors = [], ids = new Set(), streams = new Set();
  let last = -Infinity, protocolId, creditedHours = 0;
  const arms = slots.map(slot => {
    const dir = join(root, slot.id);
    const dirs = existsSync(dir) ? readdirSync(dir, { withFileTypes: true }) : [];
    const attempts = dirs.map(entry => {
      if (!entry.isDirectory()) { errors.push('unexpected-run-entry'); return { status: 'invalid' }; }
      try { return inspect(join(dir, entry.name), slot.id); }
      catch { errors.push('unreadable-attempt'); return { status: 'invalid' }; }
    });
    const candidates = attempts.filter(a => a.status === 'observed');
    if (candidates.length > 1) errors.push('multiple-completions');
    const result = candidates.length === 1 ? candidates[0] : null;
    if (result) {
      if (ids.has(result.runId) || streams.has(result.samplesDigest)) errors.push('reused-evidence');
      if (result.startMs < last) errors.push('overlap-or-wrong-order');
      protocolId ??= result.protocolId;
      if (result.protocolId !== protocolId) errors.push('build-or-machine-changed');
      last = result.endMs;
      ids.add(result.runId);
      streams.add(result.samplesDigest);
      creditedHours += plan.hours;
    }
    return { ...slot, attempts, observed: Boolean(result) };
  });
  if (errors.length) creditedHours = 0;
  return { schema: plan.schema, targetHours: plan.targetHours, creditedHours,
    missingHours: plan.targetHours - creditedHours, complete: creditedHours === plan.targetHours,
    errors, arms };
}
