/** One box to tick. What decides is how it was ticked: the answer itself is worth nothing. */
export default {
  id: 'check-box', group: 'silent', mode: 'check', skills: ['steer'], senses: [], instead: null, atLeast: 600,
  like: { 'Searles et al., USENIX Security 2023': 'checkbox with a look at behaviour' },
  levels: [1, 2, 3, 4, 5].map(n => ({ moves: n > 2 })),
  make() { return { ask: { key: 'check-box' }, view: {}, assets: {}, truth: { ticked: true } }; },
  judge: answer => (typeof answer === 'boolean' ? { right: answer } : { form: false }),
  solve: () => true,
  guess: () => true,
};
