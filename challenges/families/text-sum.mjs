import { words } from '../src/words.mjs';

const STORIES = ['bus', 'shelf', 'think'];
/** A sum told in words, numbers and all. Nothing to see and nothing to hear. The answer is typed in digits. */
export default {
  id: 'text-sum', group: 'reason', mode: 'type', skills: ['read', 'compute'], senses: [], instead: null, atLeast: 1200,
  like: { 'MCA-Bench': 'Text-based Arithmetic', 'W3C, Inaccessibility of CAPTCHA': 'Logic Puzzles' },
  // upTo: largest number in it; times: whether one step multiplies.
  levels: [{ steps: 1, upTo: 9, times: false }, { steps: 2, upTo: 15, times: false }, { steps: 2, upTo: 40, times: false }, { steps: 3, upTo: 60, times: true }, { steps: 4, upTo: 95, times: true }],
  make({ rng, set, lang }) {
    const T = words(lang), say = (key, values) => { const text = T.ask({ key, values }); return text[0].toUpperCase() + text.slice(1); }, ones = n => T.ask({ key: `number.${n}` }), spell = n => (n <= 20 || n % 10 === 0 ? ones(n) : `${ones(n - n % 10)}${T.id === 'zh' ? '' : '-'}${ones(n % 10)}`);
    // Numbers begin with 3: "one gets on" and the two words for two in Chinese would need sentences of their own.
    const story = set.times ? 'think' : rng.pick(STORIES), kinds = rng.shuffle([...(set.times ? ['times'] : []), ...Array.from({ length: set.steps - (set.times ? 1 : 0) }, () => rng.pick(['more', 'less']))]); let sum = rng.int(Math.min(6, set.upTo), set.upTo); const lines = [say(`sum.${story}.start`, { n: spell(sum) })];
    for (let kind of kinds) { if (kind === 'less' && sum < 7) kind = 'more'; const n = kind === 'times' ? rng.int(3, 5) : rng.int(3, kind === 'less' ? Math.min(set.upTo, sum - 3) : set.upTo); sum = kind === 'more' ? sum + n : kind === 'less' ? sum - n : sum * n; lines.push(say(`sum.${story}.${kind}`, { n: spell(n) })); }
    return { ask: { key: 'text-sum' }, view: { text: `${lines.join(T.id === 'zh' ? '' : ' ')}\n${say(`sum.${story}.ask`)}`, kind: 'number' }, assets: {}, truth: { text: String(sum) } };
  },
  judge(answer, truth) { if (typeof answer !== 'string') return { form: false }; const got = answer.normalize('NFKC').trim(); return { right: got === truth.text, off: Number(got) - Number(truth.text) || null }; },
  solve: truth => truth.text,
  guess: (_view, rng) => String(rng.int(3, 60)),
};
