import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

/**
 * A token from somebody who vouches for the visitor, after RFC 9577 (challenge and token) and RFC 9578 (issuing), made simple: the
 * issuer and the site share a key and the token carries an HMAC. The real thing blinds the request, so that an issuer who also
 * runs a site cannot tell which token it gave; here the nonce is sent openly. Everything else is kept: the site's challenge names
 * the issuer, the origin and a value for this one question; the token holds only its digest; the issuer never sees the challenge.
 */
export const TYPE = 0xff01, ORIGIN = 'challenges.range', ISSUER = 'issuer.range'; // a type of our own, none of the registered ones
const key = randomBytes(32), keyId = createHash('sha256').update(key).digest(), spent = new Map(), hash = bytes => createHash('sha256').update(bytes).digest(), LONG = 2 + 32 + 32 + 32 + 32;
const field = value => { const bytes = Buffer.from(value), size = Buffer.alloc(2); size.writeUInt16BE(bytes.length); return Buffer.concat([size, bytes]); };
/** TokenChallenge of RFC 9577, 2.1: type, issuer, context of this one question, origin. */
export const challengeOf = (context, origin = ORIGIN) => { const type = Buffer.alloc(2); type.writeUInt16BE(TYPE); return Buffer.concat([type, field(ISSUER), Buffer.from([context.length]), context, field(origin)]).toString('base64url'); };
/** Token of RFC 9577, 2.2: type, nonce, digest of the challenge, id of the key, and what the issuer puts under it. */
export function issue({ type, nonce, digest }) {
  const n = Buffer.from(String(nonce ?? ''), 'base64url'), d = Buffer.from(String(digest ?? ''), 'base64url'); if (type !== TYPE || n.length !== 32 || d.length !== 32) return null;
  const head = Buffer.alloc(2); head.writeUInt16BE(TYPE); const body = Buffer.concat([head, n, d, keyId]); return Buffer.concat([body, createHmac('sha256', key).update(body).digest()]).toString('base64url');
}
export default {
  id: 'private-token', group: 'silent', mode: 'token', skills: ['wait'], senses: [], instead: null, atLeast: 0, trace: 'nothing',
  like: { 'RFC 9577, RFC 9578': 'Privacy Pass, simplified', 'W3C, Inaccessibility of CAPTCHA': 'Turing Tokens' },
  // seconds: how long the site takes a token for this question.
  levels: [{ seconds: 60 }, { seconds: 30 }, { seconds: 15 }, { seconds: 8 }, { seconds: 4 }],
  make({ rng, set, now }) {
    const context = Buffer.from(Array.from({ length: 32 }, () => rng.int(0, 255))), challenge = challengeOf(context);
    return { ask: { key: 'private-token' }, view: { issuer: '/issuer/token', type: TYPE, challenge }, assets: {}, truth: { challenge, until: now + set.seconds * 1000 } };
  },
  judge(answer, truth, { now }) {
    const token = typeof answer === 'string' ? Buffer.from(answer, 'base64url') : null; if (token?.length !== LONG || token.readUInt16BE(0) !== TYPE) return { form: false };
    const body = token.subarray(0, LONG - 32), nonce = token.subarray(2, 34).toString('base64url'), signed = timingSafeEqual(token.subarray(LONG - 32), createHmac('sha256', key).update(body).digest());
    // Bound to this question and to this origin at once: both are in the challenge, and only a token for its digest counts.
    const checks = { signed, 'for this challenge': token.subarray(34, 66).equals(hash(Buffer.from(truth.challenge, 'base64url'))), unspent: !spent.has(nonce), 'in time': now <= truth.until }, wrong = Object.keys(checks).filter(k => !checks[k]);
    for (const [n, until] of spent) if (until < now) spent.delete(n);
    if (signed) spent.set(nonce, truth.until + 1000); // spent with its first use, whatever that was good for; after `until` the time alone refuses it
    return { right: wrong.length === 0, off: wrong.join(', ') || null };
  },
  solve: truth => issue({ type: TYPE, nonce: randomBytes(32).toString('base64url'), digest: hash(Buffer.from(truth.challenge, 'base64url')).toString('base64url') }),
  guess: (_view, rng) => rng.id(24),
  routes: { '/issuer/token': ({ method, body }) => { const token = method === 'POST' ? issue(body) : null; return token ? { value: { token } } : { value: { error: 'no token' }, status: 400 }; } },
};
