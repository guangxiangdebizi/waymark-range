// A readable summary of one session, for /mine and `arena report`. It groups what was read; it does not judge anybody.
import { join } from 'node:path';
import { FILES, readLines } from './store.mjs';
import { readPart } from './parts.mjs';
import '../../public/fp/columns.js';

// Measured anew each time, so a difference says nothing.
const VOLATILE = /timing|_ms$|^navigator\.connection|storage\.estimate|performance|frames|^headers\.|^tls\.|^tcp\.|^quic\.|^http|^ip\.|\.clock|error_stack|js\.global_count|automation\.(focus|inspector)|stack_format/;
// Properties that workers do not have by standard; and answers that a cross-origin frame is meant to get differently.
const ABSENT = '"(absent)"', FRAME_RULES = new Set(['permissions.states']);

export async function summarize(store, sessionId) {
  const dir = join(store.sessions, sessionId), byName = new Map(), events = {}, contexts = new Set();
  let items = 0, eventTotal = 0;
  for await (const row of readLines(join(dir, 'fingerprints.jsonl'))) {
    items++;
    contexts.add(row.context);
    const entry = byName.get(row.name) ?? { name: row.name, category: row.category, values: new Map() };
    byName.set(row.name, entry);
    const key = JSON.stringify(row.value), where = row.realm ?? row.context;
    if (!entry.values.has(key)) entry.values.set(key, { value: row.value, where: new Set() });
    entry.values.get(key).where.add(where);
  }
  for await (const row of readLines(join(dir, 'events.jsonl'))) { events[row.type] = (events[row.type] ?? 0) + 1; eventTotal++; }
  const groups = new Map();
  for (const e of byName.values()) {
    const values = [...e.values.values()].map(v => ({ value: v.value, where: [...v.where] }));
    const compared = values.map(v => ({ ...v, where: v.where.filter(w => !(/worker/.test(w) && JSON.stringify(v.value) === ABSENT) && !(w === 'cross-origin' && FRAME_RULES.has(e.name))) })).filter(v => v.where.length);
    const mismatch = !VOLATILE.test(e.name) && compared.length > 1 && new Set(compared.flatMap(v => v.where)).size > 1;
    const g = groups.get(e.category) ?? { category: e.category, rows: [], mismatches: 0 };
    groups.set(e.category, g);
    g.rows.push({ name: e.name, values, mismatch });
    if (mismatch) g.mismatches++;
  }
  for (const g of groups.values()) g.rows.sort((a, b) => Number(b.mismatch) - Number(a.mismatch) || a.name.localeCompare(b.name));
  return { items, distinct: byName.size, eventTotal, events, contexts: [...contexts], groups: [...groups.values()].sort((a, b) => b.mismatches - a.mismatches) };
}

/** How much raw record there is, for /mine; null when there is none. */
export async function rawSummary(store, sessionId) {
  const dir = join(store.sessions, sessionId), realms = new Set(), parts = new Set(); let events = 0;
  for await (const row of readLines(join(dir, 'surface.jsonl'))) { realms.add(row.realm); for (const h of Object.values(row.parts)) parts.add(h); }
  for await (const row of readLines(join(dir, 'stream.jsonl'))) if (!row.type.includes('/')) events += row.n;
  return realms.size || events ? { realms: realms.size, parts: parts.size, events } : null;
}

/** Everything of one session as one JSON text, for the person it belongs to: what we know of them, readable, nothing left out but the key of the session. */
export async function everything(store, { secret_hash: _secret, ...session }) {
  const dir = join(store.sessions, session.session_id), out = { session };
  for (const name of FILES) { out[name] = []; for await (const { session_id: _id, ...row } of readLines(join(dir, `${name}.jsonl`))) out[name].push(row); }
  out.stream = out.stream.map(({ cols, ...t }) => ({ ...t, columns: ArenaColumns.decode(cols, t.n) }));
  const parts = {}; for (const row of out.surface) for (const h of Object.values(row.parts)) parts[h] ??= await readPart(dir, h).catch(() => null);
  return JSON.stringify({ ...out, parts });
}
