import { spawn, spawnSync } from 'node:child_process';
import { createWriteStream, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

export const merge = (a, b) => { const out = { ...a }; for (const [k, v] of Object.entries(b ?? {})) out[k] = v && typeof v === 'object' && !Array.isArray(v) && out[k] && typeof out[k] === 'object' ? merge(out[k], v) : v; return out; };
export const freePort = () => new Promise((done, fail) => { const s = createServer().once('error', fail); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => done(port)); }); });

/** A Waymark of the round's own, on folders of its own, from a release or a built checkout. The instances of this computer are not touched. */
export class Waymark {
  constructor(release, folder, settings = {}, { clock = false } = {}) { this.release = release; this.folder = folder; this.settings = settings; this.clock = clock; this.shift = 0; }
  /** The time this Waymark sees from now on (src/clock.mjs); it goes on from there as time does. */
  setTime(at) { this.shift = at - Date.now(); mkdirSync(this.folder, { recursive: true }); writeFileSync(join(this.folder, 'clock'), `${this.shift}\n`); }
  get time() { return Date.now() + this.shift; }
  async start() {
    if (!existsSync(join(this.release, 'dist', 'index.js'))) throw new Error(`No built Waymark in ${this.release}`);
    this.port ??= await freePort(); const data = join(this.folder, 'data'); mkdirSync(data, { recursive: true });
    const config = merge({ settingsFile: join(data, 'settings.json'), server: { host: '127.0.0.1', port: this.port }, network: { checkEgress: false }, browser: { headless: true, openHomeOnStartup: false, userDataDir: join(data, 'profile'), allowPageScripts: true }, audit: { directory: join(data, 'audit') }, downloads: { directory: join(data, 'downloads') }, taskDirectory: join(data, 'tasks') }, this.settings);
    writeFileSync(join(this.folder, 'config.json'), JSON.stringify(config, null, 1));
    const env = { ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^WAYMARK_/i.test(k))), WAYMARK_CONFIG: join(this.folder, 'config.json'), WAYMARK_PORT: String(this.port), WAYMARK_KEY_BACKEND: 'file', WAYMARK_HOME: join(this.folder, 'home'), ...(this.clock ? { RANGE_CLOCK: join(this.folder, 'clock') } : {}) };
    this.log = createWriteStream(join(this.folder, 'server.log'), { flags: 'a' }); await new Promise(done => this.log.once('open', done));
    this.child = spawn(process.execPath, [...['names', ...(this.clock ? ['clock'] : [])].flatMap(name => ['--import', new URL(`./${name}.mjs`, import.meta.url).href]), 'dist/index.js'], { cwd: this.release, env, stdio: ['ignore', this.log, this.log], windowsHide: true });
    this.url = `http://127.0.0.1:${this.port}`;
    for (const end = Date.now() + 120_000; Date.now() < end; await sleep(200)) {
      if (this.child.exitCode !== null) break;
      const health = await fetch(`${this.url}/health`, { signal: AbortSignal.timeout(3000) }).then(r => r.json()).catch(() => null);
      if (health?.version) { this.version = health.version; return this; }
    }
    await this.kill(); throw new Error(`Waymark did not start: ${readFileSync(join(this.folder, 'server.log'), 'utf8').slice(-600)}`);
  }
  /** Its whole process tree at once, as a crash or a power cut would. */
  async kill() {
    if (this.child && this.child.exitCode === null) { const gone = new Promise(done => this.child.once('exit', done)); if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(this.child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }); else this.child.kill('SIGKILL'); await Promise.race([gone, sleep(10_000)]); }
    this.log?.end();
  }
  async close({ keep = false } = {}) { await this.kill(); if (!keep) for (let i = 0; i < 10; i++) { try { rmSync(this.folder, { recursive: true, force: true }); break; } catch { await sleep(500); } } }
  api(path, init = {}) { return fetch(this.url + path, { ...init, headers: { 'content-type': 'application/json', ...init.headers } }).then(async r => { const text = await r.text(); let value; try { value = JSON.parse(text); } catch { value = text; } if (!r.ok) throw Object.assign(new Error(`${path}: ${r.status} ${text.slice(0, 300)}`), { status: r.status, value }); return value; }); }
}

/** An agent as an AI client is one: a connection of its own, the MCP tools, and nothing else. Counts what it sends and what a model would have to read. */
export class Agent {
  constructor(url, name = 'work-range', query = '') { this.url = url; this.query = query; this.name = name; this.next = 0; this.used = { calls: 0, sent: 0, received: 0, byTool: {} }; }
  async rpc(method, params, { notify = false, timeoutMs = 180_000 } = {}) {
    const body = JSON.stringify({ jsonrpc: '2.0', method, params, ...(notify ? {} : { id: ++this.next }) });
    const res = await fetch(`${this.url}/mcp${this.query}`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...(this.session ? { 'mcp-session-id': this.session } : {}) }, body, signal: AbortSignal.timeout(timeoutMs) });
    this.session = res.headers.get('mcp-session-id') ?? this.session;
    const text = await res.text(); if (notify) return null;
    const reply = JSON.parse(text.trimStart().startsWith('{') ? text : text.split('\n').filter(l => l.startsWith('data:')).at(-1)?.slice(5) ?? '{}');
    if (reply.error) throw Object.assign(new Error(`${method}: ${reply.error.message}`), { code: reply.error.code });
    return reply.result;
  }
  async connect() { await this.rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: this.name, version: '0.5.0' } }); await this.rpc('notifications/initialized', {}, { notify: true }); return this; }
  /** The answer as an object. A refusal is thrown, with the answer in `.value`, and so is an act that says it did not do what was wanted; `may: true` returns it instead. */
  async tool(name, args = {}, { may = false, timeoutMs } = {}) {
    const result = await this.rpc('tools/call', { name, arguments: args }, { timeoutMs }), text = result.content.map(c => c.text ?? '').join('\n');
    this.used.calls++; this.used.sent += JSON.stringify(args).length; this.used.received += text.length; this.used.byTool[name] = (this.used.byTool[name] ?? 0) + 1;
    const body = /^\[UNTRUSTED[^\n]*\]\n([\s\S]*)\n\[END_UNTRUSTED/.exec(text)?.[1] ?? text; let value; try { value = JSON.parse(body); } catch { try { value = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)); } catch { value = { text }; } }
    if (!may && (result.isError || value.ok === false || value.outcome === 'failed')) throw Object.assign(new Error(`${name} ${JSON.stringify(args).slice(0, 200)}: ${text.slice(0, 500)}`), { value });
    return value;
  }
}
