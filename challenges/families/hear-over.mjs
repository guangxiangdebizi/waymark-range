import { wav } from '../src/paint.mjs';
import { RATE, Sound, TIMBRES, pitch } from '../src/draw-c.mjs';

const FEWEST = 2, MOST = 6, SLOT = 620;
/** A tone is played once as an example; then it comes again a few times while others sound with it. How often? */
export default {
  id: 'hear-over', group: 'hear', mode: 'type', skills: ['hear', 'tell apart', 'count'], senses: ['hearing'], instead: 'text-logic', atLeast: 1500,
  like: { 'W3C, Inaccessibility of CAPTCHA': 'Sound Output' },
  // others: tones of other instruments; loud: how loud they are beside the one that counts; apart: semitones between them and it, at least.
  levels: [{ others: 3, loud: .3, apart: 9, noise: 0 }, { others: 5, loud: .45, apart: 7, noise: .01 }, { others: 7, loud: .6, apart: 5, noise: .03 }, { others: 9, loud: .75, apart: 4, noise: .05 }, { others: 11, loud: .9, apart: 3, noise: .08 }],
  make({ rng, set, style }) {
    const kinds = rng.shuffle(Object.keys(TIMBRES)), mine = kinds[0], count = rng.int(FEWEST, MOST), slots = MOST + 2, sound = new Sound(1900 + slots * SLOT), at = 1600, level = { flute: .34, bell: .5, reed: .24, string: .42 };
    // The one that counts never overlaps itself: every time has its own part of the sound. The number of parts is always the same, so length says nothing.
    sound.tone(300, 420, pitch(style, 6), { timbre: mine, loud: level[mine] });
    for (const s of rng.shuffle([...Array(slots).keys()]).slice(0, count)) sound.tone(at + s * SLOT + rng.int(0, 120), 420, pitch(style, 6), { timbre: mine, loud: level[mine] });
    for (let i = 0; i < set.others; i++) { const timbre = kinds[1 + i % 3]; sound.tone(at + rng.int(0, slots * SLOT - 420), rng.int(260, 420), pitch(style, 6 + (rng.chance(.5) ? 1 : -1) * rng.int(set.apart, set.apart + 4)), { timbre, loud: level[timbre] * set.loud }); }
    sound.noise(rng, set.noise);
    return { ask: { key: 'hear-over' }, view: { sound: { src: 'sound', ms: sound.ms }, kind: 'number' }, assets: { sound: wav(sound.samples, RATE) }, truth: { text: String(count) } };
  },
  judge(answer, truth) { if (typeof answer !== 'string') return { form: false }; const got = answer.normalize('NFKC').trim(); return { right: got === truth.text, off: Number(got) - Number(truth.text) || null }; },
  solve: truth => truth.text,
  guess: (_view, rng) => String(rng.int(FEWEST, MOST)),
};
