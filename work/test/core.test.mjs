import zh from '../i18n/zh.json' with { type: 'json' };
import { lang } from '../src/i18n.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import feed, { shown } from '../sites/feed.mjs';
import { compareRows, count, share } from '../src/judge.mjs';
import { rng } from '../src/rng.mjs';
import { startSite } from '../src/server.mjs';
import { scenarios } from '../run.mjs';

test('a seed gives the same world, another seed another one', () => {
  const world = seed => JSON.stringify(feed.build(rng(seed), {}));
  assert.equal(world('a'), world('a')); assert.notEqual(world('a'), world('b'));
});
test('rows are judged by their key: missing, twice, foreign and wrong ones are told apart', () => {
  const truth = [{ id: 'a', n: 1 }, { id: 'b', n: 2 }, { id: 'c', n: 3 }], r = compareRows([{ id: 'a', n: '1' }, { id: 'a', n: 1 }, { id: 'b', n: 9 }, { id: 'x', n: 0 }], truth, { same: ['n'] });
  assert.deepEqual([r.found, r.missing, r.twice, r.extra, r.fields, r.wrong[0].id], [2, 1, 1, 1, 0.5, 'b']);
  assert.equal(compareRows(undefined, truth).recall, 0); assert.equal(compareRows([], []).precision, 1);
});
test('counters as pages write them', () => {
  for (const [text, n] of [[`1.2${zh.chartUnit}`, 12000], [`3.4${zh.bigUnit}`, 340000000], ['12.3K', 12300], ['1,234', 1234], ['5.6M', 5600000], ['', null], ['many', null]]) assert.equal(count(text), n, text);
  assert.deepEqual([shown(12345), shown(999), shown(4.2e8)], lang === 'zh' ? [`1.2${zh.chartUnit}`, '999', `4.2${zh.bigUnit}`] : ['12.3K', '999', '420M']);
});
test('few runs give a wide interval', () => { const s = share(3, 3); assert.ok(s.low < 0.5 && s.high === 1); assert.equal(share(0, 0).share, null); });
test('faults come at the requests they were set for, and the site never sees them', async () => {
  const site = await startSite(feed, { seed: 1, faults: [{ kind: 'status', code: 429, retryAfter: 1, path: /more/, at: [2] }, { kind: 'reset', path: /work/, every: 1 }, { kind: 'cut', path: /all/, at: [1], bytes: 50 }] });
  try {
    const at = port => `http://127.0.0.1:${new URL(site.origin).port}${port}`, codes = []; for (let i = 0; i < 3; i++) { const r = await fetch(at('/more?from=0')); codes.push(r.status); if (r.status === 429) assert.equal(r.headers.get('retry-after'), '1'); await r.text(); }
    assert.deepEqual(codes, [200, 429, 200]); assert.equal(site.receipts.length, 2);
    await assert.rejects(fetch(at('/work/x'))); await assert.rejects(fetch(at('/all.json')).then(r => r.text())); assert.equal((await (await fetch(at('/all.json'))).json()).length, 237);
    assert.equal(site.faultLog.length, 3);
  } finally { await site.close(); }
});
test('every scenario keeps the contract', async () => {
  for (const s of await scenarios()) { assert.match(s.id, /^[a-z]+\/[a-z0-9-]+$/); assert.ok(s.title && s.task?.text && s.task.answer !== undefined && typeof s.judge === 'function' && typeof s.waymark === 'function', s.id); assert.ok(s.file.replace(/\\/g, '/').startsWith(`scenarios/${s.job}/`), `${s.id} is in ${s.file}`); }
});
test('two runs of one site with the same seed have two names, or they would share their cookies', async () => {
  const [a, b, c] = await Promise.all(['ops/draft', 'ops/replies', 'ops/draft'].map(host => startSite(feed, { seed: 1, host })));
  try { assert.notEqual(new URL(a.origin).hostname, new URL(b.origin).hostname); assert.equal(a.id, c.id); assert.deepEqual(a.world.works, b.world.works); } finally { for (const s of [a, b, c]) await s.close(); }
});
