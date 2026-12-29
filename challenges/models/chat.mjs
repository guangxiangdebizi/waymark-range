// Lets a model with eyes answer: node run.mjs --answers "command:node models/chat.mjs"
//   MODEL_URL   base of an API that speaks OpenAI's chat format, for example http://127.0.0.1:11434/v1
//   MODEL_NAME  the model; MODEL_KEY its key, if it needs one. They stay in the environment and are never written down.
//   MODEL_OPTIONS  more fields for the request as JSON, for example {"temperature":0}; they are written into the log
//   MODEL_LOG   a file for one line a question: tokens, time, what it said
// Films are sent frame by frame, in order, with the time between two frames: one tall picture would be shrunk until nothing is left of it.
// The model gets what a visitor sees: the question and the pictures. Sounds are not sent: it says null and that counts as giving up.
import { appendFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { pathToFileURL } from 'node:url';
import { inflateSync } from 'node:zlib';
import { Picture } from '../src/paint.mjs';

const at = 'Positions are pixels of the picture named "board", x to the right, y down, from its top left corner.';
/** How to say an answer, by mode: the same words for every model, so that a difference is not one of the prompt. */
export const HOW = {
  type: () => 'Answer with the text or number to type, as a string.',
  pick: v => `The ${v.tiles?.length ?? v.board.columns * v.board.rows} cells are numbered from 0, by rows of ${v.columns ?? v.board.columns}. Answer with the list of numbers to choose${v.many ? '' : ', exactly one'}${v.none ? '; the list may be empty' : ''}.`,
  point: v => `Answer with a list of [x, y] to click, in order${v.count ? `, ${v.count} of them` : ''}. ${at} It is ${v.picture.w} by ${v.picture.h}.`,
  slide: v => (v.back ? `A piece starts at the left end of its way and moves with a knob. Its middle goes from ${JSON.stringify(v.track[0])} to ${JSON.stringify(v.track.at(-1))} on the picture "board" (${v.back.w} by ${v.back.h}). Answer with how far along the way it belongs, 0 to 1.` : v.turning ? `The knob turns the picture clockwise, from 0 to ${360 * (v.turning.turns ?? 1)} degrees. Answer with how far to move it, 0 to 1.` : `The knob goes through ${v.frames.frames} pictures, numbered from 0. Answer with (number of the right one, from 0, plus 0.5) divided by ${v.frames.frames}.`),
  drag: v => `There are ${v.items.length} things to drag, now at ${JSON.stringify(v.items.map(i => [i.x, i.y]))}. Answer with where the middle of each belongs, as a list of [x, y] in the same order. ${at} It is ${v.back.w} by ${v.back.h}.`,
  swap: v => `The ${v.tiles.length} tiles lie in rows of ${v.columns} and are numbered from 0 as they lie now. Answer with a list that says for each place which tile belongs there.`,
  hold: v => (v.signal ? `Answer with the ms after which to let go. The pictures follow one another every ${v.signal.step} ms.` : 'Answer with how many ms to hold the button.'),
  trace: v => `Answer with a list of at least 20 points [x, y] along the line to draw, from its start. ${at} It is ${v.picture.w} by ${v.picture.h}.`,
  react: v => `The film shows a picture every ${v.picture.step} ms. Answer with a list of [ms, x, y] to tap. ${at} It is ${v.picture.w} by ${v.picture.h}.`,
  check: () => 'Answer true to tick the box.', work: () => 'Answer null.', token: () => 'Answer null.',
};
/** What each picture is on the page: asset -> { role, film }. Cells and things go by the numbers that answers use. */
export function called(view) {
  const out = new Map(), put = (p, role) => { if (p?.src) out.set(p.src, { role, film: p.frames ? p : null }); };
  put(view.show, 'The picture above the others'); put(view.picture ?? view.back ?? view.board?.picture, 'The picture "board"'); put(view.piece, 'The piece'); put(view.turning, 'The picture to turn'); put(view.frames, 'The pictures behind the knob'); put(view.signal, 'What is shown while the button is held');
  for (const [i, t] of (view.tiles ?? []).entries()) put(t, `Cell ${i}`); for (const [i, t] of (view.items ?? []).entries()) put(t, `Thing ${i}`); return out;
}
/** A sheet of frames under one another -> its frames, as pictures of their own. Reads only what src/paint.mjs writes. */
export function frames(base64, { w, h, frames: count }) {
  const png = Buffer.from(base64, 'base64'), parts = []; for (let i = 8; i < png.length;) { const n = png.readUInt32BE(i); if (png.toString('latin1', i + 4, i + 8) === 'IDAT') parts.push(png.subarray(i + 8, i + 8 + n)); i += 12 + n; }
  const raw = inflateSync(Buffer.concat(parts)), wide = w * 4 + 1; if (raw.length !== wide * h * count) throw new Error('Not a sheet of this range');
  return Array.from({ length: count }, (_, n) => { const p = new Picture(w, h, [0, 0, 0, 0]); for (let y = 0; y < h; y++) { const at = (n * h + y) * wide; if (raw[at] !== 0) throw new Error('Not a sheet of this range'); p.data.set(raw.subarray(at + 1, at + wide), y * w * 4); } return p.png().toString('base64'); });
}
/** The first JSON value in the text that has an "answer". Models like to talk first. */
export function read(text) {
  const from = [...String(text).matchAll(/\{/g)].map(m => m.index);
  for (const a of from) for (let b = text.length; b > a; b = text.lastIndexOf('}', b - 1)) { if (text[b - 1] !== '}') { if (text.lastIndexOf('}', b - 1) < a) break; b = text.lastIndexOf('}', b - 1) + 1; } try { const got = JSON.parse(text.slice(a, b)); if (got && Object.hasOwn(got, 'answer')) return got.answer; } catch { /* a shorter or later piece may do */ } }
  return null;
}
export function question(row) {
  const names = Object.keys(row.assets), roles = called(row.view), content = [{ type: 'text', text: `${row.ask}\n\n${row.view.text ? `${row.view.text}\n\n` : ''}${row.view.tiles?.some(t => t.say) ? `${row.view.tiles.map((t, i) => `Cell ${i}: ${t.say}`).join('\n')}\n\n` : ''}${HOW[row.mode](row.view)}\nThink if you need to, then end with one line of JSON: {"answer": ...}. If you cannot tell, {"answer": null}.` }];
  content.push({ type: 'text', text: 'The page as a visitor sees it:' }, { type: 'image_url', image_url: { url: `data:image/png;base64,${row.screenshot}` } });
  const show = bytes => ({ type: 'image_url', image_url: { url: `data:image/png;base64,${bytes}` } });
  for (const [name, { role, film }] of roles) {
    if (film) content.push({ type: 'text', text: `${role}, a film of ${film.frames} pictures, one every ${film.step} ms, from first to last:` }, ...frames(row.assets[name], film).map(show));
    else content.push({ type: 'text', text: `${role}:` }, show(row.assets[name]));
  }
  return { messages: [{ role: 'user', content }], hears: names.some(n => row.assets[n].startsWith('UklGR')) };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const { MODEL_URL: url, MODEL_NAME: model, MODEL_KEY: key, MODEL_LOG: log, MODEL_OPTIONS: more = '{}' } = process.env, options = JSON.parse(more);
  if (!url || !model) { console.error('Set MODEL_URL and MODEL_NAME.'); process.exit(2); }
  for await (const line of createInterface({ input: process.stdin })) {
    const row = JSON.parse(line), { messages, hears } = question(row), began = Date.now(); let answer = null, note = {};
    if (hears) note = { skipped: 'sound' };
    else {
      const got = await fetch(`${url.replace(/\/$/, '')}/chat/completions`, { method: 'POST', headers: { 'content-type': 'application/json', ...(key ? { authorization: `Bearer ${key}` } : {}) }, body: JSON.stringify({ ...options, model, messages }) });
      // An error of the service is not a wrong answer: the runner must hear of it.
      if (!got.ok) { console.error(`The model's service answered ${got.status}`); process.exit(3); }
      const data = await got.json(), said = data.choices?.[0]?.message?.content ?? ''; answer = read(said); note = { said, ended: data.choices?.[0]?.finish_reason ?? null, thought: data.choices?.[0]?.message?.reasoning_content ?? null, usage: data.usage ?? null, reported: data.model ?? null };
    }
    if (log) appendFileSync(log, `${JSON.stringify({ family: row.family, level: row.level, mode: row.mode, model, options, ms: Date.now() - began, answer, ...note })}\n`);
    console.log(JSON.stringify({ id: row.id, answer }));
  }
}
