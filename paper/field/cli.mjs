import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { register } from './contract.mjs';
import { analyze } from './analyze.mjs';

function read(path) {
  try { return JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, '')); }
  catch { throw Error('Invalid field study input: file unavailable or not JSON'); }
}

try {
  const { values } = parseArgs({ options: { plan: { type: 'string' }, data: { type: 'string' } } });
  if (!values.plan) throw Error('usage');
  const plan = read(values.plan);
  console.log(JSON.stringify(values.data === undefined ? register(plan) : analyze(plan, read(values.data)), null, 2));
} catch (error) {
  console.error(error.message.startsWith('Invalid field study input:') ? error.message
    : 'Usage: node paper/field/cli.mjs --plan PLAN.json [--data DATA.json]');
  process.exitCode = 1;
}
