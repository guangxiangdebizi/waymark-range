// A frozen set without a browser: what is given away, what is refused, and what a score means.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FAMILIES, compose } from '../src/families.mjs';
import { ASKS, digest, given, mark, open, overKinds, sha } from '../src/set.mjs';
import { scores } from '../src/scores.mjs';
import { answers } from '../src/answers.mjs';
import { words } from '../src/words.mjs';
import { CONSENT, People, summary } from '../src/people.mjs';

const say = made => words(made.lang).ask(made.ask), kinds = ['slide-gap', 'pick-things', 'hear-count'];
const frozen = () => kinds.flatMap(family => [0, 1].map(n => { const made = compose(family, { seed: `set/t/${n}`, level: 3 }), item = given(made, say(made)), d = digest(item); return { made, item: { id: d.slice(0, 16), digest: d, ...item }, key: { id: d.slice(0, 16), seed: made.seed } }; }));
function folder(rows, answered = {}) {
  const at = mkdtempSync(join(tmpdir(), 'set-')), text = list => `${list.map(x => JSON.stringify(x)).join('\n')}\n`, items = text(rows.map(r => r.item)), key = text(rows.map(r => r.key)); mkdirSync(join(at, 'answers'));
  writeFileSync(join(at, 'items.jsonl'), items); writeFileSync(join(at, 'key.jsonl'), key); writeFileSync(join(at, 'manifest.json'), JSON.stringify({ name: 't', items: rows.length, files: { 'items.jsonl': sha(items), 'key.jsonl': sha(key) } }));
  for (const [who, list] of Object.entries(answered)) writeFileSync(join(at, 'answers', `${who}.jsonl`), text(list)); return at;
}

test('a question names neither its seed nor its truth', () => {
  for (const { made, item } of frozen()) { const text = JSON.stringify(item); assert.ok(!text.includes('set/t/')); assert.ok(!('truth' in item) && !('seed' in item)); assert.equal(Object.keys(item.assets).length, Object.keys(made.assets).length); }
  assert.ok(ASKS.length > 5 && ASKS.every(id => !['check', 'work', 'token'].includes(FAMILIES.get(id).mode)));
});
test('right, wrong, given up and not usable are four things', () => {
  const { made, item, key } = frozen()[0], family = FAMILIES.get(item.family), right = family.solve(made.truth, made.view);
  assert.equal(mark(item, key, right, say).right, true); assert.equal(mark(item, key, (right + .5) % 1, say).right, false);
  assert.deepEqual(mark(item, key, null, say), { right: false, gaveUp: true }); assert.equal(mark(item, key, 'nonsense', say).right, false);
});
test('a question that no longer comes out the same is refused', () => {
  const { item, key } = frozen()[0]; assert.throws(() => mark({ ...item, digest: sha('another') }, key, .5, say), /has changed/); assert.throws(() => mark(item, { ...key, seed: 'set/t/9' }, .5, say), /has changed/);
});
test('a set whose files were touched does not open', () => {
  const at = folder(frozen()); assert.equal(open(at).items.length, 6); writeFileSync(join(at, 'items.jsonl'), readFileSync(join(at, 'items.jsonl'), 'utf8').replace('"level":3', '"level":1')); assert.throws(() => open(at), /not the file that was frozen/); rmSync(at, { recursive: true });
});
test('what somebody said to a set is said again to the same question only', async () => {
  const rows = frozen(), at = folder(rows, { model: [{ id: rows[0].item.id, answer: .42 }] }), name = `set:${at}/model`, say2 = (await answers([name]))[name];
  assert.equal(await say2({ made: rows[0].made, ask: say(rows[0].made) }), .42); await assert.rejects(say2({ made: rows[1].made, ask: say(rows[1].made) }), /no answer/); await assert.rejects(say2({ made: rows[0].made, ask: 'Something else' }), /has changed/); rmSync(at, { recursive: true });
});
test('the interval over kinds is about kinds, not about questions', () => {
  // One kind always right and one always wrong, a thousand questions each: nobody knows how a third kind would go.
  const rows = ['a', 'b'].flatMap(family => Array.from({ length: 1000 }, () => ({ family, right: family === 'a' }))), all = overKinds(rows); assert.equal(all.mean, .5); assert.equal(all.low, 0); assert.equal(all.high, 1);
  const none = overKinds(rows, rows); assert.deepEqual([none.mean, none.low, none.high], [0, 0, 0]);
});
test('whoever has not finished is not compared', () => {
  const row = (family, right, more = {}) => ({ id: family, family, level: 3, epoch: 0, right, ...more }), manifest = { name: 't', items: 2, families: 2, levels: [3], epochs: [0], frozen: '2026-12-29T00:00:00Z', commit: null };
  const { text, csv } = scores(manifest, { a: [row('slide-gap', true), row('hear-count', false)], b: [row('slide-gap', false), row('hear-count', false, { missing: true })], c: [row('slide-gap', false), row('hear-count', false, { gaveUp: true })] });
  assert.match(text, /not compared below: b/); assert.match(text, /\| a – c \| \+50\.0 \|/); assert.ok(!text.includes('a – b')); assert.equal(csv.trim().split('\n').length, 7);
});
test('people get the very questions of the set, the ones fewest have seen first, and stand beside the models', () => {
  const rows = frozen(), at = folder(rows), questions = rows.map(r => ({ id: r.item.id, digest: r.item.digest, family: r.item.family, level: 3, epoch: 0, seed: r.key.seed })), p = new People(join(at, 'people'), { questions, lang: 'zh' }), a = p.join({ consent: CONSENT, lang: 'en' }), b = p.join({ consent: CONSENT });
  assert.equal(p.person(a.who).lang, 'zh'); for (const { plan } of [a, b]) assert.deepEqual(plan.map(x => x.family).sort(), [...kinds].sort()); assert.equal(new Set([...a.plan, ...b.plan].map(x => x.id)).size, 6);
  p.trial(a.who, 0, { outcome: 'answered', right: true, took: 9 }); p.trial(a.who, 1, { outcome: 'skipped' }); assert.equal(summary(p.all()).cells.reduce((n, c) => n + c.right, 0), 1);
  const manifest = { name: 't', items: 6, families: 3, levels: [3], epochs: [0], frozen: '2026-12-29', commit: null }, { text, csv } = scores(manifest, { model: rows.map(r => ({ ...r.item, right: true })) }, p.all().trials.map(t => ({ ...t, right: t.right === true })));
  assert.match(text, /\| people \| 1\/2/); assert.match(text, /People: 1, .* 2 shown in all\. Skipped \(1\)/); assert.match(text, /2 of 6 questions were shown/); assert.ok(!text.includes('Differences')); assert.equal(csv.trim().split('\n').length, 9); rmSync(at, { recursive: true });
});
