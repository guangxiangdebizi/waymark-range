import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MODULE } from '../../tools/wasm-module.mjs';

test('the module in timing.js is the one that the tool makes, and it calculates', async () => {
  assert.equal(/const MODULE = '([^']+)'/.exec(readFileSync(new URL('../../public/fp/timing.js', import.meta.url), 'utf8'))[1], MODULE);
  const { instance: { exports: e } } = await WebAssembly.instantiate(Buffer.from(MODULE, 'base64'));
  let x = 0; for (let n = 1000; n; n--) x = Math.imul(x, 1103515245) + 12345 ^ x >>> 7;
  let y = 0; for (let n = 1000; n; n--) y = Math.sqrt(y * 1.0000001 + 1) / 1.5;
  assert.equal(e.ints(1000), x | 0); assert.equal(e.floats(1000), y); assert.equal(e.memory(100), 0);
});
