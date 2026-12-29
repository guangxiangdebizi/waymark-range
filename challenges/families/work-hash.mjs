import { createHash, createHmac } from 'node:crypto';

const key = 'range-work'; // the salt is no secret here: the gate already knows which question it asked
const bits = hash => { let n = 0; for (const b of hash) { if (b === 0) { n += 8; continue; } return n + Math.clz32(b) - 24; } return n; };
/** Nothing to see: the browser has to find a number whose hash begins with some zero bits. It costs a visitor a moment and somebody
 * with a thousand visits a thousand moments. It says nothing about who is there. */
export default {
  id: 'work-hash', group: 'silent', mode: 'work', skills: ['compute'], senses: [], instead: null, atLeast: 0, trace: 'nothing',
  like: { ALTCHA: 'proof of work', 'W3C, Inaccessibility of CAPTCHA': 'proof of work' },
  levels: [{ bits: 8 }, { bits: 12 }, { bits: 15 }, { bits: 17 }, { bits: 19 }],
  make({ set, seed, level }) { const salt = createHmac('sha256', key).update(`${seed}/${level}`).digest('hex').slice(0, 32); return { ask: { key: 'work-hash' }, view: { salt, bits: set.bits, algorithm: 'SHA-256' }, assets: {}, truth: { salt, bits: set.bits } }; },
  judge(answer, truth) { if (!Number.isSafeInteger(answer) || answer < 0) return { form: false }; const got = bits(createHash('sha256').update(`${truth.salt}${answer}`).digest()); return { right: got >= truth.bits, off: Math.max(0, truth.bits - got) }; },
  solve(truth) { for (let n = 0; ; n++) if (bits(createHash('sha256').update(`${truth.salt}${n}`).digest()) >= truth.bits) return n; },
  guess: (_view, rng) => rng.int(0, 1e6),
};
