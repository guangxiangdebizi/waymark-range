// How many independent groups there are of each kind, and how many are missing before anything may be concluded.
//
// A kind is who operated (tool, version, settings; for an arm of a round its name) on what class of device. For people
// one person counts once, however often they take part. For agents every finished session counts, and the number of
// computers stands beside it, because twenty runs on one computer say little about others.
import { MIN_GROUPS } from './config.mjs';

/**
 * Traces of automation in what a page reported, by name. They only serve to keep a control group clean: a person's session
 * in a browser under a debugging client is no baseline. They are not a detector, and an agent is never judged by them.
 */
export function automationTraces(rows) {
  const out = new Set();
  for (const { name, value, context } of rows) {
    if (name === 'navigator.webdriver' && value === true) out.add('webdriver');
    else if (name === 'automation.webdriver' && value?.value === true) out.add('webdriver');
    else if (name === 'automation.inspector' && context === 'main' && value?.prepare_stack_trace > 0) out.add('devtools_client');
    else if (name === 'automation.globals' && value?.known?.length) out.add('automation_globals');
    else if (name === 'automation.headless_hints' && value?.headless_ua) out.add('headless');
  }
  return [...out].sort();
}

const complete = s => Boolean(s.fingerprint_done) && (s.done ?? []).length >= s.tasks.length * s.reps;
const traces = s => s.automation_traces ?? [];
const HUMAN = 'human/plain-chrome';

export function kindOf(s) {
  const { machine_id: _machine, synthetic: _synthetic, arm, ...config } = s.actor.config ?? {}, { type, tool, tool_version: version } = s.actor;
  if (type === 'human') return `${type}/${tool}`; // people do not choose their version
  return [`${type}/${tool}`, version, arm ?? (Object.keys(config).length ? JSON.stringify(config, Object.keys(config).sort()) : '')].filter(Boolean).join(' ');
}

export function progress(sessions) {
  const kinds = new Map();
  const at = (kind, type, device_class) => { const key = `${kind}|${device_class}`; if (!kinds.has(key)) kinds.set(key, { kind, type, device_class, sessions: 0, complete: 0, excluded: 0, direct: 0, groups: 0, members: new Set(), hosts: new Set() }); return kinds.get(key); };
  // The two baselines are listed even while nobody has taken part: that is when it matters most.
  at(HUMAN, 'human', 'desktop'); at(HUMAN, 'human', 'phone');
  for (const s of sessions) {
    const k = at(kindOf(s), s.actor.type, s.device_class);
    k.sessions++;
    if (!complete(s)) continue;
    k.complete++;
    if (s.entry === 'direct') k.direct++;
    if (s.actor.type === 'human' && traces(s).length) { k.excluded++; continue; }
    k.members.add(s.actor.type === 'human' ? s.participant_id : s.session_id);
    if (s.actor.config?.machine_id) k.hosts.add(s.actor.config.machine_id);
  }
  return [...kinds.values()].map(({ members, hosts, ...k }) => ({ ...k, groups: members.size, machines: hosts.size, needed: MIN_GROUPS, missing: Math.max(0, MIN_GROUPS - members.size) }))
    .sort((a, b) => (a.type === b.type ? (a.kind + a.device_class < b.kind + b.device_class ? -1 : 1) : a.type === 'human' ? -1 : 1));
}

/** Where one session stands: its kind, and what keeps it from being counted. */
export const standing = (sessions, row) => ({ kind: progress(sessions).find(k => k.kind === kindOf(row) && k.device_class === row.device_class), session: { traces: traces(row) } });
