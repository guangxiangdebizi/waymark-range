// Hands that come from a file: whose movements a kind of challenge is given, and that they arrive.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FAMILIES, PARTS, partOf } from '../src/families.mjs';
import { fromBank } from '../src/drive.mjs';
import { rng } from '../src/rng.mjs';

test('every kind has one part, and the common ways to answer are in all of them', () => {
  const by = new Map(); for (const f of FAMILIES.values()) { const p = partOf(f.id); assert.ok(p >= 0 && p < PARTS, f.id); by.set(f.mode, [...(by.get(f.mode) ?? []), p]); }
  for (const [mode, parts] of by) if (parts.length >= PARTS) assert.equal(new Set(parts).size, PARTS, mode);
  const sizes = Array.from({ length: PARTS }, (_, p) => [...by.values()].flat().filter(x => x === p).length); assert.ok(Math.max(...sizes) - Math.min(...sizes) <= 1, sizes.join());
});
test('a question is given movements of its own part only, turned and stretched so that they arrive', t => {
  const dir = mkdtempSync(join(tmpdir(), 'bank-')); t.after(() => rmSync(dir, { recursive: true, force: true }));
  // The time says which part a movement is of, and the bow in the middle that it is not a line.
  const put = (name, rows) => { const file = join(dir, name); writeFileSync(file, JSON.stringify(rows)); return file; }, one = (part, i) => ({ d: 50 + i * 10, ms: 1000 * (part + 1) + i, part, course: [[0, 0], [.5, .1], [1, 0]] });
  const file = put('parts.json', [0, 1, 2, 3, 4].flatMap(p => Array.from({ length: 40 }, (_, i) => one(p, i)))), r = rng('hands');
  for (let part = 0; part < PARTS; part++) { const go = fromBank(file, part); for (let n = 0; n < 50; n++) { const to = [r.int(0, 900), r.int(0, 700)], { points, ms } = go([100, 100], to, r); assert.equal(Math.floor(ms / 1000), part + 1); assert.deepEqual(points.at(-1).map(Math.round), to); } }
  const all = fromBank(file), seen = new Set(Array.from({ length: 200 }, () => Math.floor(all([0, 0], [300, 0], r).ms / 1000))); assert.equal(seen.size, 5, 'nobody asked for a part');
  const plain = fromBank(put('plain.json', Array.from({ length: 30 }, (_, i) => { const { part, ...m } = one(0, i); void part; return m; })), 3); assert.equal(Math.floor(plain([0, 0], [200, 0], r).ms / 1000), 1, 'a file without parts is one part');
  assert.throws(() => fromBank(put('some.json', [one(0, 1)]), 2), /No movements of part 2/);
});
