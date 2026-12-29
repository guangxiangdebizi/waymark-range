import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual as same } from 'node:util';
import timeline from '../../work/scenarios/timeline/kit.mjs';
import { analyze, schedule } from './analyze.mjs';
import { sha, check } from './meter.mjs';

function load(folder) {
  const read = name => readFileSync(join(folder, name), 'utf8');
  const manifest = JSON.parse(read('manifest.json'));
  const rows = read('results.jsonl').trimEnd().split('\n').map(s => JSON.parse(s));
  const result = JSON.parse(read('summary.json'));
  check(sha(JSON.stringify(rows)) === result.recordsDigest &&
    sha(JSON.stringify(manifest)) === result.planDigest, 'record or schedule changed');
  const actual = analyze(manifest.plan, rows);
  check(actual.complete && same(result.tables, actual.tables) && result.runtime === manifest.version,
    'require a complete, independently recounted run');
  return { manifest, rows, digest: result.recordsDigest };
}

export function compareRuns(first, second) {
  const shared = new Set(), result = [];
  let baseline;
  for (const [phase, run] of [['initial', first], ['replication', second]]) {
    const { plan, startedAt, ...identity } = run.manifest;
    if (baseline) check(same(identity, baseline), 'study inputs differ');
    else baseline = identity;
    const seeds = [...new Set(plan.map(job => job.seed))];
    check(same(schedule(timeline.map(s => s.id), seeds), plan), 'not a complete timeline schedule');
    for (const seed of seeds) {
      check(!shared.has(seed), 'reused seed');
      shared.add(seed);
    }
    check(/^\d+\.\d+\.\d+([-.][a-zA-Z0-9.-]+)?$/.test(identity.version) && /^[a-f0-9]{64}$/.test(run.digest),
      'invalid provenance');
    const windows = ['all', 'before', 'at', 'after'];
    for (const window of windows) {
      const inside = row => window === 'all' || row.scenario.startsWith('timeline/' + window + '-');
      const summary = analyze(plan.filter(inside), run.rows.filter(inside));
      check(summary.complete, 'incomplete block');
      for (const t of summary.tables) {
        for (const c of t.contrasts) {
          const a = t.paired[c.reference], b = t.paired[c.policy];
          result.push({
            phase, version: identity.version, window, tokenizer: t.tokenizer, baseline: c.reference, treatment: c.policy,
            blocks: summary.pairedBlocks, smaller: c.smaller, equal: c.same, larger: c.larger,
            callsBefore: a.calls, callsAfter: b.calls, replyBefore: a.observedReplies, replyAfter: b.observedReplies,
            readBefore: a.observedReadReplies, readAfter: b.observedReadReplies,
            nonReadBefore: a.observedReplies - a.observedReadReplies, nonReadAfter: b.observedReplies - b.observedReadReplies,
            pooledReplyReduction: c.pooledReplyReduction, equalBlockReduction: c.equalBlockReplyReduction,
            argumentBefore: a.args, argumentAfter: b.args, recordsSHA256: run.digest,
          });
        }
      }
    }
  }
  return result;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try {
    const [first, second, dest] = process.argv.slice(2);
    if (process.argv.length !== 5) throw Error('Use compare.mjs <first> <replication> <new.csv>');
    const rows = compareRuns(load(first), load(second));
    const header = Object.keys(rows[0]);
    const csv = [header.join(','), ...rows.map(row => header.map(k => row[k]).join(','))].join('\n');
    writeFileSync(dest, csv + '\n', { flag: 'wx' });
    console.log(rows.length + ' contrasts; local text tokens only, not billed usage.');
  } catch (e) { console.error(e.message); process.exitCode = 1; }
}
