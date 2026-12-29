import test from 'node:test';
import assert from 'node:assert/strict';
import { LANGS } from '../src/words.mjs';

const holes = text => [...text.matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort().join();
test('both languages have the same texts with the same holes, each in its own script', () => {
  assert.deepEqual(Object.keys(LANGS.en).sort(), Object.keys(LANGS.zh).sort());
  for (const [key, text] of Object.entries(LANGS.en)) { assert.equal(holes(text), holes(LANGS.zh[key]), key); if (key !== 'page.otherLanguage') { assert.doesNotMatch(text, /\p{Script=Han}/u, key); assert.match(LANGS.zh[key], /\p{Script=Han}|^[\d\W]+$/u, key); } }
});
