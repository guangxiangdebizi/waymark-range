// Plays one round: takes invite lines (what "arena invite" prints), one arm after the other so that time of day hits all
// arms alike, and runs the driver that belongs to each. People's invites are left alone.
//   node tools/round.mjs --invites round.jsonl [--mcp http://127.0.0.1:9597/mcp]
import { parseArgs } from 'node:util';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';

const { values: o } = parseArgs({ options: { invites: { type: 'string' }, mcp: { type: 'string', default: 'http://127.0.0.1:9590/mcp' } } });
if (!o.invites) { console.error('--invites is required'); process.exit(1); }
const DRIVERS = {
  'plain-chrome-cdp': ({ url, tasks }) => ['drive-chrome.mjs', '--url', url, ...(tasks?.includes('gesture') ? ['--device', 'phone'] : [])],
  waymark: ({ url }) => ['drive-waymark.mjs', '--url', url, '--mcp', o.mcp]
};
const arms = Map.groupBy(readFileSync(o.invites, 'utf8').split('\n').filter(l => l.startsWith('{')).map(l => JSON.parse(l)).filter(i => DRIVERS[i.actor.tool]), i => i.actor.tool);
let failed = 0;
for (let n = 0; n < Math.max(...[...arms.values()].map(a => a.length)); n++) for (const [tool, list] of arms) {
  if (!list[n]) continue;
  const started = Date.now(), [file, ...args] = DRIVERS[tool](list[n]), r = spawnSync(process.execPath, [join(import.meta.dirname, file), ...args], { encoding: 'utf8', timeout: 600_000, env: { ...process.env, ARENA_E2E_HEADED: '1' } });
  if (r.status !== 0) failed++;
  // The link is a key to the session: it stays out of the log.
  console.log(new Date().toISOString(), tool, n + 1, r.status === 0 ? 'ok' : 'FAILED', `${Math.round((Date.now() - started) / 1000)} s`, r.status === 0 ? '' : (r.stderr || r.stdout || String(r.signal)).replaceAll(/\/i\/[\w-]+/g, '/i/***').slice(-300));
}
console.log(`round over, ${failed} failed`);
