import { parseArgs } from 'node:util';
import { createServer } from 'node:net';
import { once } from 'node:events';
import { plan } from './protocol.mjs';
import { inspect, verify } from './verify.mjs';

async function main() {
  const [command, ...args] = process.argv.slice(2);
  const options = {
    plan: {}, inspect: { run: { type: 'string' } }, verify: { out: { type: 'string' } },
    collect: { out: { type: 'string' }, source: { type: 'string' }, slot: { type: 'string' }, smoke: { type: 'boolean' } },
  };
  if (!Object.hasOwn(options, command)) throw Error('Use plan, collect, inspect or verify');
  const { values } = parseArgs({ args, options: options[command] });
  if (command === 'plan') return plan;
  if (command === 'inspect' && values.run) return inspect(values.run);
  if (command === 'verify' && values.out) {
    const report = verify(values.out);
    if (!report.complete) process.exitCode = 2;
    return report;
  }
  if (command !== 'collect') throw Error('Provide --run for inspect or --out for verify');
  const { collect } = await import('./collect.mjs');
  const lock = createServer(s => s.end());
  const name = 'waymark-range-long-run';
  lock.listen(process.platform === 'win32' ? '\\\\.\\pipe\\' + name :
    process.platform === 'linux' ? '\0' + name : '/tmp/' + name + '.sock');
  await once(lock, 'listening');
  try {
    const result = await collect(values);
    if (values.smoke ? !result.totals.right || result.totals.failed : !result.creditedHours) process.exitCode = 2;
    return result;
  } finally { lock.close(); }
}

try { console.log(JSON.stringify(await main(), null, 2)); }
catch (error) { console.error(error.message); process.exitCode = 1; }
