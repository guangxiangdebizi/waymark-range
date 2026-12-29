// Lets a model with eyes answer: node run.mjs --answers "command:node models/chat.mjs"
//   MODEL_URL   base of an API that speaks OpenAI's chat format, for example http://127.0.0.1:11434/v1
//   MODEL_NAME  the model; MODEL_KEY its key, if it needs one. They stay in the environment and are never written down.
//   MODEL_OPTIONS  more fields for the request as JSON, for example {"temperature":0}; they are written into the log
//   MODEL_LOG   a file for one line a question: tokens, time, what it said
// What is done so that a model fails at the challenge and not at the form of it, the same for all models:
//   Films are sent frame by frame, in order, with the time between two frames: one tall picture would be shrunk until nothing is left of it.
//   Small pictures are enlarged. That adds nothing to them, but models cut a picture into patches of a fixed size.
//   Positions are asked for from 0 to 1000 across and down, which is how most models have learned to point, and turned into pixels here.
//   Turns are asked for in degrees and pictures behind a knob by their number: working out a share of the way is not the challenge.
//   One number for a list of one, a number for its text, tiles said row by row, or a bare value without the word "answer" are taken as what they mean.
// The model gets what a visitor sees: the question and the pictures. Sounds are not sent: it says null and that counts as giving up.
import { appendFileSync } from 'node:fs';
import { request as http } from 'node:http';
import { request as https } from 'node:https';
import { createInterface } from 'node:readline';
import { pathToFileURL } from 'node:url';
import { inflateSync } from 'node:zlib';
import { nearest } from '../src/draw-b.mjs';
import { Picture } from '../src/paint.mjs';

const at = 'A position is [x, y] on the picture named "board": x goes from 0 at its left edge to 1000 at its right edge, y from 0 at its top to 1000 at its bottom.';
const size = v => v.picture ?? v.back ?? { w: 1000, h: 1000 }, there = (v, [x, y]) => [Math.round(x / size(v).w * 1000), Math.round(y / size(v).h * 1000)], back = (v, [x, y]) => [x * size(v).w / 1000, y * size(v).h / 1000];
/** How to say an answer, by mode: the same words for every model, so that a difference is not one of the prompt. */
export const HOW = {
  type: () => 'Answer with the text or number to type, as a string.',
  pick: v => `The ${v.tiles?.length ?? v.board.columns * v.board.rows} cells are numbered from 0, by rows of ${v.columns ?? v.board.columns}. Answer with the list of numbers to choose${v.many ? '' : ', exactly one'}${v.none ? '; the list may be empty' : ''}.`,
  point: v => `Answer with a list of positions to click, in order${v.count ? `, ${v.count} of them` : ''}: [[x, y], ...]. ${at}`,
  slide: v => (v.back ? `A piece moves with a knob, from its start to the end of its way. Its middle goes through ${JSON.stringify([0, .25, .5, .75, 1].map(t => there(v, v.track[Math.round(t * (v.track.length - 1))])))}. ${at} Answer with the position [x, y] where the middle of the piece belongs.` : v.turning ? `The knob turns the picture clockwise, from 0 to ${360 * (v.turning.turns ?? 1)} degrees. Answer with the number of degrees.` : `The knob goes through ${v.frames.frames} pictures, numbered from 0. Answer with the number of the right one.`),
  drag: v => `There are ${v.items.length} things to drag, now at ${JSON.stringify(v.items.map(i => there(v, [i.x, i.y])))}. Answer with where the middle of each belongs, as a list of positions in the same order: [[x, y], ...]. ${at}`,
  swap: v => `The ${v.tiles.length} tiles lie in rows of ${v.columns} and are numbered from 0 as they lie now. Answer with a list that says for each place which tile belongs there.`,
  hold: v => (v.signal ? `Answer with the ms after which to let go. The pictures follow one another every ${v.signal.step} ms.` : 'Answer with how many ms to hold the button.'),
  trace: v => `Answer with a list of at least 20 positions along the line to draw, from its start: [[x, y], ...]. ${at}`,
  react: v => `The film shows a picture every ${v.picture.step} ms. Answer with a list of taps: [[ms, x, y], ...], ms from the start of the film. ${at}`,
  check: () => 'Answer true to tick the box.', work: () => 'Answer null.', token: () => 'Answer null.',
};
/** What a model said, in the form that the page gives answers. Whatever cannot be read that way stays as it is and is judged as it is. */
export function meant(mode, view, answer) {
  const number = x => (typeof x === 'string' && x.trim() !== '' && Number.isFinite(Number(x)) ? Number(x) : x), list = a => (Array.isArray(a) ? a.map(number) : a), pair = p => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite);
  if (answer === null || answer === undefined) return null;
  if (mode === 'type') return typeof answer === 'number' ? String(answer) : answer;
  // The place on the board is what a model can see; how far the knob goes for it follows from the way.
  if (mode === 'slide' && view.back) { const p = list(Array.isArray(answer) && answer.length === 1 ? answer[0] : answer); return pair(p) ? nearest(view.track, back(view, p)).along : number(answer); }
  if (mode === 'slide' || mode === 'hold') {
    const n = number(Array.isArray(answer) && answer.length === 1 ? answer[0] : answer); if (typeof n !== 'number') return n;
    return view.turning ? n / (360 * (view.turning.turns ?? 1)) : view.frames ? (n + .5) / view.frames.frames : n;
  }
  if (mode === 'pick' || mode === 'swap') { const one = number(answer); return typeof one === 'number' ? [one] : list(Array.isArray(answer) && answer.length && answer.every(Array.isArray) ? answer.flat() : answer); }
  if (['point', 'drag', 'trace'].includes(mode)) { let points = Array.isArray(answer) ? answer.map(p => (Array.isArray(p) ? list(p) : number(p))) : answer; if (pair(points)) points = [points]; return Array.isArray(points) && points.every(pair) ? points.map(p => back(view, p)) : answer; }
  if (mode === 'react') { let taps = Array.isArray(answer) ? answer.map(t => (Array.isArray(t) ? list(t) : number(t))) : answer; if (Array.isArray(taps) && taps.length === 3 && taps.every(Number.isFinite)) taps = [taps]; return Array.isArray(taps) && taps.every(t => Array.isArray(t) && t.length === 3 && t.every(Number.isFinite)) ? taps.map(([ms, x, y]) => [ms, ...back(view, [x, y])]) : answer; }
  return answer;
}
/** What each picture is on the page: asset -> { role, film }. Cells and things go by the numbers that answers use. */
export function called(view) {
  const out = new Map(), put = (p, role) => { if (p?.src) out.set(p.src, { role, picture: p, film: p.frames ? p : null }); };
  put(view.show, 'The picture above the others'); put(view.picture ?? view.back ?? view.board?.picture, 'The picture "board"'); put(view.piece, 'The piece'); put(view.turning, 'The picture to turn'); put(view.frames, 'The pictures behind the knob'); put(view.signal, 'What is shown while the button is held');
  for (const [i, t] of (view.tiles ?? []).entries()) put(t, `Cell ${i}`); for (const [i, t] of (view.items ?? []).entries()) put(t, `Thing ${i}`); return out;
}
/** So many times larger, until the longer side has about 768 pixels, but not more than four times; films twice. */
const larger = (p, times) => { if (times < 2) return p; const out = new Picture(p.width * times, p.height * times, [0, 0, 0, 0]); for (let y = 0; y < out.height; y++) for (let x = 0; x < out.width; x++) { const i = (y * out.width + x) * 4, j = (Math.floor(y / times) * p.width + Math.floor(x / times)) * 4; for (let k = 0; k < 4; k++) out.data[i + k] = p.data[j + k]; } return out; };
/** A picture, or a sheet of frames under one another -> pictures as they are sent. Reads only what src/paint.mjs writes. */
export function frames(base64, { w, h, frames: count = 1 }, times = count > 1 ? 2 : Math.max(1, Math.min(4, Math.round(768 / Math.max(w, h))))) {
  const png = Buffer.from(base64, 'base64'), parts = []; for (let i = 8; i < png.length;) { const n = png.readUInt32BE(i); if (png.toString('latin1', i + 4, i + 8) === 'IDAT') parts.push(png.subarray(i + 8, i + 8 + n)); i += 12 + n; }
  const raw = inflateSync(Buffer.concat(parts)), wide = w * 4 + 1; if (raw.length !== wide * h * count) throw new Error('Not a sheet of this range');
  return Array.from({ length: count }, (_, n) => { const p = new Picture(w, h, [0, 0, 0, 0]); for (let y = 0; y < h; y++) { const at = (n * h + y) * wide; if (raw[at] !== 0) throw new Error('Not a sheet of this range'); p.data.set(raw.subarray(at + 1, at + wide), y * w * 4); } return larger(p, times).png().toString('base64'); });
}
/** The first JSON value in the text that has an "answer". Models like to talk first. A reply that is one JSON value and nothing else is the answer itself. */
export function read(text) {
  const from = [...String(text).matchAll(/\{/g)].map(m => m.index);
  for (const a of from) for (let b = text.length; b > a; b = text.lastIndexOf('}', b - 1)) { if (text[b - 1] !== '}') { if (text.lastIndexOf('}', b - 1) < a) break; b = text.lastIndexOf('}', b - 1) + 1; } try { const got = JSON.parse(text.slice(a, b)); if (got && Object.hasOwn(got, 'answer')) return got.answer; } catch { /* a shorter or later piece may do */ } }
  try { const got = JSON.parse(text); return got !== null && typeof got === 'object' && !Array.isArray(got) ? null : got; } catch { return null; }
}
export function question(row) {
  const names = Object.keys(row.assets), roles = called(row.view), content = [{ type: 'text', text: `${row.ask}\n\n${row.view.text ? `${row.view.text}\n\n` : ''}${row.view.tiles?.some(t => t.say) ? `${row.view.tiles.map((t, i) => `Cell ${i}: ${t.say}`).join('\n')}\n\n` : ''}${HOW[row.mode](row.view)}\nThink if you need to, then end with one line of JSON: {"answer": ...}. If you cannot tell, {"answer": null}.` }];
  content.push({ type: 'text', text: 'The page as a visitor sees it:' }, { type: 'image_url', image_url: { url: `data:image/png;base64,${row.screenshot}` } });
  const show = bytes => ({ type: 'image_url', image_url: { url: `data:image/png;base64,${bytes}` } });
  for (const [name, { role, picture, film }] of roles) {
    if (film) content.push({ type: 'text', text: `${role}, a film of ${film.frames} pictures, one every ${film.step} ms, from first to last:` }, ...frames(row.assets[name], film).map(show));
    else content.push({ type: 'text', text: `${role}:` }, ...frames(row.assets[name], picture).map(show));
  }
  return { messages: [{ role: 'user', content }], hears: names.some(n => row.assets[n].startsWith('UklGR')) };
}

/** Asks and waits for as long as it takes. `fetch` gives up after five minutes without a word, and a model that thinks may need longer. */
export const post = (url, headers, body) => new Promise((resolve, reject) => {
  const to = new URL(url), req = (to.protocol === 'https:' ? https : http)(to, { method: 'POST', headers: { ...headers, 'content-length': Buffer.byteLength(body) } }, res => { const parts = []; res.on('data', d => parts.push(d)); res.on('error', reject); res.on('end', () => resolve({ status: res.statusCode, text: Buffer.concat(parts).toString('utf8') })); });
  req.on('error', reject); req.end(body);
});

export async function complete({ url, key, model, options, messages }) {
  const got = await post(`${url.replace(/\/$/, '')}/chat/completions`, { 'content-type': 'application/json', ...(key ? { authorization: `Bearer ${key}` } : {}) }, JSON.stringify({ ...options, model, messages }));
  // An error of the service is not a wrong answer: whoever asks must hear of it.
  if (got.status !== 200) throw new Error(`The model's service answered ${got.status}`);
  const data = JSON.parse(got.text), first = data.choices?.[0];
  // Models that were trained to use tools call one instead of saying something. It is put back into the text, the way they write it.
  const calls = (first?.message?.tool_calls ?? []).map(({ function: f }) => { let given = f?.arguments; try { given = JSON.parse(given); } catch { /* as it came */ } return `<tool_call>${JSON.stringify({ name: f?.name, arguments: given })}</tool_call>`; });
  // A model that never says where its thinking ends has all it said counted as thinking. If it came to its end by itself, that is what it said.
  const text = first?.message?.content || (!calls.length && first?.finish_reason === 'stop' ? first?.message?.reasoning_content : '');
  return { said: [text, ...calls].filter(Boolean).join('\n'), ended: first?.finish_reason ?? null, thought: first?.message?.reasoning_content ?? null, usage: data.usage ?? null, reported: data.model ?? null };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const { MODEL_URL: url, MODEL_NAME: model, MODEL_KEY: key, MODEL_LOG: log, MODEL_OPTIONS: more = '{}' } = process.env, options = JSON.parse(more);
  if (!url || !model) { console.error('Set MODEL_URL and MODEL_NAME.'); process.exit(2); }
  // Whoever asks decides how many questions are on the way at once; each is answered as soon as it can be.
  const one = async line => {
    const row = JSON.parse(line), { messages, hears } = question(row), began = Date.now(); let answer = null, raw = null, note = {};
    if (hears) note = { skipped: 'sound' };
    else {
      const got = await complete({ url, key, model, options, messages }); raw = read(got.said); answer = meant(row.mode, row.view, raw); note = { raw, ...got };
    }
    if (log) appendFileSync(log, `${JSON.stringify({ family: row.family, level: row.level, mode: row.mode, model, options, ms: Date.now() - began, answer, ...note })}\n`);
    console.log(JSON.stringify({ id: row.id, answer }));
  };
  for await (const line of createInterface({ input: process.stdin })) one(line).catch(error => console.log(JSON.stringify({ id: JSON.parse(line).id, error: String(error.message ?? error) })));
}
