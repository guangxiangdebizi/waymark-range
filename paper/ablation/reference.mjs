import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { sha256 } from './design.mjs';

const [source, target] = process.argv.slice(2);
if (!source || !target) throw Error('Use reference.mjs <Waymark source> <new reference file>');
const bytes = readFileSync(join(source, 'benchmarks/ablation/prices/2026-12-20.json'));
const original = JSON.parse(bytes);
if (original.version !== '2026-12-20' || original.models['deepseek-flash']?.provider !== 'deepseek') {
  throw Error('Expected the historical Waymark reference table');
}
const name = 'gpt-5.4-2026-03-05';
const reference = {
  schema: 'wm-ablation-prices/1', version: 'study-standard-text-v1',
  sources: {
    deepseek: { reference: 'Waymark 2026-12-20 historical schedule', sha256: sha256(bytes) },
    openai: { url: 'https://developers.openai.com/api/docs/models/gpt-5.4', name,
      scope: 'Standard text, no regional uplift. Prompt thresholds apply per ledger request. Not a paid invoice.' },
  },
  models: {
    'deepseek-flash': original.models['deepseek-flash'],
    [name]: {
      provider: 'openai', currency: 'USD', dimensions: ['service_tier', 'context_tier'],
      service_tiers: { default: 'standard' },
      context_tiers: [{ name: 'short', max_input_tokens: 272000 }, { name: 'long' }],
      rates: {
        'standard/short': { input_plain: 2.5, input_cache_hit: 0.25, output: 15 },
        'standard/long': { input_plain: 5, input_cache_hit: 0.5, output: 22.5 },
      },
    },
  },
};
writeFileSync(target, JSON.stringify(reference, null, 2) + '\n', { flag: 'wx' });
