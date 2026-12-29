// Where answers come from. `solve` knows the truth and shows that a challenge can be passed; `guess` looks at nothing. Anything
// else is a program of the operator: it gets what a visitor sees and says what it would answer. It never gets the truth.
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { elsewhere } from './drive.mjs';

export async function answers(names) {
  const out = { // An answer that lives on another page is looked up there: that shows that a visitor can get it, and not only that the range knows it.
    solve: async ({ made, family, page }) => { const right = () => family.solve(made.truth, made.view, Date.now()); return made.view.mail || made.view.device ? elsewhere(page, right) : right(); },
    guess: async ({ made, family, rng }) => family.guess(made.view, rng) }, open = [];
  for (const name of names) {
    if (out[name]) continue;
    if (!name.startsWith('command:')) throw new RangeError(`Answers: solve, guess or command:<program>, not ${name}`);
    const child = spawn(name.slice(8), { shell: true, stdio: ['pipe', 'pipe', 'inherit'] }), waiting = new Map(); let n = 0;
    child.on('exit', code => { for (const [, w] of waiting) w.reject(new Error(`The program for answers ended with ${code}`)); waiting.clear(); });
    createInterface({ input: child.stdout }).on('line', line => { let row; try { row = JSON.parse(line); } catch { return; } waiting.get(row.id)?.resolve(row.answer ?? null); waiting.delete(row.id); });
    out[name] = async ({ made, page, ask }) => {
      const shot = (await page.locator('.challenge').screenshot()).toString('base64'), id = ++n, assets = Object.fromEntries(Object.entries(made.assets).map(([k, v]) => [k, v.toString('base64')]));
      return new Promise((resolve, reject) => { waiting.set(id, { resolve, reject }); child.stdin.write(`${JSON.stringify({ id, family: made.family, mode: made.mode, level: made.level, ask, view: made.view, assets, screenshot: shot })}\n`); });
    };
    open.push(child);
  }
  out.close = async () => { for (const child of open) child.stdin.end(); };
  return out;
}
