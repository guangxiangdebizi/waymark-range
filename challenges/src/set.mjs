// A frozen set: the same questions for every model, for ever. Questions and key are two files, every file is named in a manifest
// with its digest, and a score is refused when a question no longer comes out of its numbers the way it was frozen.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { FAMILIES, compose } from './families.mjs';
import { rng } from './rng.mjs';

export const sha = data => createHash('sha256').update(data).digest('hex');
export const lines = file => (existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)) : []);

/** Everything a visitor is given, and nothing else: no seed, because the seed is the key. */
export function given(made, ask) {
  const assets = Object.fromEntries(Object.entries(made.assets).map(([name, bytes]) => [name, `${sha(bytes)}.${bytes.subarray(0, 4).toString('latin1') === 'RIFF' ? 'wav' : 'png'}`]));
  return { family: made.family, mode: made.mode, level: made.level, epoch: made.epoch, lang: made.lang, ask, view: made.view, assets };
}
/** What run.mjs or a site with --visits wrote down, one row for each visit: a later line about the same visit takes the place of an earlier one. */
export const visits = folder => [...new Map(lines(join(folder, 'results.jsonl')).map(r => [r.key, r])).values()];
export const digest = item => sha(JSON.stringify([item.family, item.level, item.epoch, item.lang, item.ask, item.view, item.assets]));

/** Reads a set and holds every file against the manifest. */
export function open(folder) {
  const manifest = JSON.parse(readFileSync(join(folder, 'manifest.json'), 'utf8'));
  for (const [name, want] of Object.entries(manifest.files)) if (sha(readFileSync(join(folder, name))) !== want) throw new Error(`${name} is not the file that was frozen`);
  const items = lines(join(folder, 'items.jsonl')), key = new Map(lines(join(folder, 'key.jsonl')).map(k => [k.id, k]));
  if (items.length !== manifest.items || items.some(i => !key.has(i.id))) throw new Error('Questions and key do not belong together');
  return { manifest, items, key };
}

/** One recorded answer against the truth, which is drawn again from the seed and has to give the frozen question. */
export function mark(item, key, answer, ask) {
  const made = compose(item.family, { seed: key.seed, level: item.level, epoch: item.epoch, lang: item.lang });
  if (digest(given(made, ask(made))) !== item.digest) throw new Error(`${item.family} has changed since the set was frozen: check out ${key.made ?? 'the version it was frozen with'}`);
  if (answer === null || answer === undefined) return { right: false, gaveUp: true };
  // Only the answer counts here. How long a visitor takes and how it moves is what run.mjs is for.
  try { const got = FAMILIES.get(item.family).judge(JSON.parse(JSON.stringify(answer)), made.truth, { took: 5000, trace: [], now: made.now ?? Date.UTC(2026, 11, 1), session: 's', id: 'i' }); return { right: got.right === true, form: got.form !== false, off: got.off ?? null }; } catch { return { right: false, form: false }; }
}

/**
 * Mean over kinds, with an interval that draws whole kinds. Questions of one kind stand or fall together, so an interval over
 * single questions would be far too narrow for "how good is it at challenges". `other` gives the interval of the difference.
 */
export function overKinds(rows, other = null, { draws = 4000, seed = 'kinds' } = {}) {
  const mean = list => list.reduce((a, b) => a + b, 0) / list.length, per = new Map();
  for (const [i, r] of rows.entries()) per.set(r.family, [...per.get(r.family) ?? [], Number(r.right) - (other ? Number(other[i].right) : 0)]);
  const kinds = [...per.values()].map(mean), r = rng(seed), all = [];
  for (let d = 0; d < draws; d++) { let sum = 0; for (let k = 0; k < kinds.length; k++) sum += kinds[r.int(0, kinds.length - 1)]; all.push(sum / kinds.length); }
  all.sort((a, b) => a - b); return { mean: mean(kinds), low: all[Math.floor(draws * .025)], high: all[Math.ceil(draws * .975) - 1], kinds: kinds.length };
}
