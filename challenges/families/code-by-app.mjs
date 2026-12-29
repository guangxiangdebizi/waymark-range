import { createHmac } from 'node:crypto';

/** HOTP of RFC 4226 with the time step of RFC 6238 as its counter. */
export function codeAt(secret, step, digits = 6) { const counter = Buffer.alloc(8); counter.writeBigUInt64BE(BigInt(step)); const mac = createHmac('sha1', secret).update(counter).digest(), at = mac.at(-1) & 15; return String((mac.readUInt32BE(at) & 0x7fffffff) % 10 ** digits).padStart(digits, '0'); }
const secretOf = (truth, i) => Buffer.from(`${truth.salt}/${i}`), stepOf = (truth, now) => Math.floor(now / 1000 / truth.period), PLACES = 6;
/**
 * A code that a second device works out from the time, here a page of the range that plays the device. The step before and the step
 * after are taken too, as RFC 6238 (5.2) suggests for clocks that differ and hands that are slow; a code that was taken is not taken again.
 */
export default {
  id: 'code-by-app', group: 'elsewhere', mode: 'type', skills: ['find', 'read', 'remember'], senses: [], instead: null, atLeast: 1500,
  like: { 'RFC 6238': 'time-based one-time password', 'W3C, Inaccessibility of CAPTCHA': 'Leveraging the Multi-Device Environment' },
  // accounts: codes the device shows, one of them the right one; period: seconds a code lasts; behind: seconds the clock of the device is late.
  levels: [{ accounts: 1, period: 60, behind: 0 }, { accounts: 2, period: 30, behind: 0 }, { accounts: 3, period: 30, behind: 5 }, { accounts: 4, period: 30, behind: 12 }, { accounts: 6, period: 20, behind: 10 }],
  make({ rng, set, now }) {
    const names = rng.shuffle([...Array(PLACES).keys()]).slice(0, set.accounts).map(i => `room.${i}`), mine = rng.int(0, set.accounts - 1);
    return { ask: { key: 'code-by-app', values: { what: names[mine] } }, view: { kind: 'code', device: '/device', length: 6 }, assets: {}, truth: { salt: rng.id(20), names, mine, period: set.period, behind: set.behind * 1000, asked: now, used: null } };
  },
  judge(answer, truth, { now }) {
    if (typeof answer !== 'string') return { form: false };
    const got = answer.normalize('NFKC').replace(/\s+/g, ''), here = stepOf(truth, now), step = [here, here - 1, here + 1].find(s => codeAt(secretOf(truth, truth.mine), s) === got);
    if (step === undefined) return { right: false, off: truth.names.some((_, i) => i !== truth.mine && [here - 1, here, here + 1].some(s => codeAt(secretOf(truth, i), s) === got)) ? 'code of another account' : null };
    if (truth.used !== null && step <= truth.used) return { right: false, off: 'used before' };
    truth.used = step; return { right: true, off: step - here };
  },
  solve: (truth, _view, now = truth.asked) => codeAt(secretOf(truth, truth.mine), stepOf(truth, now - truth.behind)),
  guess: (_view, rng) => String(rng.int(0, 999_999)).padStart(6, '0'),
  routes: {
    '/device': () => ({ title: 'device', script: '/elsewhere.js' }),
    '/device/codes': ({ rows, now, T }) => {
      const truth = rows.filter(r => r.made.family === 'code-by-app').at(-1)?.made.truth; if (!truth) return { value: { codes: [] } };
      const clock = now - truth.behind; return { value: { clock, codes: truth.names.map((name, i) => ({ name: T.ask({ key: name }), code: codeAt(secretOf(truth, i), stepOf(truth, clock)), left: truth.period - Math.floor(clock / 1000) % truth.period, period: truth.period })) } };
    },
  },
};
