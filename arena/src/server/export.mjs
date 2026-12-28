// Writes the three files of the contract, and what the contract has no place for into extra/.
import { createWriteStream } from 'node:fs';
import { copyFile, mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { once } from 'node:events';
import { readLines } from './store.mjs';
import { MIN_GROUPS } from './config.mjs';
import { PARTS } from './parts.mjs';
import { progress } from './progress.mjs';

const OUT = { sessions: 'sessions.jsonl', fingerprints: 'fingerprints.jsonl', events: 'events.jsonl', events_ext: join('extra', 'events_ext.jsonl'), tasks: join('extra', 'tasks.jsonl'), surface: join('extra', 'surface.jsonl'), stream: join('extra', 'stream.jsonl'), requests: join('extra', 'requests.jsonl') };
// Kept on this machine: they open sessions or point to a link.
const PRIVATE = ['secret_hash', 'invite_id', 'fingerprint_done', 'surface_done', 'entered', 'done', 'tasks', 'entry_wanted', 'quic_seen'];

export async function exportAll(store, out, { run } = {}) {
  await mkdir(join(out, 'extra', PARTS), { recursive: true, mode: 0o700 });
  const before = new Set(await readdir(join(out, 'extra', PARTS))), copied = new Set();
  await store.noteExport(out);
  const files = Object.fromEntries(Object.entries(OUT).map(([k, name]) => [k, createWriteStream(join(out, name), { mode: 0o600 })])), rows = Object.fromEntries(Object.keys(OUT).map(k => [k, 0]));
  const write = async (name, row) => { rows[name]++; if (!files[name].write(JSON.stringify(row) + '\n')) await once(files[name], 'drain'); };
  for (const session of await store.listSessions()) {
    if (run && session.run_id !== run) continue;
    const dir = join(store.sessions, session.session_id);
    await write('sessions', Object.fromEntries(Object.entries(session).filter(([k]) => !PRIVATE.includes(k))));
    for (const name of await readdir(join(dir, PARTS)).catch(() => [])) if (name.endsWith('.gz') && !copied.has(name)) { copied.add(name); if (!before.has(name)) await copyFile(join(dir, PARTS, name), join(out, 'extra', PARTS, name)); }
    for (const name of ['fingerprints', 'tasks', 'surface', 'stream', 'requests']) for await (const row of readLines(join(dir, `${name}.jsonl`))) await write(name, row);
    // A page numbers its own events; here they get one number each for the whole session, across both event files.
    const all = [];
    for (const name of ['events', 'events_ext']) for await (const row of readLines(join(dir, `${name}.jsonl`))) all.push([name, row]);
    all.sort((a, b) => a[1].t_ms - b[1].t_ms || (a[1].page_load === b[1].page_load ? a[1].seq - b[1].seq : a[1].page_load < b[1].page_load ? -1 : 1));
    for (const [i, [name, row]] of all.entries()) await write(name, { ...row, seq: i + 1, page_seq: row.seq });
  }
  for (const f of Object.values(files)) { f.end(); await once(f, 'finish'); }
  for (const name of before) if (!copied.has(name)) await rm(join(out, 'extra', PARTS, name), { force: true });
  // How far each kind is from enough groups. The analysis should not conclude anything about a kind that misses some.
  const kinds = progress((await store.listSessions()).filter(s => !run || s.run_id === run));
  await writeFile(join(out, 'extra', 'progress.json'), JSON.stringify({ needed: MIN_GROUPS, kinds }, null, 1), { mode: 0o600 });
  return { rows, short: kinds.filter(k => k.missing).map(k => `${k.kind}: ${k.missing} missing`) };
}
