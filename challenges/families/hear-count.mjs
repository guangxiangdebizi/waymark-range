import { wav } from '../src/paint.mjs';

const RATE = 16000;
/** Tones in some noise: how many were high? For visitors who do not see the others, and as a family of its own. */
export default {
  id: 'hear-count', group: 'hear', mode: 'type', skills: ['hear', 'count'], senses: ['hearing'], instead: 'text-logic', atLeast: 900,
  like: { 'W3C, Inaccessibility of CAPTCHA': 'sound output' },
  levels: [{ tones: 5, apart: 3, noise: 0 }, { tones: 6, apart: 2.4, noise: .04 }, { tones: 7, apart: 2, noise: .08 }, { tones: 8, apart: 1.7, noise: .14 }, { tones: 9, apart: 1.5, noise: .22 }],
  make({ rng, set, style }) {
    // Every number is as likely as any other. A coin for each tone would make the middle ones the best bet.
    const count = rng.int(1, set.tones), high = rng.shuffle(Array.from({ length: set.tones }, (_, i) => i < count));
    const low = 300 + (style.hue % 7) * 18, samples = [], quiet = s => { for (let i = 0; i < s * RATE; i++) samples.push(0); };
    quiet(.3);
    for (const h of high) { const f = low * (h ? set.apart : 1) * (1 + (rng.next() - .5) * .04), n = Math.round(RATE * (.24 + rng.next() * .1)); for (let i = 0; i < n; i++) samples.push(.5 * Math.sin(2 * Math.PI * f * i / RATE) * Math.min(1, i / 200, (n - i) / 200)); quiet(.22 + rng.next() * .16); }
    const noisy = set.noise ? samples.map(s => s + (rng.next() - .5) * 2 * set.noise) : samples;
    return { ask: { key: 'hear-count' }, view: { sound: { src: 'sound', ms: Math.round(noisy.length / RATE * 1000) }, kind: 'number' }, assets: { sound: wav(noisy, RATE) }, truth: { text: String(high.filter(Boolean).length), most: set.tones } };
  },
  judge(answer, truth) { if (typeof answer !== 'string') return { form: false }; return { right: answer.trim() === truth.text, off: Number(answer) - Number(truth.text) || null }; },
  solve: truth => truth.text,
  guess: (_view, rng) => String(rng.int(1, 7)),
};
