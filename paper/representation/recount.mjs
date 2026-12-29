import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { key, requireValid, sha, tokenizers } from './input.mjs';

const read = (dir, name) => readFileSync(join(dir, name), 'utf8');

// The operator selects a trusted, already installed checkout. No code is loaded from a measurement.
export async function loadCounter(checkout, specification) {
  const packageDir = join(checkout, 'node_modules', 'js-tiktoken');
  const pkg = JSON.parse(read(packageDir, 'package.json'));
  requireValid(pkg.name === specification.implementation && pkg.version === specification.version
    && specification.specialTokens === 'encoded as ordinary text', 'tokenizer installation differs');
  const { Tiktoken } = await import(pathToFileURL(join(packageDir, 'dist', 'lite.js')).href);
  const encoders = {};
  for (const name of tokenizers) {
    const file = join(packageDir, 'dist', 'ranks', name + '.js');
    requireValid(sha(readFileSync(file)) === specification.ranks[name].sha256, 'tokenizer rank mismatch');
    encoders[name] = new Tiktoken((await import(pathToFileURL(file).href)).default);
  }
  const source = join(checkout, 'benchmarks', 'representation');
  return (run, page, fixture, load) => {
    const folder = join(run.dir, 'raw', page, 'load' + load);
    const cap = JSON.parse(read(folder, 'capture.json'));
    const html = read(join(source, 'fixtures'), fixture);
    const truth = JSON.parse(read(join(source, 'ground_truth'), fixture.replace(/\.html$/, '.json')));
    const hash = sha(html);
    requireValid(hash === run.manifest.fixturesSha256[fixture] && cap.served.length > 0
      && cap.served.every(row => row.sha256 === hash && row.status === 200), 'unmatched served HTML');
    requireValid(truth.page === page && truth.fixture === fixture && cap.l0?.isError === false
      && (cap.reads ?? []).length === truth.reads.length && (cap.reads ?? []).every(r => !r.isError),
    'unmatched capture or read schedule');
    const full = read(folder, 'l0_snapshot.txt');
    const payload = JSON.parse(full.slice(full.indexOf('\n') + 1, full.lastIndexOf('\n[END_UNTRUSTED_PAGE_CONTENT')));
    requireValid(typeof payload.text === 'string', 'snapshot text missing');
    const parts = {
      html_initial: [html], l0_text_field: [payload.text], l0_snapshot: [full],
      l0_plus_reads: [full, ...truth.reads.map((_, i) => read(folder, 'read_' + (i + 1) + '.txt'))],
    };
    const counts = new Map(tokenizers.map(k => [k, new Map()]));
    for (const [view, values] of Object.entries(parts)) {
      const metadata = { parts: values.length, chars: values.reduce((n, v) => n + [...v].length, 0),
        bytes: values.reduce((n, v) => n + Buffer.byteLength(v), 0), sha: sha(values.join('\n')) };
      for (const tok of tokenizers) {
        const measured = run.byCell.get(key(page, load, view, tok));
        const cache = counts.get(tok);
        const tokens = values.reduce((sum, v) => {
          if (!cache.has(v)) cache.set(v, encoders[tok].encode(v, [], []).length);
          return sum + cache.get(v);
        }, 0);
        requireValid(measured.tokens === tokens && Object.keys(metadata).every(k => measured.meta[k] === metadata[k]),
          'recount mismatch: ' + key(page, load, view, tok));
      }
    }
    return Object.keys(parts).length * tokenizers.length;
  };
}
