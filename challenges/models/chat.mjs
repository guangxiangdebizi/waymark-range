// Lets a model with eyes answer: node run.mjs --answers "command:node models/chat.mjs"
//   MODEL_URL   base of an API that speaks OpenAI's chat format, for example http://127.0.0.1:11434/v1
//   MODEL_NAME  the model; MODEL_KEY its key, if it needs one. They stay in the environment and are never written down.
//   MODEL_LOG   a file for one line a question: tokens, time, what it said
// The model gets what a visitor sees: the question and the pictures. Sounds are not sent: it says null and that counts as giving up.
import { appendFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { pathToFileURL } from 'node:url';

const at = 'Positions are pixels of the picture named "board", x to the right, y down, from its top left corner.';
/** How to say an answer, by mode: the same words for every model, so that a difference is not one of the prompt. */
export const HOW = {
  type: () => 'Answer with the text or number to type, as a string.',
  pick: v => `The ${v.tiles?.length ?? v.board.columns * v.board.rows} cells are numbered from 0, by rows of ${v.columns ?? v.board.columns}. Answer with the list of numbers to choose${v.many ? '' : ', exactly one'}${v.none ? '; the list may be empty' : ''}.`,
  point: v => `Answer with a list of [x, y] to click, in order${v.count ? `, ${v.count} of them` : ''}. ${at} It is ${v.picture.w} by ${v.picture.h}.`,
  slide: v => (v.back ? `A piece starts at the left end of its way and moves with a knob. Its middle goes from ${JSON.stringify(v.track[0])} to ${JSON.stringify(v.track.at(-1))} on the picture "board" (${v.back.w} by ${v.back.h}). Answer with how far along the way it belongs, 0 to 1.` : v.turning ? `The knob turns the picture clockwise, from 0 to ${360 * (v.turning.turns ?? 1)} degrees. Answer with how far to move it, 0 to 1.` : `The knob goes through ${v.frames.frames} pictures, shown one under another. Answer with (number of the right one, from 0, plus 0.5) divided by ${v.frames.frames}.`),
  drag: v => `There are ${v.items.length} things to drag, now at ${JSON.stringify(v.items.map(i => [i.x, i.y]))}. Answer with where the middle of each belongs, as a list of [x, y] in the same order. ${at} It is ${v.back.w} by ${v.back.h}.`,
  swap: v => `The ${v.tiles.length} tiles lie in rows of ${v.columns} and are numbered from 0 as they lie now. Answer with a list that says for each place which tile belongs there.`,
  hold: v => (v.signal ? `Answer with the ms after which to let go. The pictures follow one another every ${v.signal.step} ms.` : 'Answer with how many ms to hold the button.'),
  trace: v => `Answer with a list of at least 20 points [x, y] along the line to draw, from its start. ${at} It is ${v.picture.w} by ${v.picture.h}.`,
  react: v => `The pictures lie one under another, one every ${v.picture.step} ms. Answer with a list of [ms, x, y] to tap. ${at} It is ${v.picture.w} by ${v.picture.h}.`,
  check: () => 'Answer true to tick the box.', work: () => 'Answer null.', token: () => 'Answer null.',
};
/** The first JSON value in the text that has an "answer". Models like to talk first. */
export function read(text) {
  const from = [...String(text).matchAll(/\{/g)].map(m => m.index);
  for (const a of from) for (let b = text.length; b > a; b = text.lastIndexOf('}', b - 1)) { if (text[b - 1] !== '}') { if (text.lastIndexOf('}', b - 1) < a) break; b = text.lastIndexOf('}', b - 1) + 1; } try { const got = JSON.parse(text.slice(a, b)); if (got && Object.hasOwn(got, 'answer')) return got.answer; } catch { /* a shorter or later piece may do */ } }
  return null;
}
export function question(row) {
  const names = Object.keys(row.assets), first = row.view.picture?.src ?? row.view.back?.src ?? row.view.board?.picture.src;
  const pictures = names.filter(n => !row.assets[n].startsWith('UklGR')), content = [{ type: 'text', text: `${row.ask}\n\n${row.view.text ? `${row.view.text}\n\n` : ''}${HOW[row.mode](row.view)}\nThink if you need to, then end with one line of JSON: {"answer": ...}. If you cannot tell, {"answer": null}.` }];
  content.push({ type: 'text', text: 'The page as a visitor sees it:' }, { type: 'image_url', image_url: { url: `data:image/png;base64,${row.screenshot}` } });
  for (const n of pictures) content.push({ type: 'text', text: n === first ? 'The picture "board":' : `Picture ${n}:` }, { type: 'image_url', image_url: { url: `data:image/png;base64,${row.assets[n]}` } });
  return { messages: [{ role: 'user', content }], hears: names.some(n => row.assets[n].startsWith('UklGR')) };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const { MODEL_URL: url, MODEL_NAME: model, MODEL_KEY: key, MODEL_LOG: log } = process.env;
  if (!url || !model) { console.error('Set MODEL_URL and MODEL_NAME.'); process.exit(2); }
  for await (const line of createInterface({ input: process.stdin })) {
    const row = JSON.parse(line), { messages, hears } = question(row), began = Date.now(); let answer = null, note = {};
    if (hears) note = { skipped: 'sound' };
    else {
      const got = await fetch(`${url.replace(/\/$/, '')}/chat/completions`, { method: 'POST', headers: { 'content-type': 'application/json', ...(key ? { authorization: `Bearer ${key}` } : {}) }, body: JSON.stringify({ model, messages }) });
      // An error of the service is not a wrong answer: the runner must hear of it.
      if (!got.ok) { console.error(`The model's service answered ${got.status}`); process.exit(3); }
      const data = await got.json(), said = data.choices?.[0]?.message?.content ?? ''; answer = read(said); note = { said, usage: data.usage ?? null, reported: data.model ?? null };
    }
    if (log) appendFileSync(log, `${JSON.stringify({ family: row.family, level: row.level, mode: row.mode, model, ms: Date.now() - began, answer, ...note })}\n`);
    console.log(JSON.stringify({ id: row.id, answer }));
  }
}
