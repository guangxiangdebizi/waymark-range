// Who is operating is settled here, when the link is made, and never by the page.
import { randomBytes } from 'node:crypto';
import { KINDS } from '../tasks/index.mjs';

export const TOOLS = ['plain-chrome', 'waymark', 'opendive', 'plain-chrome-cdp', 'other'];
const ID = prefix => new RegExp(`^${prefix}_[\\w-]{1,40}$`);
const fail = text => { throw new Error(text); };
const whole = (name, value, min, max) => { const n = Number(value); return Number.isInteger(n) && n >= min && n <= max ? n : fail(`--${name} must be a whole number from ${min} to ${max}`); };

export function buildInvite(o = {}) {
  const type = o.type ?? fail('--type human|agent is required');
  if (!['human', 'agent'].includes(type)) fail('--type must be human or agent');
  const tool = o.tool ?? (type === 'human' ? 'plain-chrome' : fail('--tool is required for an agent'));
  if (!TOOLS.includes(tool)) fail(`--tool must be one of ${TOOLS.join(', ')}`);
  let config = {};
  if (o.config) { try { config = JSON.parse(o.config); } catch { fail('--config must be JSON'); } if (!config || typeof config !== 'object' || Array.isArray(config)) fail('--config must be a JSON object'); }
  // Lets the analyzer keep one computer on one side of a split; it is never a feature.
  if (o.machine !== undefined) { if (!ID('m').test(o.machine)) fail('--machine must look like m_demo'); config = { ...config, machine_id: o.machine }; }
  // One link for many people: each browser that opens it becomes a participant of its own.
  const shared = Boolean(o.shared);
  if (shared && type !== 'human') fail('--shared is for people; every agent run needs a link of its own');
  if (shared && o.participant) fail('--shared gives every person a code of their own; leave --participant out');
  const participant_id = shared ? null : !o.participant || o.participant === 'new' ? `p_${randomBytes(4).toString('hex')}` : o.participant;
  if (!shared && !ID('p').test(participant_id)) fail('--participant must look like p_ab12 (use a code, not a name)');
  const run_id = o.run ?? `r_${new Date().toISOString().slice(0, 10).replaceAll('-', '')}`;
  if (!ID('r').test(run_id)) fail('--run must look like r_pilot1');
  const device = o.device ?? null;
  if (device && !['desktop', 'phone', 'tablet'].includes(device)) fail('--device must be desktop, phone or tablet');
  const tasks = o.tasks ? String(o.tasks).split(',') : KINDS.filter(k => k !== 'gesture' || device === 'phone' || device === 'tablet');
  for (const t of tasks) if (!KINDS.includes(t)) fail(`--tasks: unknown task "${t}" (known: ${KINDS.join(', ')})`);
  const entry = o.entry ?? (type === 'human' ? 'auto' : 'direct');
  if (!['direct', 'auto', 'proxied'].includes(entry)) fail('--entry must be direct, auto or proxied');
  const note = String(o.note ?? '');
  if (note.length > 200) fail('--note is limited to 200 characters');
  return {
    participant_id, run_id, seed: String(o.seed ?? run_id), actor: { type, tool, tool_version: String(o['tool-version'] ?? '').slice(0, 60), config },
    device_class: device, network_note: note, tasks: [...new Set(tasks)], ...(!o.tasks && !device ? { tasks_auto: true } : {}), entry, ...(shared ? { shared: true } : {}), reps: whole('reps', o.reps ?? 1, 1, 10),
    max_sessions: whole('max-sessions', o['max-sessions'] ?? (shared ? 200 : 1), 1, 1000), expires_at: new Date(Date.now() + whole('expires-days', o['expires-days'] ?? 14, 1, 365) * 86_400_000).toISOString()
  };
}

export const expired = (invite, now = Date.now()) => Date.parse(invite.expires_at) <= now;

/**
 * What to hand out. A link opened on one entry finds the other by itself: `url` is where it is meant to begin,
 * `fallback_url` works where that port cannot be reached. For a person the ordinary port comes first, because it always opens;
 * the site then moves them to the direct entry when it can be reached from where they are.
 */
export function inviteLinks(entries, token, wanted) {
  const at = name => entries[name] && `${entries[name].origin}/i/${token}`, direct = at('direct'), proxied = at('proxied');
  if (!direct || !proxied) return { url: direct ?? proxied, entry: direct ? 'direct' : 'proxied' };
  if (wanted === 'proxied') return { url: proxied, entry: wanted };
  return wanted === 'auto' ? { url: proxied, direct_url: direct, entry: wanted } : { url: direct, fallback_url: proxied, entry: wanted };
}
