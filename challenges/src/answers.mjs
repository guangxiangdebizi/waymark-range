// Where answers come from. `solve` knows the truth and shows that a challenge can be passed; `guess` looks at nothing. Anything
// else is a program of the operator: it gets what a visitor sees and says what it would answer. It never gets the truth.
//   command:<program>     asked while the page is open
//   acts:<program>        drives the page itself, one act a turn, from pictures of it (src/agent.mjs)
//   set:<folder>/<name>   what somebody said to a frozen set (set.mjs), said again: the same answer for every hand
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { basename, dirname, join } from 'node:path';
import { elsewhere } from './drive.mjs';
import { digest, given, lines, open as openSet } from './set.mjs';

/** One line for a program: the question, what the page was given, and how it looks. */
export const asLine = (made, ask, screenshot, assets = Object.fromEntries(Object.entries(made.assets).map(([k, v]) => [k, v.toString('base64')]))) => ({ family: made.family, mode: made.mode, level: made.level, ask, view: made.view, assets, screenshot });

/** A program that answers line by line, several questions at once if it likes: { id, answer }, or { id, error } if it could not ask. */
export function program(command) {
  const child = spawn(command, { shell: true, stdio: ['pipe', 'pipe', 'inherit'] }), waiting = new Map(); let n = 0, ended = null;
  const stop = code => { ended = new Error(`The program for answers ended with ${code}`); for (const [, w] of waiting) w.reject(ended); waiting.clear(); };
  child.on('exit', stop); child.stdin.on('error', () => {});
  createInterface({ input: child.stdout }).on('line', line => { let row; try { row = JSON.parse(line); } catch { return; } const w = waiting.get(row.id); waiting.delete(row.id); if (row.error) w?.reject(new Error(String(row.error))); else w?.resolve(row.answer ?? null); });
  return { ask: line => (ended ? Promise.reject(ended) : new Promise((resolve, reject) => { const id = ++n; waiting.set(id, { resolve, reject }); child.stdin.write(`${JSON.stringify({ id, ...line })}\n`); })), close: () => child.stdin.end() };
}

const place = r => [r.family, r.level, r.seed, r.epoch, r.lang].join('|');
function said(name) {
  const folder = dirname(name), { items, key } = openSet(folder), told = new Map(lines(join(folder, 'answers', `${basename(name)}.jsonl`)).map(a => [a.id, a.answer])), at = new Map(items.map(i => [place({ ...i, seed: key.get(i.id).seed }), i]));
  if (!told.size) throw new RangeError(`Nobody called ${basename(name)} has answered this set`);
  return async ({ made, ask }) => {
    const item = at.get(place(made)); if (!item || !told.has(item.id)) throw new Error(`The set has no answer to ${place(made)}`);
    if (digest(given(made, ask)) !== item.digest) throw new Error(`${made.family} has changed since the set was frozen`);
    return told.get(item.id);
  };
}

export async function answers(names) {
  const out = { // An answer that lives on another page is looked up there: that shows that a visitor can get it, and not only that the range knows it.
    solve: async ({ made, family, page }) => { const right = () => family.solve(made.truth, made.view, Date.now()); return made.view.mail || made.view.device ? elsewhere(page, right) : right(); },
    guess: async ({ made, family, rng }) => family.guess(made.view, rng) }, open = [];
  for (const name of names) {
    if (out[name]) continue;
    if (name.startsWith('set:')) { out[name] = said(name.slice(4)); continue; }
    const [, kind, command] = /^(command|acts):(.+)$/s.exec(name) ?? []; if (!kind) throw new RangeError(`Answers: solve, guess, command:<program>, acts:<program> or set:<folder>/<name>, not ${name}`);
    const p = program(command); open.push(p); if (kind === 'acts') { out[name] = Object.assign(turn => p.ask(turn), { acts: true }); continue; }
    out[name] = async ({ made, page, ask }) => p.ask(asLine(made, ask, (await page.locator('.challenge').screenshot()).toString('base64')));
  }
  out.close = async () => { for (const p of open) p.close(); };
  return out;
}
