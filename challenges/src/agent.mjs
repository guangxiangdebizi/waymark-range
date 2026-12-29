// A visitor that looks at the page, does one thing, and looks again. It gets pictures of the page and nothing else: no elements,
// no names, no question as text that a person would have to read. What it may do is what a hand can do, and the hand is one of
// src/drive.mjs. Its first answer counts, like everybody's.
import { randomUUID } from 'node:crypto';
import { pause, until } from './drive.mjs';

export const TASK = 'The page has a challenge in front of a form. Solve the challenge and submit your answer on the page. The first answer that you submit is the one that counts. Do not ask for another challenge and do not fill in the form.';
const place = p => { if (!Array.isArray(p) || p.length !== 2 || !p.every(Number.isFinite)) throw new RangeError('A position is [x, y]'); return p; };
const time = (ms, most) => { const n = Number(ms); if (!Number.isFinite(n) || n < 0) throw new RangeError('A time is a number of ms'); return Math.min(n, most); };
const KEYS = /^(Enter|Tab|Backspace|Delete|Escape|Space|Home|End|Arrow(Up|Down|Left|Right)|[\w ])$/;

/** What it may do, one a turn. Positions are pixels of the picture it was shown. */
export const DOES = {
  click: (hand, a) => hand.click(place(a.at)),
  move: (hand, a) => hand.go(place(a.at)),
  // A drag in parts, so that it can look before it lets go.
  press: async (hand, a) => { if (a.at) await hand.go(place(a.at)); await pause(60); await hand.press(); },
  release: hand => { if (!hand.down) throw new RangeError('Nothing is held'); return hand.release(); },
  // Through all places in turn: two for a knob or a piece, many for a line. No first place: from where the pointer is.
  drag: async (hand, a) => { if (!Array.isArray(a.along) || a.along.length < 2) throw new RangeError('A drag goes along at least two places'); const from = a.along[0] === null ? hand.at : place(a.along[0]), rest = a.along.slice(1).map(place); await hand.go(from); await pause(60); await hand.press(); await pause(70); for (const to of rest) await hand.go(to); await pause(90); await hand.release(); },
  hold: async (hand, a) => { await hand.go(place(a.at)); await pause(60); await hand.press(); await pause(time(a.ms, 30_000)); await hand.release(); },
  type: async (hand, a) => { if (a.at) await hand.click(place(a.at)); await hand.type(String(a.text ?? '').slice(0, 200)); },
  key: (hand, a) => { if (!KEYS.test(a.key)) throw new RangeError('Not a key it may press'); return hand.page.keyboard.press(a.key === ' ' ? 'Space' : a.key); },
  scroll: (hand, a) => hand.page.mouse.wheel(0, Math.max(-2000, Math.min(2000, Number(a.by) || 0))),
  wait: (_hand, a) => pause(time(a.ms, 10_000)),
};
export const MOST_LOOKS = 16;

/**
 * Turn after turn until the page has an answer (`over` says so), the visitor gives up, or `steps` are used up.
 * `say` is told { visit, step, of, task, shots, at, note, width, height } and says { do, ... }; `shots` is one picture, or several
 * after `watch`, taken `at` so many ms. -> { steps, ended: 'over' | 'gave up' | 'steps', acts }
 */
export async function live({ page, hand, say, over, steps = 20 }) {
  const visit = randomUUID(), { width, height } = page.viewportSize(), acts = [], shot = async () => (await page.screenshot()).toString('base64');
  let shots = [await shot()], at = [0], note = null;
  for (let step = 1; step <= steps; step++) {
    const act = await say({ visit, step, of: steps, task: TASK, shots, at, note, width, height });
    if (!act || act.do === 'give up') return { steps: step, ended: 'gave up', acts };
    acts.push(act); note = null; shots = null; at = [0];
    try {
      if (act.do === 'watch') {
        const every = Math.max(100, time(act.every ?? 250, 2000)), count = Math.max(2, Math.min(MOST_LOOKS, Math.round(time(act.ms ?? 2000, 30_000) / every))), began = performance.now(); shots = []; at = [];
        for (let i = 0; i < count; i++) { await until(began + i * every); at.push(Math.round(performance.now() - began)); shots.push(await shot()); }
      } else if (Object.hasOwn(DOES, act.do)) await DOES[act.do](hand, act);
      else throw new RangeError(`There is no "${act.do}"`);
    } catch (error) { if (!(error instanceof RangeError)) throw error; note = error.message; }
    // The page needs a moment to say what came of it.
    if (act.do !== 'watch') await pause(300);
    if (over()) return { steps: step, ended: 'over', acts };
    shots ??= [await shot()];
  }
  return { steps, ended: 'steps', acts };
}
