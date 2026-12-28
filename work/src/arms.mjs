import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { Agent, merge, Waymark } from './waymark.mjs';

const chrome = process.env.ARENA_CHROME;
const engine = chrome ? 'ARENA_CHROME' : 'installed Chrome';

/** What a person sets up before such work: the folder files may be uploaded from, and a phone beside the computer. */
const setup = (files, headed) => ({ browser: { headless: !headed, ...(chrome ? { engine: 'chromium', executablePath: chrome } : {}) }, uploads: { allowedRoots: [files] }, profiles: { phone: { cookies: { anonymous: true }, device: { form: 'phone', model: 'Pixel 7', orientation: 'portrait' } } } });
const waymark = (title, query = '') => ({
    title, part: 'waymark',
    async start({ release, folder, files, headed }) { Object.assign(this, { release, files, headed }); mkdirSync(files, { recursive: true }); this.own = await new Waymark(release, join(folder, `waymark${query.replace(/\W/g, '')}`), setup(files, headed)).start(); return { version: this.own.version, engine }; },
    async solve(scenario, run) {
      // A scenario that stops Waymark, sets its clock or changes its settings gets one of its own (`own: { settings, clock }`), started by itself.
      const alone = scenario.own && new Waymark(this.release, join(run.folder, 'waymark'), merge(setup(this.files, this.headed), scenario.own.settings?.(run)), scenario.own), waymark = alone ?? this.own, agents = [];
      const connect = async (name = `range-${run.site.id}`, more = '') => { const asked = [query.slice(1), more].filter(Boolean).join('&'), agent = await new Agent(waymark.url, name, asked && `?${asked}`).connect(); agents.push(agent); return agent; };
      try { if (alone) return await scenario.waymark({ ...run, waymark, connect }); const agent = await connect(); return await scenario.waymark({ ...run, agent, tool: agent.tool.bind(agent), waymark, connect }); }
      finally {
        for (const { used } of agents) { for (const key of ['calls', 'sent', 'received']) run.used[key] = (run.used[key] ?? 0) + used[key]; run.used.byTool ??= {}; for (const [name, n] of Object.entries(used.byTool)) run.used.byTool[name] = (run.used.byTool[name] ?? 0) + n; }
        if (alone) await alone.close(); else await Promise.all(agents.map(agent => agent.tool('tabs', { action: 'close', filter: { task: 'mine' } }, { may: true, timeoutMs: 20_000 }).catch(() => {})));
      }
    },
    async stop() { await this.own?.close(); },
  });
/**
 * Who does the work. An arm has `start` (once a round) and gives `solve` (once a run) the hands the scenario's own part for this arm needs.
 * Without a model, each scenario brings the steps for an arm, written as a good user of that tool would. A scenario without a part for an arm is not run by it.
 */
export const ARMS = {
  waymark: waymark('Waymark, as it comes'),
  /** The connection asks for quick input: no human pauses, for jobs where nobody minds. */
  'waymark-fast': waymark('Waymark, fast pace', '?pace=fast'),
  playwright: {
    title: 'Playwright alone (control)', part: 'playwright',
    async start({ headed }) { const { chromium, devices } = createRequire(new URL('../../arena/package.json', import.meta.url))('playwright-core'); this.phone = devices['Pixel 7']; this.browser = await chromium.launch({ ...(chrome ? { executablePath: chrome } : { channel: 'chrome' }), headless: !headed }); return { version: this.browser.version(), engine }; },
    async solve(scenario, run) {
      const contexts = [], context = async (set = {}) => { const { phone = false, ...more } = set, one = await this.browser.newContext({ acceptDownloads: true, ...(phone ? this.phone : {}), ...more }); contexts.push(one); return one; };
      try { const first = await context({ phone: scenario.phone }); return await scenario.playwright({ ...run, browser: this.browser, newContext: context, context: first, page: await first.newPage() }); } finally { for (const one of contexts) await one.close().catch(() => {}); }
    },
    async stop() { await this.browser?.close(); },
  },
};
