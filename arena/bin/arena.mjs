#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { isIP } from 'node:net';
import { loadConfig } from '../src/server/config.mjs';
import { Store, readLines } from '../src/server/store.mjs';
import { buildInvite, expired, inviteLinks } from '../src/server/invites.mjs';
import { exportAll } from '../src/server/export.mjs';
import { progress } from '../src/server/progress.mjs';
import { summarize } from '../src/server/summary.mjs';

const HELP = `arena <command>

  serve                                   run the site (settings: environment variables, see README.md)
  cert    [--host localhost]              make a self-signed certificate for testing
  invite  --type human|agent [options]    register who will operate and print the link
          --participant p_x|new --tool plain-chrome|waymark|opendive|plain-chrome-cdp|other --tool-version 0.40.2
          --config '{"persona":true}' --device desktop|phone|tablet --run r_x --seed text --tasks form,read
          --reps 1 --max-sessions 1 --expires-days 14 --note "test network" --count 1
          --machine m_demo   the computer it runs on (always give it for agents and for a person on the same computer)
          --entry direct|auto|proxied   which entry to use (agents: direct; people: auto)
          --shared          one link for many people; each browser becomes a participant of its own
  progress [--run r_x] [--json]           how many groups each kind has and how many are missing
  redact                                  take full addresses out of data written by 0.2.1 and older (safe to repeat)
  list                                    invites and sessions
  revoke  --invite i_x                    make a link useless; collected data stays
  export  [--out dir] [--run r_x]         write sessions.jsonl, fingerprints.jsonl, events.jsonl (and extra/)
  validate --dir path                     check exported files against the data contract
  delete  --participant p_x --yes         delete everything of a participant, exports on this machine included
  purge   [--days 90]                     delete sessions older than the retention time
  report  --session s_x                   what was collected, and what differs between page, iframe and worker
`;

const [command, ...rest] = process.argv.slice(2);
const strings = ['machine', 'host', 'type', 'participant', 'tool', 'tool-version', 'config', 'device', 'run', 'seed', 'tasks', 'reps', 'max-sessions', 'expires-days', 'note', 'count', 'invite', 'out', 'dir', 'days', 'session', 'entry'];
const die = text => { console.error(text); process.exit(1); };

async function main() {
  if (!command || command === 'help' || command === '--help') { console.log(HELP); return; }
  const { values: o } = parseArgs({ args: rest, options: { ...Object.fromEntries(strings.map(s => [s, { type: 'string' }])), yes: { type: 'boolean' }, shared: { type: 'boolean' }, json: { type: 'boolean' } } });
  const config = loadConfig();
  if (command === 'serve') {
    const { ArenaApp } = await import('../src/server/app.mjs');
    const app = await new ArenaApp(config).start();
    for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => app.stop().then(() => process.exit(0)));
    process.on('SIGHUP', () => app.reloadCertificate());
    return;
  }
  if (command === 'cert') {
    const host = o.host ?? 'localhost';
    mkdirSync(dirname(config.certFile), { recursive: true, mode: 0o700 });
    if (existsSync(config.certFile)) die(`${config.certFile} exists already; remove it first`);
    const names = [...new Set([host, 'localhost'])].map(h => (isIP(h) ? `IP:${h}` : `DNS:${h}`)).concat('IP:127.0.0.1');
    execFileSync('openssl', ['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:P-256', '-nodes', '-days', '365', '-subj', `/CN=${host}`, '-addext', `subjectAltName=${names.join(',')}`, '-keyout', config.keyFile, '-out', config.certFile], { stdio: 'ignore' });
    chmodSync(config.keyFile, 0o600);
    console.log(`self-signed certificate for ${names.join(', ')}: ${config.certFile}`);
    return;
  }
  if (command === 'validate') { const { validate } = await import('../src/server/validate.mjs'); const r = await validate(resolve(o.dir ?? die('--dir is required'))); console.log(JSON.stringify(r, null, 1)); if (!r.ok) process.exitCode = 1; return; }
  const store = await new Store(config.dataDir).init();
  switch (command) {
    case 'invite': {
      const count = Number(o.count ?? 1);
      if (!Number.isInteger(count) || count < 1 || count > 200) die('--count must be from 1 to 200');
      if (count > 1 && o.participant && o.participant !== 'new') die('--count needs --participant new');
      for (let i = 0; i < count; i++) {
        const { token, invite } = await store.addInvite(buildInvite(o));
        console.log(JSON.stringify({ ...inviteLinks(config.entries, token, invite.entry), invite_id: invite.invite_id, participant_id: invite.participant_id, run_id: invite.run_id, actor: invite.actor, tasks: invite.tasks, expires_at: invite.expires_at }));
      }
      return;
    }
    case 'list': {
      const sessions = await store.listSessions();
      for (const { row } of await store.listInvites()) console.log(['invite', row.invite_id, row.participant_id, row.run_id, `${row.actor.type}/${row.actor.tool}`, `${sessions.filter(s => s.invite_id === row.invite_id).length}/${row.max_sessions} used`, expired(row) ? 'expired' : `until ${row.expires_at.slice(0, 10)}`].join('\t'));
      for (const s of sessions) console.log(['session', s.session_id, s.participant_id, s.run_id, `${s.actor.type}/${s.actor.tool}`, s.device_class, s.started_at, `${(s.done ?? []).length}/${s.tasks.length * s.reps} tasks`].join('\t'));
      return;
    }
    case 'progress': {
      const kinds = progress((await store.listSessions()).filter(s => !o.run || s.run_id === o.run));
      if (o.json) { console.log(JSON.stringify(kinds, null, 1)); return; }
      for (const k of kinds) console.log([k.missing ? `missing ${k.missing}` : 'enough', `${k.groups}/${k.needed}`, k.kind, k.device_class, `${k.complete} of ${k.sessions} sessions finished`, `${k.direct} direct`, `${k.machines} computers`, ...(k.excluded ? [`${k.excluded} with automation traces left out`] : [])].join('\t'));
      return;
    }
    case 'redact': { const r = await store.redactConnections(); console.log(JSON.stringify(r)); if (r.missing.length) console.error('These exports have been moved or deleted; clean any copies by hand:\n' + r.missing.join('\n')); return; }
    case 'revoke': { if (!o.invite) die('--invite is required'); const n = await store.removeInvites(r => r.invite_id === o.invite); if (!n) die('no such invite'); console.log('revoked'); return; }
    case 'export': {
      const out = resolve(o.out ?? join(store.dir, 'exports', new Date().toISOString().replace(/[:.]/g, '-')));
      console.log(JSON.stringify({ out, ...(await exportAll(store, out, { run: o.run })) }, null, 1));
      return;
    }
    case 'delete': {
      if (!o.participant) die('--participant is required');
      const n = (await store.listSessions()).filter(s => s.participant_id === o.participant).length;
      if (!o.yes) die(`this deletes ${n} sessions of ${o.participant}, their exports on this machine and the invites; add --yes to do it`);
      const done = await store.deleteParticipant(o.participant, 'operator');
      console.log(JSON.stringify(done));
      if (done.exports.missing.length) console.error('These exports have been moved or deleted; check any copies by hand:\n' + done.exports.missing.join('\n'));
      return;
    }
    case 'purge': { const days = o.days === undefined ? config.retentionDays : Number(o.days); if (!Number.isInteger(days) || days < 1) die('--days must be a whole number from 1'); console.log(JSON.stringify(await store.purgeOlderThan(days))); return; }
    case 'report': {
      const row = (await store.listSessions()).find(s => s.session_id === o.session);
      if (!row) die('no such session');
      const s = await summarize(store, row.session_id);
      console.log(`${row.session_id}  ${row.actor.type}/${row.actor.tool}  ${row.device_class}\n${s.items} observations of ${s.distinct} features in ${s.contexts.join(', ')}; ${s.eventTotal} events ${JSON.stringify(s.events)}`);
      for await (const t of readLines(join(store.sessions, row.session_id, 'tasks.jsonl'))) console.log(`task ${t.task_id}: ${t.ok ? 'right' : 'wrong'}, ${Math.round((t.ended_ms - t.started_ms) / 100) / 10} s`);
      for (const g of s.groups) for (const r of g.rows) if (r.mismatch) console.log(`differs  ${r.name}\n${r.values.map(v => `    ${v.where.join(',')}: ${JSON.stringify(v.value).slice(0, 200)}`).join('\n')}`);
      return;
    }
    default: die(HELP);
  }
}
main().catch(err => die(err.message));
