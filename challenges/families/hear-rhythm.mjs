import { wav } from '../src/paint.mjs';
import { RATE, Sound, pitch } from '../src/draw-c.mjs';

/** Short and long tones, written down as 1 and 2. */
export default {
  id: 'hear-rhythm', group: 'hear', mode: 'type', skills: ['hear', 'remember'], senses: ['hearing'], instead: 'text-logic', atLeast: 1500,
  like: { 'W3C, Inaccessibility of CAPTCHA': 'Sound Output' },
  // times: how many times as long as a short tone a long one is; wobble: how much a tone may be longer or shorter than it should.
  levels: [{ tones: 3, times: 4, wobble: 0, noise: 0 }, { tones: 4, times: 3.5, wobble: .05, noise: .03 }, { tones: 5, times: 3, wobble: .08, noise: .06 }, { tones: 6, times: 2.6, wobble: .1, noise: .1 }, { tones: 7, times: 2.2, wobble: .1, noise: .16 }],
  make({ rng, set, style }) {
    const long = Array.from({ length: set.tones }, () => rng.chance(.5)); if (new Set(long).size === 1) long[rng.int(0, set.tones - 1)] = !long[0]; // one of each at least, or nobody could say what is long
    const last = long.map(l => 140 * (l ? set.times : 1) * (1 + (rng.next() - .5) * 2 * set.wobble)), sound = new Sound(400 + set.tones * (300 + 140 * set.times * (1 + set.wobble))), f = pitch(style, rng.int(2, 9)); let at = 300; // the sound is as long as if all tones were long: its length must not say how many are
    for (const ms of last) { sound.tone(at, ms, f, { timbre: 'reed', loud: .42 }); at += ms + 300; }
    sound.noise(rng, set.noise);
    return { ask: { key: 'hear-rhythm' }, view: { sound: { src: 'sound', ms: sound.ms }, kind: 'number', length: set.tones }, assets: { sound: wav(sound.samples, RATE) }, truth: { text: long.map(l => (l ? 2 : 1)).join('') } };
  },
  judge(answer, truth) { if (typeof answer !== 'string') return { form: false }; const got = answer.normalize('NFKC').replace(/[\s,.-]+/g, ''); return { right: got === truth.text, off: [...truth.text].filter((c, i) => got[i] !== c).length }; },
  solve: truth => truth.text,
  guess: (view, rng) => Array.from({ length: view.length }, () => rng.pick(['1', '2'])).join(''),
};
