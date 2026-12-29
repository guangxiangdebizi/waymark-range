// Acts an answer out on the page with a real pointer and real keys, through the browser's own input. What to answer and how the
// hand moves are two things here: the same right answer can be given by any kind of movement, and only the movement differs.
import { readFileSync } from 'node:fs';

export const until = async (at, clock = () => performance.now()) => { while (at - clock() > 18) await new Promise(r => setTimeout(r, 1)); while (clock() < at) await new Promise(r => setImmediate(r)); };
export const pause = ms => until(performance.now() + ms);
/** Chrome as this computer has it, or as ARENA_CHROME and ARENA_CHROME_ARGS say. */
export const launch = (chromium, more = {}) => chromium.launch({ ...more, args: (process.env.ARENA_CHROME_ARGS ?? '').split(' ').filter(Boolean), ...(process.env.ARENA_CHROME ? { executablePath: process.env.ARENA_CHROME } : { channel: 'chrome' }) });
const normal = r => Math.sqrt(-2 * Math.log(1 - r.next())) * Math.cos(2 * Math.PI * r.next());

/** Ways to move from one point to another: (from, to, r) -> { points: [[x, y], ...] at equal steps of time, ms }. */
export const MOTIONS = {
  jump: (_a, b) => ({ points: [b], ms: 0 }),
  straight: (a, b) => { const d = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(6, Math.round(d / 8)); return { points: Array.from({ length: n }, (_, i) => [a[0] + (b[0] - a[0]) * (i + 1) / n, a[1] + (b[1] - a[1]) * (i + 1) / n]), ms: 120 + d }; },
  curve: (a, b, r) => { const d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, ms = 180 + 130 * Math.log2(d / 24 + 1) * (1 + .15 * normal(r)), n = Math.max(8, Math.round(ms / 8)), bow = (r.next() - .5) * .16 * d, nx = -(b[1] - a[1]) / d, ny = (b[0] - a[0]) / d; return { points: Array.from({ length: n }, (_, i) => { const t = (i + 1) / n, s = 10 * t ** 3 - 15 * t ** 4 + 6 * t ** 5, k = Math.sin(Math.PI * t) * bow; return [a[0] + (b[0] - a[0]) * s + nx * k, a[1] + (b[1] - a[1]) * s + ny * k]; }), ms }; },
};
/** Movements from a file, for example those of paper/generation: [{ d, course: [[along, across], ...], ms, part }]. The one whose way was about as long is turned and stretched to fit.
 * `part`: whose movements they are, as a number. A question takes those of its own part only (src/families.mjs), if the file has parts. */
export function fromBank(file, part = null) {
  const all = JSON.parse(readFileSync(file, 'utf8')).sort((a, b) => a.d - b.d), bank = part !== null && all.some(m => m.part !== undefined) ? all.filter(m => m.part === part) : all; if (!bank.length) throw new RangeError(`No movements of part ${part} in this bank`);
  return (a, b, r) => { const dx = b[0] - a[0], dy = b[1] - a[1], d = Math.hypot(dx, dy); let i = bank.findIndex(m => m.d >= d); if (i < 0) i = bank.length - 1; const m = bank[Math.max(0, Math.min(bank.length - 1, i + r.int(-12, 12)))]; return { points: m.course.slice(1).map(([u, v]) => [a[0] + u * dx - v * dy, a[1] + u * dy + v * dx]), ms: m.ms }; };
}

export class Hand {
  constructor(page, cdp, { motion = MOTIONS.curve, rng, touch = false }) { Object.assign(this, { page, cdp, motion, r: rng, touch, at: [rng.int(5, 60), rng.int(5, 60)] }); }
  #mouse(type, [x, y], more = {}) { return this.cdp.send('Input.dispatchMouseEvent', { type, x, y, button: 'none', buttons: this.down ? 1 : 0, ...more }); }
  #finger(type, point) { return this.cdp.send('Input.dispatchTouchEvent', { type, touchPoints: point ? [{ x: point[0], y: point[1] }] : [] }); }
  /** A finger is only on the screen while it presses: it does not travel between two taps. */
  async go(to) {
    if (this.touch && !this.down) { this.at = to; return; }
    const { points, ms } = this.motion(this.at, to, this.r), began = performance.now(), sent = [];
    // Points closer than a mouse reports them are sent as one: 125 a second.
    let last = -Infinity;
    for (let i = 0; i < points.length; i++) { const at = ms * (i + 1) / points.length; if (at - last < 8 && i < points.length - 1) continue; last = at; await until(began + at); sent.push(this.touch ? this.#finger('touchMove', points[i]) : this.#mouse('mouseMoved', points[i], this.down ? { button: 'left' } : {})); }
    await Promise.all(sent); this.at = to;
  }
  async press() { if (this.touch) await this.#finger('touchStart', this.at); this.down = true; if (!this.touch) await this.#mouse('mousePressed', this.at, { button: 'left', clickCount: 1 }); }
  async release() { this.down = false; if (this.touch) await this.#finger('touchEnd'); else await this.#mouse('mouseReleased', this.at, { button: 'left', clickCount: 1 }); }
  async click(to) { await this.go(to); await pause(this.motion === MOTIONS.jump ? 0 : 40 + this.r.next() * 60); await this.press(); await pause(this.motion === MOTIONS.jump ? 0 : 50 + this.r.next() * 60); await this.release(); }
  async type(text) { for (const c of text) { await this.page.keyboard.down(c); await pause(Math.max(25, 85 + 22 * normal(this.r))); await this.page.keyboard.up(c); await pause(Math.max(10, 90 * Math.exp(.4 * normal(this.r)))); } }
}

const box = async (page, selector) => { const b = await page.locator(selector).boundingBox(); if (!b) throw new Error(`Not on the page: ${selector}`); return b; };
/** Scrolls to it first if it is not on the screen, as a person does. Not for a pointer that is down. */
const reach = async (page, selector) => { await page.locator(selector).scrollIntoViewIfNeeded(); return box(page, selector); };
const inside = (b, r, part = .25) => [b.x + b.width * (.5 + (r.next() - .5) * 2 * part), b.y + b.height * (.5 + (r.next() - .5) * 2 * part)];

/** Follows the link to the page where the answer is, opens what is closed there until it can be read, and comes back with it. `right` is asked again and again: some codes change. */
export async function elsewhere(page, right, wait = 20_000) {
  const [other] = await Promise.all([page.waitForEvent('popup'), page.locator('.challenge a.mail').click()]), until = performance.now() + wait;
  try {
    for (;;) {
      const code = right(); if ((await other.locator('main').innerText()).includes(code)) return code;
      const closed = other.locator('details:not([open]) summary'); if (await closed.count()) await closed.first().click(); else await pause(200);
      if (performance.now() > until) throw new Error('The answer never showed on the other page');
    }
  } finally { await other.close(); }
}

/** Gives `answer` on the page, as far as `mode` and `view` say how. The last press sends it, except where the page does so itself. */
export async function act(hand, { mode, view, answer }) {
  const { page, r } = hand, scene = '.challenge', size = () => { const p = view.picture ?? view.back; return [p.w, p.h]; };
  await page.locator('.challenge .body').scrollIntoViewIfNeeded();
  const spot = async ([x, y]) => { const b = await box(page, `${scene} .stage`), [w, h] = size(); return [b.x + x / w * b.width, b.y + y / h * b.height]; };
  const drag = async (from, to) => { await hand.go(from); await pause(60); await hand.press(); await pause(70); await hand.go(to); await pause(90); await hand.release(); };
  // Nobody can answer a question that was not read, a tune that was not played or a film that was not seen: each is taken in once before anything else.
  if (!['work', 'token'].includes(mode)) await pause(700 + 15 * (view.text?.length ?? 0));
  if (view.sound) { await hand.click(inside(await box(page, `${scene} .play`), r)); await pause(view.sound.ms); }
  if (mode !== 'react') await pause(Math.max(0, ...[view.picture, view.show, view.board?.picture, view.tiles?.[0]].map(p => (p?.frames ? p.frames * p.step + (p.once ? 200 : 0) : 0))));
  if (mode === 'type') { await hand.click(inside(await box(page, `${scene} .body input[name=answer]`), r)); await hand.type(answer); }
  else if (mode === 'pick') for (const i of answer) { await hand.click(inside(await reach(page, `${scene} .cell[data-i="${i}"]`), r)); await pause(120); }
  else if (mode === 'point') for (const p of answer) { await hand.click(await spot(p)); await pause(140); }
  else if (mode === 'slide') { const rail = await box(page, `${scene} .rail`), knob = await box(page, `${scene} .knob`), from = [knob.x + knob.width / 2, knob.y + knob.height / 2]; await drag(from, [from[0] + answer * (rail.width - 44), from[1] + (r.next() - .5) * 6]); }
  else if (mode === 'drag') for (const [i, to] of answer.entries()) { const item = view.items[i]; if (Math.hypot(item.x - to[0], item.y - to[1]) < 1) continue; const b = await box(page, `${scene} .item[data-i="${i}"]`), from = [b.x + b.width / 2, b.y + b.height / 2]; await drag(from, await spot(to)); }
  else if (mode === 'swap') { const now = view.tiles.map((_, i) => i); for (let place = 0; place < answer.length; place++) { if (now[place] === answer[place]) continue; const other = now.indexOf(answer[place]); for (const i of [place, other]) { await hand.click(inside(await reach(page, `${scene} .cell[data-i="${i}"]`), r)); await pause(100); } [now[place], now[other]] = [now[other], now[place]]; } }
  else if (mode === 'hold') { await hand.go(inside(await box(page, `${scene} .hold`), r)); await pause(60); await hand.press(); await pause(answer); await hand.release(); return; }
  else if (mode === 'trace') { await hand.go(await spot(answer[0])); await pause(60); await hand.press(); const motion = hand.motion; for (const p of answer.slice(1)) { const to = await spot(p); hand.motion = (a, b) => ({ points: [b], ms: Math.max(8, Math.hypot(b[0] - a[0], b[1] - a[1]) * 2.4 * (1 + .2 * r.next())) }); await hand.go(to); } hand.motion = motion; await hand.release(); }
  else if (mode === 'react') { const first = await spot(answer[0].slice(1)); await hand.click(inside(await box(page, `${scene} .play`), r)); const began = await page.evaluate(() => performance.timeOrigin + document.querySelector('.challenge .frames').began), clock = () => performance.timeOrigin + performance.now(); await hand.go(first); for (const [ms, x, y] of answer) { const to = await spot([x, y]), far = Math.hypot(to[0] - hand.at[0], to[1] - hand.at[1]); await until(began + ms - 260 - 130 * Math.log2(far / 24 + 1), clock); await hand.go(to); await until(began + ms, clock); await hand.press(); await pause(40); await hand.release(); } await until(began + view.picture.frames * view.picture.step + 60, clock); }
  else if (mode === 'check') { await hand.click(inside(await box(page, `${scene} .tick input`), r)); return; }
  else if (mode === 'work' || mode === 'token') return;
  await pause(150); await hand.click(inside(await reach(page, `${scene} .go`), r));
}
