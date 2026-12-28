import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { test } from 'node:test';
import { scenarios } from '../run.mjs';
import { tested } from './judges/judged.mjs';

for (const file of readdirSync(new URL('./judges/', import.meta.url))) await import(`./judges/${file}`);
test('no scenario without a judge that was seen failing', async () => { assert.deepEqual((await scenarios()).map(s => s.id).filter(id => !tested.has(id)), []); });
