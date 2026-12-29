import { parseArgs } from 'node:util';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const commands = {
  plan: ['design', 'out'],
  verify: ['plan', 'digest'],
  register: ['plan', 'digest', 'routes', 'prices', 'settings', 'out'],
  audit: ['plan', 'digest', 'registration', 'registration-sha', 'snapshot', 'root', 'tables', 'out'],
};
try {
  const command = process.argv[2];
  if (!Object.hasOwn(commands, command)) throw Error('Expected plan, verify, register or audit');
  const keys = ['waymark', 'manifest', ...commands[command]];
  const { values } = parseArgs({ args: process.argv.slice(3), options: Object.fromEntries(keys.map(k => [k, { type: 'string' }])) });
  const args = [fileURLToPath(new URL('./bridge.mjs', import.meta.url)), command];
  for (const key of keys) {
    if (!values[key]) throw Error('Required: ' + keys.map(k => '--' + k).join(' '));
    if (key === 'waymark') continue;
    const digest = ['digest', 'registration-sha', 'root'].includes(key);
    if (digest && !/^[0-9a-f]{64}$/.test(values[key])) throw Error('Invalid digest for --' + key);
    args.push('--' + key, digest ? values[key] : resolve(values[key]));
  }
  // Resolve the same tsx loader and relative imports as the actual benchmark.
  const result = spawnSync(process.execPath, ['--import', 'tsx', ...args], {
    cwd: resolve(values.waymark), stdio: 'inherit', windowsHide: true,
  });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
}
