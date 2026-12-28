// What the server accepts from a page. Everything is checked against closed lists, so that a changed or hostile client
// cannot put typed text, unknown fields or a made-up identity into the data.
import { createHash } from 'node:crypto';
import { redactIpsDeep } from './ip.mjs';
// The same files that the page runs: one list of what is left out, one way to write columns.
import '../../public/fp/exclusions.js';
import '../../public/fp/columns.js';

export const CATEGORIES = new Set(['navigator', 'screen', 'webgl', 'webgpu', 'canvas', 'audio', 'fonts', 'timezone', 'permissions', 'media', 'webrtc', 'storage', 'automation', 'headers', 'tls', 'other']);
export const CONTEXTS = new Set(['main', 'iframe', 'worker', 'serviceworker']);
/** The event types of the contract: these go to events.jsonl. */
export const EVENT_TYPES = new Set(['mousemove', 'mousedown', 'mouseup', 'click', 'dblclick', 'contextmenu', 'keydown', 'keyup', 'beforeinput', 'input', 'compositionstart', 'compositionend', 'paste', 'wheel', 'scroll', 'touchstart', 'touchmove', 'touchend', 'pointerdown', 'pointerup', 'focus', 'blur', 'visibilitychange', 'resize']);
/** Ours, not in the contract: these go to extra/events_ext.jsonl. */
export const EXT_TYPES = new Set(['page', 'reveal', 'step', 'section', 'change', 'copy', 'cut', 'selectionchange', 'scrollend', 'touchcancel', 'pointercancel', 'dragstart', 'motion', 'frames', 'injected', 'pagehide', 'result']);
const KEY_CLASSES = new Set(['letter', 'digit', 'space', 'backspace', 'enter', 'modifier', 'nav', 'other']);

const NUMBER = new Set(['x', 'y', 'movementX', 'movementY', 'screenX', 'screenY', 'offsetX', 'offsetY', 'button', 'buttons', 'detail', 'pressure', 'width', 'height', 'tiltX', 'tiltY', 'twist',
  'coalesced', 'deltaX', 'deltaY', 'deltaMode', 'wheelDeltaY', 'scrollX', 'scrollY', 'touch_id', 'touches', 'radiusX', 'radiusY', 'rotationAngle', 'press_id', 'location', 'modifiers', 'inserted_length', 'value_length', 'since_reveal_ms',
  'lag_ms', 'page_x', 'page_y', 'ratio', 'n', 'median_ms', 'p95_ms', 'max_ms', 'mean', 'std', 'rot_mean', 'rot_std', 'index', 'selection_length', 'attempt', 'value', 'z_index', 'time_origin_ms', 'activation_ms', 'inner_w', 'inner_h']);
const BOOL = new Set(['repeat', 'ime', 'cancelable', 'synthetic_touch', 'has_code', 'has_key', 'ok', 'has_focus', 'primary', 'active', 'was_discarded']);
const WORD = new Set(['pointerType', 'key_class', 'target', 'related', 'inputType', 'state', 'name', 'step', 'section', 'tag', 'node_id', 'attribute', 'position', 'navigation', 'protocol', 'input_kind', 'caller']);
const TOKEN = /^[\w#.:>()\-+ /*[\]=]{0,160}$/;

const finite = v => typeof v === 'number' && Number.isFinite(v);
const round = (v, digits) => { const f = 10 ** digits; return Math.round(v * f) / f; };

function cleanData(data) {
  const out = {};
  for (const [k, v] of Object.entries(data ?? {})) {
    if (NUMBER.has(k)) { if (finite(v)) out[k] = round(v, 4); }
    else if (BOOL.has(k)) { if (typeof v === 'boolean') out[k] = v; }
    else if (k === 'key_class') { if (KEY_CLASSES.has(v)) out[k] = v; }
    else if (WORD.has(k)) { if (typeof v === 'string' && TOKEN.test(v)) out[k] = v; }
    // Every sample the browser merged into one mousemove or touchmove: [x, y, ms before the event].
    else if (k === 'points') { if (Array.isArray(v)) out[k] = v.slice(0, 64).filter(p => Array.isArray(p) && p.length === 3 && p.every(finite)).map(p => p.map(n => round(n, 3))); }
  }
  return out;
}

export function cleanEvents(body) {
  const events = [], ext = [];
  const pageLoad = /^[0-9a-f]{8}$/.test(body?.page_load) ? body.page_load : null, page = /^\/[\w/-]{0,60}$/.test(body?.page) ? body.page : null;
  const task = /^t_[\w-]{1,60}$/.test(body?.task_id ?? '') ? body.task_id : null;
  if (!pageLoad || !page || !Array.isArray(body.events) || body.events.length > 3000) throw Object.assign(new Error('bad event batch'), { status: 400 });
  let rejected = 0;
  for (const e of body.events) {
    const known = EVENT_TYPES.has(e?.type), extra = EXT_TYPES.has(e?.type);
    if ((!known && !extra) || !finite(e.t_ms) || !Number.isInteger(e.seq)) { rejected++; continue; }
    (known ? events : ext).push({ task_id: task, page, seq: e.seq, t_ms: round(e.t_ms, 2), type: e.type, trusted: e.trusted === true, data: cleanData(e.data), page_load: pageLoad });
  }
  return { events, ext, rejected };
}

const { ArenaRules: RULES, ArenaColumns: COLUMNS } = globalThis;
/** Fields that are left out because they can hold typed text: refused by name, whatever interface the page says they are of. */
const TYPED = new Set(['key', 'code', 'keyCode', 'charCode', 'which', 'data', 'newValue', 'oldValue', 'formData', 'text', 'value', 'state', 'info']);
const STEP = '(?:#[\\w-]{1,80}|[a-z][a-z0-9-]{0,40}:nth-child\\(\\d{1,4}\\)|body|html)', NODE_PATH = new RegExp(`^(?:window|document|other|${STEP}(?:>${STEP}){0,6})$`);
/** Our own words beside the fields of the browser. */
const OWN_WORD = /^[a-z][a-z0-9-]{0,24}$/; // names that fp/timing.js and fp/watch.js give
const MEMBER = /^[\w$@.()[\] -]{1,120}$/; // of an interface or of window, never a value
const DERIVED = { key_class: v => KEY_CLASSES.has(v), caller: v => /^[a-z]{1,20}$/.test(v), work: v => OWN_WORD.test(v), part: v => OWN_WORD.test(v), why: v => OWN_WORD.test(v), was: v => OWN_WORD.test(v), is: v => OWN_WORD.test(v), member: v => MEMBER.test(v) };
const TABLE_ROWS = 4000, COLUMNS_MAX = 200;

/** Whether a value may stand in this column: numbers and yes or no always, text only where it cannot be typed text. */
function fits(column, v) {
  if (v === null || typeof v === 'boolean') return true;
  if (typeof v === 'number') return Number.isFinite(v);
  if (typeof v !== 'string') return false;
  if (DERIVED[column]) return DERIVED[column](v);
  if (column.endsWith('@')) return NODE_PATH.test(v);
  return RULES.WORDS.has(column.split('.').at(-1)) && /^[\w.+-]{0,80}$/.test(v);
}
/** Batches of raw events in columns (public/raw.js). Columns that do not fit are dropped, the rest of the table stays. */
export function cleanStream(body) {
  const pageLoad = /^[0-9a-f]{8}$/.test(body?.page_load) ? body.page_load : null, page = /^\/[\w/-]{0,60}$/.test(body?.page) ? body.page : null, task = /^t_[\w-]{1,60}$/.test(body?.task_id ?? '') ? body.task_id : null;
  if (!pageLoad || !page || !Number.isInteger(body.batch) || !Array.isArray(body.tables) || body.tables.length > 500) throw Object.assign(new Error('bad stream'), { status: 400 });
  const out = [];
  for (const t of body.tables) {
    if (!/^[A-Za-z]{2,40}(\/[a-z]{1,40})?$/.test(t?.type ?? '') || !/^\w{1,60}$/.test(t.interface) || !/^[\w.():\- ]{1,120}$/.test(t.on) || !Number.isInteger(t.n) || t.n < 1 || t.n > TABLE_ROWS || !t.cols || typeof t.cols !== 'object') continue;
    let cols; try { cols = COLUMNS.decode(t.cols, t.n, COLUMNS_MAX); } catch { continue; }
    const kept = Object.fromEntries(Object.entries(cols).filter(([k, list]) => /^(#|[\w.]{1,80}@?)$/.test(k) && !k.split('.').some((part, i, all) => TYPED.has(part) && all[i + 1] !== 'length') && list.every(v => fits(k, v))));
    if (Object.keys(kept).length) out.push({ task_id: task, page, page_load: pageLoad, batch: body.batch, type: t.type, interface: t.interface, on: t.on, n: t.n, cols: COLUMNS.encode(kept) });
  }
  return out;
}

const VALUE_MAX = 32 * 1024;
export function cleanValue(value) {
  const safe = redactIpsDeep(value === undefined ? null : value), text = JSON.stringify(safe);
  if (text.length <= VALUE_MAX) return safe;
  return { truncated: true, length: text.length, sha256: createHash('sha256').update(text).digest('hex'), head: text.slice(0, 1000) };
}

export function cleanFingerprints(body) {
  if (!Array.isArray(body?.items) || body.items.length > 5000) throw Object.assign(new Error('bad fingerprint batch'), { status: 400 });
  const out = [];
  for (const i of body.items) {
    if (!CATEGORIES.has(i?.category) || !CONTEXTS.has(i.context) || typeof i.name !== 'string' || !/^[\w.:\- /()]{1,120}$/.test(i.name) || !finite(i.t_ms)) continue;
    // "source" is always "js" here: a page cannot claim to have measured headers or TLS.
    out.push({ source: 'js', category: i.category, name: i.name, value: cleanValue(i.value), context: i.context, t_ms: round(i.t_ms, 1), ...(/^[\w-]{1,24}$/.test(i.realm ?? '') ? { realm: i.realm } : {}), ...(/^[\w-]{1,24}$/.test(i.phase ?? '') ? { phase: i.phase } : {}) });
  }
  return out;
}

/** What kind of request it was, in the browser's own words. */
export function requestLabel(req) {
  const label = `${req.method} ${req.headers['sec-fetch-dest'] ?? 'none'}/${req.headers['sec-fetch-mode'] ?? 'none'}`, kind = /^\/c\/probe\/([a-z]{1,12})$/.exec(req.path ?? '')?.[1];
  return kind ? `${label} ${kind}` : label;
}

const PATHS = /^\/(s\/|c\/|tasks\/|(start|mine|mine\/data|withdraw|progress|frame|enter|entry|ping|sw\.js|favicon\.ico)$|$)/;
/** One line for every request, in the order they came: when, on which connection, and in which order it named its headers. */
export function requestRow(req, context, realm, known) {
  const names = []; for (let i = 0; i < req.rawHeaders.length; i += 2) names.push(req.rawHeaders[i]);
  const order = createHash('sha256').update(names.join('\n')).digest('hex').slice(0, 12), first = !known.has(order), of = req.priority(), ms = v => Math.round(v * 1000) / 1000;
  known.add(order);
  return { connection: req.conn.id, n: req.conn.requests, stream: of?.id ?? null, since_accept_ms: ms(req.at - req.conn.acceptedAt), since_last_ms: req.conn.lastAt === undefined ? null : ms(req.at - req.conn.lastAt), version: req.version, request: requestLabel(req), context, ...(realm ? { realm } : {}), path: PATHS.test(req.path) ? req.path : 'other', body_bytes: Number(req.headers['content-length']) || 0, order, ...(first ? { names } : {}) };
}

/** Header observations of one request; cookies, tokens and full addresses are taken out. */
export function headerObservations(req, context) {
  const names = [], out = [];
  for (let i = 0; i < req.rawHeaders.length; i += 2) names.push(req.rawHeaders[i]);
  const request = requestLabel(req);
  out.push({ category: 'headers', name: 'headers.order', value: names, request });
  for (const name of new Set(names.map(n => n.toLowerCase()))) {
    if (name.startsWith(':') || name === 'content-length' || name === 'sec-websocket-key') continue;
    let value = req.headers[name];
    if (name === 'cookie') value = { cookies: String(value).split(';').filter(c => !c.trim().startsWith('arena-mark=')).length }; // the mark of public/fp/marks.js is counted there
    else if (name === 'referer' || name === 'origin') value = String(value).replace(/\/([ik])\/[^/?#]+/, '/$1/[token]').replace(/[?#].*$/, '');
    else value = cleanValue(value);
    out.push({ category: 'headers', name: `headers.${name}`, value, request });
  }
  out.push({ category: 'headers', name: 'http.version', value: req.version, request });
  return out.map(o => ({ source: 'http', ...o, context }));
}

export function contextOf(req) {
  const asked = req.query.get('ctx');
  if (req.path === '/c/echo' && CONTEXTS.has(asked)) return asked;
  switch (req.headers['sec-fetch-dest']) {
    case 'iframe': case 'frame': return 'iframe';
    case 'worker': case 'sharedworker': return 'worker';
    case 'serviceworker': return 'serviceworker';
  }
  // What a worker or a frame asks for in turn names it as the page it comes from.
  const from = /^https:\/\/[^/]+(\/[^?#]*)/.exec(String(req.headers.referer ?? ''))?.[1] ?? '';
  return from.endsWith('/s/fp/worker.js') ? 'worker' : from === '/sw.js' ? 'serviceworker' : /(^|\/)frame$/.test(from) ? 'iframe' : 'main';
}
