// Lets a model with eyes act on the page: node run.mjs --set out/set1 --answers "acts:node models/agent.mjs" --as mymodel
// MODEL_URL, MODEL_NAME, MODEL_KEY, MODEL_OPTIONS and MODEL_LOG as for models/chat.mjs. One act a turn, from pictures of the page.
//   MODEL_SEES   how many pictures it is sent at most, the latest ones, 18 if not said; what was said and done stays. The latest
//                turn is always whole, and a turn may have 16.
//   MODEL_SYSTEM a file with the system prompt that a model was trained with, instead of the one below.
// Positions go from 0 to 1000, which is how most models have learned to point. Models that were trained to use a computer say acts
// in a form of their own; those of Fara and Sico-GUI are understood as well, because a model should fail at the challenge and not at
// the form of it.
import { appendFileSync, readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { pathToFileURL } from 'node:url';
import { complete } from './chat.mjs';

export const SYSTEM = `You use a web page with a mouse and a keyboard. Each turn you get a picture of the page, or several taken one after another. Positions are [x, y] from 0 to 1000: x from the left edge of the picture to the right, y from its top to its bottom.
Think if you need to, then end with one line of JSON that says one thing to do:
{"do": "click", "at": [x, y]}
{"do": "drag", "along": [[x, y], [x, y]]}  press at the first place, move through the others, let go at the last
{"do": "press", "at": [x, y]}, {"do": "move", "at": [x, y]}, {"do": "release"}  a drag in parts, with a look in between
{"do": "hold", "at": [x, y], "ms": 2000}  press, wait, let go
{"do": "type", "text": "..."}  into the field you clicked last
{"do": "key", "key": "Enter"}
{"do": "scroll", "by": 300}
{"do": "watch", "ms": 3000, "every": 250}  up to 16 pictures in a row, for what moves
{"do": "wait", "ms": 1000}
{"do": "give up"}`;

const pair = p => (Array.isArray(p) && p.length === 2 && p.every(v => Number.isFinite(Number(v))) ? p.map(Number) : null);
/** All JSON objects in a text, the last one first: a model often repeats the forms before it says what it wants. */
export function objects(text) {
  const out = []; for (let b = text.lastIndexOf('}'); b >= 0;) { let deep = 0, a = b; for (; a >= 0; a--) { if (text[a] === '}') deep++; else if (text[a] === '{' && --deep === 0) break; } try { const got = JSON.parse(text.slice(a, b + 1)); if (got && typeof got === 'object') out.push(got); b = text.lastIndexOf('}', a - 1); } catch { b = text.lastIndexOf('}', b - 1); } if (a <= 0) break; } return out;
}
/** What a model wants to do, as src/agent.mjs says it, with positions still from 0 to 1000; null if nothing of the kind was said. */
export function wants(text) {
  for (const said of objects(String(text))) {
    if (typeof said.do === 'string') return said;
    const a = said.arguments && typeof said.arguments === 'object' ? said.arguments : said, name = a.action ?? a.action_type; if (typeof name !== 'string') continue;
    const at = pair(a.coordinate) ?? (pair([a.x, a.y]) || undefined), from = pair(a.start_coordinate ?? a.startCoordinate), to = pair(a.end_coordinate ?? a.endCoordinate) ?? at, ms = Number(a.duration_ms ?? (a.duration ?? a.time ?? a.seconds ?? 1) * 1000);
    if (['left_click', 'click', 'tap', 'double_tap', 'double_click', 'triple_click', 'right_click'].includes(name)) return { do: 'click', at };
    if (['left_click_drag', 'drag', 'swipe'].includes(name)) return { do: 'drag', along: [from, to] };
    if (name === 'long_press') return { do: 'hold', at, ms };
    if (name === 'mouse_move') return { do: 'move', at };
    if (['type', 'input_text'].includes(name)) return { do: 'type', text: a.text ?? '', ...(at ? { at } : {}) };
    if (name === 'key') { const key = [a.keys ?? a.text ?? a.key].flat().at(-1); return { do: 'key', key }; }
    if (name === 'keyboard_enter') return { do: 'key', key: 'Enter' };
    if (['scroll', 'hscroll'].includes(name)) return { do: 'scroll', by: Number(a.pixels ? -a.pixels : a.by ?? (a.direction === 'up' ? -300 : 300)) };
    if (name === 'wait') return { do: 'wait', ms };
    if (['terminate', 'status', 'ask_user_question', 'answer'].includes(name)) return { do: 'give up' };
    return { do: name };
  }
  return null;
}
/** From 0 to 1000 to pixels of the picture. */
export function onPage(act, { width, height }) {
  if (!act) return act; const px = p => { const q = pair(p); return q ? [q[0] * width / 1000, q[1] * height / 1000] : p; };
  return { ...act, ...(act.at !== undefined ? { at: px(act.at) } : {}), ...(Array.isArray(act.along) ? { along: act.along.map(px) } : {}) };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const { MODEL_URL: url, MODEL_NAME: model, MODEL_KEY: key, MODEL_LOG: log, MODEL_OPTIONS: more = '{}', MODEL_SEES: sees = '18', MODEL_SYSTEM: system } = process.env, options = JSON.parse(more), visits = new Map(), prompt = system ? readFileSync(system, 'utf8') : SYSTEM;
  if (!url || !model) { console.error('Set MODEL_URL and MODEL_NAME.'); process.exit(2); }
  const one = async line => {
    // Nobody says when a visit is over. No run has as many at once as are kept here.
    const t = JSON.parse(line), turns = visits.get(t.visit) ?? [], began = Date.now(); visits.delete(t.visit); visits.set(t.visit, turns); if (visits.size > 64) visits.delete(visits.keys().next().value);
    const text = `${t.step === 1 ? `${t.task}\n\n` : ''}${t.note ? `That did not work: ${t.note}.\n` : ''}Turn ${t.step} of ${t.of}. ${t.shots.length > 1 ? `The page ${t.at.map(ms => `${ms} ms`).join(', ')} after you began to watch:` : 'The page now:'}`;
    turns.push({ role: 'user', content: [{ type: 'text', text }, ...t.shots.map(s => ({ type: 'image_url', image_url: { url: `data:image/png;base64,${s}` } }))] });
    // Old pictures go, old words stay: a page looks much the same from turn to turn, and pictures fill the memory of a model.
    let kept = 0; for (const [i, turn] of turns.filter(x => x.role === 'user').reverse().entries()) {
      if (!Array.isArray(turn.content)) break; kept += turn.content.length - 1;
      if (i && kept > Number(sees)) { turn.content = `${turn.content[0].text} (picture left out)`; kept = Infinity; }
    }
    const messages = [{ role: 'system', content: prompt }, ...turns];
    const got = await complete({ url, key, model, options, messages }), want = wants(got.said); turns.push({ role: 'assistant', content: got.said.slice(-2000) || '(nothing)' });
    // Nothing that can be done was said: that turn is lost, and it is told so.
    const act = want ? onPage(want, t) : { do: got.said.trim() ? 'something that was not said as JSON' : 'nothing' };
    if (log) appendFileSync(log, `${JSON.stringify({ visit: t.visit, step: t.step, model, options, ms: Date.now() - began, act, ...got })}\n`);
    console.log(JSON.stringify({ id: t.id, answer: act }));
  };
  for await (const line of createInterface({ input: process.stdin })) one(line).catch(error => console.log(JSON.stringify({ id: JSON.parse(line).id, error: String(error.message ?? error) })));
}
