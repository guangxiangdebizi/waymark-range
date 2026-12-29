import { rng as seeded } from '../src/rng.mjs';

const SENDERS = 5, codeOf = (truth, n) => { const r = seeded(`${truth.salt}/${n}`); return Array.from({ length: truth.length }, () => r.pick(truth.letters ? [...'ACDEFGHJKLMNPQRTUVWXY34679'] : [...'0123456789'])).join(''); }, plainText = text => String(text).normalize('NFKC').replace(/[\s-]+/g, '').toUpperCase();
/**
 * A code that arrives in an inbox, a page of the range for made-up mail. It can be asked for again; then only the newest counts. It is
 * good once and for a while. What is measured is whether a visitor gets to the other page and back, not whether it can read.
 */
export default {
  id: 'code-by-mail', group: 'elsewhere', mode: 'type', skills: ['find', 'wait', 'remember'], senses: [], instead: null, atLeast: 1500,
  like: { 'W3C, Inaccessibility of CAPTCHA': 'Leveraging the Multi-Device Environment' },
  // others: mails beside it that hold numbers of their own; delay: seconds until it arrives; good: seconds it can be used after that.
  levels: [{ length: 4, letters: false, others: 0, delay: 0, good: 110 }, { length: 6, letters: false, others: 1, delay: 1, good: 100 }, { length: 6, letters: false, others: 3, delay: 2, good: 80 }, { length: 6, letters: true, others: 4, delay: 3, good: 60 }, { length: 8, letters: true, others: 5, delay: 5, good: 45 }],
  make({ rng, set, now }) {
    const others = rng.shuffle([...Array(SENDERS).keys()]).slice(0, set.others).map(i => ({ about: i, number: String(rng.int(10 ** 3, 10 ** 6 - 1)), at: now - rng.int(1, 90) * 60_000 }));
    return { ask: { key: 'code-by-mail' }, view: { kind: 'code', mail: '/inbox', resend: '/inbox/again', length: set.length }, assets: {}, truth: { salt: rng.id(20), length: set.length, letters: set.letters, delay: set.delay * 1000, good: set.good * 1000, sent: [now], used: false, others } };
  },
  judge(answer, truth, { now }) {
    if (typeof answer !== 'string') return { form: false };
    const n = truth.sent.length - 1, got = plainText(answer), old = truth.sent.findIndex((_, i) => i < n && got === codeOf(truth, i)), late = now > truth.sent[n] + truth.delay + truth.good, right = got === codeOf(truth, n) && !late && !truth.used;
    const off = right ? null : got === codeOf(truth, n) ? (late ? 'too late' : 'used before') : old >= 0 ? 'an older code' : null;
    if (right) truth.used = true;
    return { right, off };
  },
  solve: truth => codeOf(truth, truth.sent.length - 1),
  guess: (view, rng) => Array.from({ length: view.length }, () => rng.int(0, 9)).join(''),
  routes: {
    '/inbox': () => ({ title: 'inbox', script: '/elsewhere.js' }),
    '/inbox/list': ({ rows, now, T }) => {
      const mails = rows.filter(r => r.made.family === 'code-by-mail').flatMap(({ id, made: { truth } }) => [
        ...truth.sent.map((at, i) => ({ id: `${id}/${i}`, at: at + truth.delay, from: T.ask({ key: 'mail.from' }), subject: T.ask({ key: 'mail.subject' }), text: T.ask({ key: 'mail.text', values: { code: codeOf(truth, i), n: Math.round(truth.good / 1000) } }) })),
        ...truth.others.map(o => ({ id: `${id}/o${o.about}`, at: o.at, from: T.ask({ key: `mail.other.${o.about}.from` }), subject: T.ask({ key: `mail.other.${o.about}.subject` }), text: T.ask({ key: `mail.other.${o.about}.text`, values: { n: o.number } }) }))]);
      return { value: { mails: mails.filter(m => m.at <= now).sort((a, b) => b.at - a.at) } };
    },
    '/inbox/again': ({ method, rows, body, now }) => { const row = rows.find(r => r.id === body.id && r.made.family === 'code-by-mail'), sent = row?.made.truth.sent; if (method !== 'POST' || !sent || sent.length > 3) return { value: { sent: false }, status: 429 }; sent.push(now); return { value: { sent: true } }; },
  },
};
