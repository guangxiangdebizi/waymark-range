/** A button to be held down: until its bar is full, and from level 3 for a time that the words give and nothing on the page shows. */
export default {
  id: 'hold-button', group: 'move', mode: 'hold', skills: ['steer', 'wait'], senses: [], instead: null, atLeast: 700,
  like: { 'Open CaptchaWorld': 'Hold Button' },
  // `from` and `to` bound the time in ms, with words in steps of half a second; `off` is how much too long or, without a bar, too short is let pass.
  // The times lie far enough apart that always holding for the same time is right in less than a quarter of the cases.
  levels: [{ from: 1500, to: 5500, bar: true, off: 750 }, { from: 2500, to: 7000, bar: true, off: 700 }, { from: 2000, to: 8000, bar: false, off: 700 }, { from: 2000, to: 10000, bar: false, off: 700 }, { from: 3000, to: 14000, bar: false, off: 700 }],
  make({ rng, set }) {
    const ms = set.bar ? rng.int(set.from, set.to) : set.from + 500 * rng.int(0, (set.to - set.from) / 500);
    // With a bar the page has to know the time to draw it. Without one it is not told: the words are all there is.
    return { ask: set.bar ? { key: 'hold-button' } : { key: 'hold-button.time', values: { n: ms / 1000 } }, view: set.bar ? { ms, shows: 'bar' } : { shows: 'nothing' }, assets: {}, truth: { ms, least: set.bar ? ms - 40 : ms - set.off, most: ms + set.off } };
  },
  judge(answer, truth) { if (typeof answer !== 'number' || !Number.isFinite(answer) || answer < 0) return { form: false }; return { right: answer >= truth.least && answer <= truth.most, off: Math.round(answer - truth.ms) }; },
  solve: truth => Math.round((truth.least + truth.most) / 2),
  guess: (view, rng) => (view.ms ? view.ms + rng.int(-1500, 1500) : rng.int(2000, 10000)),
};
