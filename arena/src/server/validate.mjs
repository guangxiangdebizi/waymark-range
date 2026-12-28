// Checks exported files against CONTRACT.md. Used by the tests and by `arena validate`; the analysis side can use it too.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { readLines } from './store.mjs';
import { CATEGORIES, CONTEXTS, EVENT_TYPES } from './ingest.mjs';
import { TOOLS } from './invites.mjs';

const KEY_CLASSES = ['letter', 'digit', 'space', 'backspace', 'enter', 'modifier', 'nav', 'other'];
const isNumber = v => typeof v === 'number' && Number.isFinite(v);
const FULL_IP = /(?<![\d.])(?:\d{1,3}\.){3}[1-9]\d{0,2}(?![\d./])/;

export async function validate(dir) {
  const problems = [], count = { sessions: 0, fingerprints: 0, events: 0 }, ids = new Set(), lastSeq = new Map();
  const say = (file, line, text) => { if (problems.length < 50) problems.push(`${file}:${line} ${text}`); };
  async function each(name, check) {
    const file = join(dir, `${name}.jsonl`);
    if (!existsSync(file)) { say(`${name}.jsonl`, 0, 'missing'); return; }
    for await (const row of readLines(file)) { count[name]++; const bad = check(row); if (bad) say(`${name}.jsonl`, count[name], bad); }
  }
  await each('sessions', s => {
    ids.add(s.session_id);
    if (!/^s_/.test(s.session_id) || !/^r_/.test(s.run_id) || !/^p_/.test(s.participant_id)) return 'bad id';
    if (new Date(s.started_at).toISOString() !== s.started_at) return 'started_at is not ISO-8601';
    if (typeof s.consent_version !== 'string' || typeof s.network_note !== 'string') return 'consent_version or network_note missing';
    if (!['human', 'agent'].includes(s.actor?.type) || !TOOLS.includes(s.actor.tool) || typeof s.actor.tool_version !== 'string' || typeof s.actor.config !== 'object') return 'bad actor';
    if (!['desktop', 'phone', 'tablet'].includes(s.device_class)) return 'bad device_class';
    if ('secret_hash' in s) return 'holds a secret';
    return null;
  });
  await each('fingerprints', f => {
    if (!ids.has(f.session_id)) return 'unknown session';
    if (!['http', 'tls', 'js'].includes(f.source) || !CATEGORIES.has(f.category) || !CONTEXTS.has(f.context)) return `bad source, category or context: ${f.source}/${f.category}/${f.context}`;
    if (typeof f.name !== 'string' || !('value' in f) || !isNumber(f.t_ms)) return 'name, value or t_ms missing';
    if (/^(ip\.|webrtc\.)/.test(f.name) && FULL_IP.test(JSON.stringify(f.value))) return 'full IP address';
    return null;
  });
  await each('events', e => {
    if (!ids.has(e.session_id)) return 'unknown session';
    if (!EVENT_TYPES.has(e.type)) return `event type not in the contract: ${e.type}`;
    if (typeof e.page !== 'string' || !Number.isInteger(e.seq) || !isNumber(e.t_ms) || typeof e.trusted !== 'boolean' || typeof e.data !== 'object') return 'field missing';
    if (!(e.task_id === null || /^t_/.test(e.task_id))) return 'bad task_id';
    if (e.type === 'mousemove' && !Number.isInteger(e.data.coalesced)) return 'mousemove without coalesced';
    if (/^key/.test(e.type) && !KEY_CLASSES.includes(e.data.key_class)) return 'bad key_class';
    if ('key' in e.data || 'code' in e.data || 'text' in e.data) return 'holds typed content';
    if (e.seq <= (lastSeq.get(e.session_id) ?? 0)) return 'seq does not rise';
    lastSeq.set(e.session_id, e.seq);
    return null;
  });
  return { ok: problems.length === 0, count, problems };
}
