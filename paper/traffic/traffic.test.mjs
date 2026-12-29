import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { listenForBrowser } from '../../work/src/loopback.mjs';
import { analyze, schedule } from './analyze.mjs';
import { compareRuns } from './compare.mjs';
import timeline from '../../work/scenarios/timeline/kit.mjs';
import { arms, MeasuredAgent, partition, readPolicy, sha } from './meter.mjs';

const fields = {
  kit: '#saved-kit', price: '#saved-price', revision: '#saved-revision', stock: '#saved-stock',
  nextKit: '#current-kit', nextPrice: '#current-price', nextRevision: '#current-revision', nextStock: '#current-stock',
  elapsed: '#elapsed', deadline: '#deadline',
};
const count = s => ({ cl100k_base: s.length, o200k_base: s.length + 1 });

test('measure tool result text before parsing, including markers, tool errors and missing replies', async t => {
  const body = '{"items":[{"values":{"x":"private-test-string"}}]}';
  const envelope = ['[UNTRUSTED_PAGE_CONTENT]', body, '[END_UNTRUSTED_PAGE_CONTENT]'];
  const replies = [
    { result: { content: envelope.map(text => ({ type: 'text', text })) } },
    { result: { isError: true, content: [{ type: 'text', text: 'not available' }] } },
    { error: { code: -1, message: 'unavailable' } },
    { result: { content: [{ type: 'image' }] } },
  ];
  const server = createServer((req, res) => {
    req.resume();
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(replies.shift()));
  });
  await listenForBrowser(server);
  t.after(() => server.close());
  const agent = new MeasuredAgent('http://127.0.0.1:' + server.address().port, 'example', count);
  const args = { fields: { x: '#x' } };
  assert.deepEqual(await agent.tool('read', args), JSON.parse(body));
  assert.deepEqual(agent.calls[0].args, count(JSON.stringify(args)));
  assert.deepEqual(agent.calls[0].reply, count(envelope.join('\n')));
  assert.doesNotMatch(JSON.stringify(agent.calls), /private-test-string/);
  await assert.rejects(agent.tool('read', args));
  assert.deepEqual(agent.calls[1].reply, count('not available'));
  await assert.rejects(agent.tool('read', args));
  await assert.rejects(agent.tool('read', args));
  assert.deepEqual(agent.calls.map(c => c.status), ['received', 'tool-error', 'rpc-error', 'unmeasured']);
  assert.equal(agent.calls[2].reply, null);
});

test('intervention changes only field partitions; payload and confirmation are invariant', async () => {
  const signatures = [];
  for (const arm of arms) {
    const seen = [], trace = [];
    const tool = readPolicy({ async tool(name, { fields }) {
      assert.equal(name, 'read');
      seen.push(Object.keys(fields).length);
      return { items: [{ values: fields }] };
    } }, arm, trace);
    assert.deepEqual((await tool('read', { page: 'x', fields })).items[0].values, fields);
    await tool('read', { page: 'x', fields: { ref: '#reference' } });
    assert.deepEqual(seen, [...({ grouped: [10], section: [4, 4, 2], field: Array(10).fill(1) })[arm], 1]);
    signatures.push(sha(JSON.stringify(trace)));
  }
  assert.equal(new Set(signatures).size, 1);
  assert.throws(() => partition({ ...fields, unexpected: '#new' }, 'section'), /unknown quote/);
  const failing = readPolicy({ tool: async () => ({ items: [{ values: {} }] }) }, 'grouped', []);
  await assert.rejects(failing('read', { fields }), /incomplete/);
});

const call = (tool, fields = 0) => ({ tool, fields, args: count('x'), status: 'received', reply: count('xx') });
function record(job) {
  const calls = [call('tabs'), call('act'), call('act'),
    ...partition(fields, job.arm).map(group => call('read', Object.keys(group).length))];
  return { ...job, ok: true, payload: sha('same'), outcome: 'expired', checks: [{ ok: true }], calls };
}

test('cross-run contrasts retain the deadline strata and refuse duplicate seeds or input drift', () => {
  function run(seed) {
    const plan = schedule(timeline.map(s => s.id), [seed]);
    return { manifest: { version: '1.0.0', plan }, rows: plan.map(record), digest: sha('fixture') };
  }
  const rows = compareRuns(run(1), run(2));
  assert.equal(rows.length, 2 * 4 * 2 * 3);
  assert.ok(rows.every(r => r.blocks === (r.window === 'all' ? 12 : 4)));
  assert.ok(rows.every(r => r.nonReadBefore === r.nonReadAfter));
  assert.throws(() => compareRuns(run(1), run(1)), /reused seed/);
  const changed = run(2);
  changed.manifest.version = '2.0.0';
  assert.throws(() => compareRuns(run(1), changed), /inputs differ/);
  const incomplete = run(3);
  incomplete.rows.pop();
  assert.throws(() => compareRuns(run(1), incomplete), /incomplete block/);
});

test('schedule is seeded, complete, and different seeds remain independent blocks for pairing', () => {
  const plan = schedule(['caseA', 'caseB'], [10, 20]);
  assert.deepEqual(plan, schedule(['caseA', 'caseB'], [10, 20]));
  assert.equal(plan.length, 12);
  assert.throws(() => schedule(['caseA'], [10, 10]));
  const result = analyze(plan, plan.map(record));
  assert.equal(result.complete, true);
  assert.equal(result.pairedBlocks, 4);
  const table = result.tables[0];
  assert.equal(table.paired.field.reads, 40);
  assert.equal(table.paired.grouped.reads, 4);
  assert.equal(table.contrasts[0].pooledReplyReduction, 9 / 13);
  assert.equal(table.contrasts[0].pooledReadReplyReduction, 0.9);
});

test('measure known failed traffic but exclude the entire unmatched block and preserve missing counts', () => {
  const plan = schedule(['caseA', 'caseB', 'caseC', 'caseD'], [9]);
  const rows = plan.map(record);
  rows[0].ok = false;
  rows[0].calls[0].reply = null;
  rows[3].payload = sha('changed');
  rows.splice(6, 1);
  const out = analyze(plan, rows);
  assert.equal(out.complete, false);
  assert.equal(out.failed, 1);
  assert.equal(out.missing, 1);
  assert.equal(out.pairedBlocks, 1);
  assert.ok(out.excluded.some(g => g.diverged));
  assert.equal(out.tables[0].observed[rows[0].arm].missingReplies, 1);
  assert.equal(out.tables[0].paired[rows[0].arm].missingReplies, 0);
  assert.equal(analyze(plan, []).tables[0].contrasts[0].pooledReplyReduction, null);
  assert.throws(() => analyze(plan, [...rows, rows[0]]), /duplicate/);
  rows[1].calls[0].reply = null;
  assert.throws(() => analyze(plan, rows), /invalid success/);
});
