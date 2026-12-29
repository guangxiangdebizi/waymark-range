import { Picture, sheet } from '../src/paint.mjs';
import { plain } from '../src/draw-c.mjs';

const W = 240, H = 30, STEP = 100;
/** A button to be held down: until a bar is full, and from level 3 for a time that the words give and nothing on the page shows. */
export default {
  id: 'hold-button', group: 'move', mode: 'hold', skills: ['steer', 'wait'], senses: ['sight'], instead: 'hear-odd', atLeast: 700,
  like: { 'Open CaptchaWorld': 'Hold Button' },
  // `from` and `to` bound the time in ms, with words in steps of half a second; `off` is how much too long or, without a bar, too short is let pass.
  // The times lie far enough apart that always holding for the same time is right in less than a quarter of the cases.
  levels: [{ from: 1500, to: 5500, bar: true, off: 750 }, { from: 2500, to: 7000, bar: true, off: 700 }, { from: 2000, to: 8000, bar: false, off: 700 }, { from: 2000, to: 10000, bar: false, off: 700 }, { from: 3000, to: 14000, bar: false, off: 700 }],
  make({ rng, set, style }) {
    if (!set.bar) { const ms = set.from + 500 * rng.int(0, (set.to - set.from) / 500); return { ask: { key: 'hold-button.time', values: { n: ms / 1000 } }, view: {}, assets: {}, truth: { ms, least: ms - set.off, most: ms + set.off } }; }
    // The bar is a film, so that the page is not told the time either. It stays full to the end and is always as long: its length must not say when.
    const ms = STEP * rng.int(set.from / STEP, set.to / STEP), look = plain(style), length = (set.to + set.off) / STEP + 5;
    const paint = share => { const p = new Picture(W, H, look.ground); p.rect(4, 4, W - 8, H - 8, look.soft); if (share) p.rect(4, 4, (W - 8) * share, H - 8, look.main); return p.line([[4, 4], [W - 4, 4], [W - 4, H - 4], [4, H - 4], [4, 4]], 2, look.ink); }, full = paint(1);
    return { ask: { key: 'hold-button' }, view: { signal: { src: 'film', w: W, h: H, frames: length, step: STEP } }, assets: { film: sheet(Array.from({ length }, (_, n) => (n * STEP >= ms ? full : paint(n * STEP / ms)))).png() }, truth: { ms, least: ms - 40, most: ms + set.off } };
  },
  judge(answer, truth) { if (typeof answer !== 'number' || !Number.isFinite(answer) || answer < 0) return { form: false }; return { right: answer >= truth.least && answer <= truth.most, off: Math.round(answer - truth.ms) }; },
  solve: truth => Math.round((truth.least + truth.most) / 2),
  guess: (view, rng) => rng.int(1500, view.signal ? view.signal.frames * view.signal.step : 10000),
};
