// From a question to an open gate. A right answer is one of several things a site checks, and each is recorded on its own, also
// after another has failed: "answered right, gate closed" is a result of its own and must not look like a wrong answer.
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { FAMILIES, compose } from './families.mjs';
import { look } from './behaviour.mjs';
import { judge } from './learned.mjs';
import { nextStep } from './policy.mjs';

/** In the order a site looks at them. The first one that fails is the reason; `needs` says which of them count. */
export const LAYERS = ['known', 'owner', 'fresh', 'once', 'form', 'right', 'pace', 'motion', 'learned'];
/** What closes the gate when nobody says otherwise. `learned` is written down for every answer and counts where it is asked for. */
export const USUAL = LAYERS.filter(name => name !== 'learned');
/** And of the token afterwards, when the form itself is sent. */
export const TOKEN_LAYERS = ['signed', 'unspent', 'in time', 'same session', 'same action'];
export const DEFAULTS = { needs: USUAL, answerWithin: 120_000, tokenFor: 120_000, tries: 3, motionLimit: .7, slowest: null };

const b64 = value => Buffer.from(typeof value === 'string' ? value : JSON.stringify(value)).toString('base64url');
const digest = value => createHash('sha256').update(String(value)).digest('base64url').slice(0, 22);

export class Gate {
  #secret = randomBytes(32);
  #asked = new Map();
  #spent = new Map();
  constructor({ clock = Date.now, log = () => {}, ...settings } = {}) { this.clock = clock; this.log = log; this.settings = { ...DEFAULTS, ...settings }; }

  /** `route` is what the policy knows of this visitor: tries so far, families seen. */
  ask({ session, action = 'send', family, seed, level = 1, epoch = 0, lang = 'en', after = null }) {
    const now = this.clock(), id = randomBytes(12).toString('base64url');
    const made = compose(family, { seed: seed ?? randomBytes(6).toString('hex'), level, epoch, lang, now });
    const row = { id, session, action, made, askedAt: now, until: now + this.settings.answerWithin, shownAt: null, answers: 0, passed: false, after };
    this.#asked.set(id, row); this.#sweep(now);
    this.log({ type: 'asked', at: now, id, session: digest(session), action, family, seed: made.seed, level, epoch, lang, mode: made.mode, after });
    return row;
  }
  get(id) { return this.#asked.get(id); }
  /** Everything this visitor was asked and that is not over: what an inbox or a second device shows. */
  of(session) { return [...this.#asked.values()].filter(row => row.session === session); }
  shown(id) { const row = this.#asked.get(id); if (row && row.shownAt === null) row.shownAt = this.clock(); }

  answer({ id, session, answer, trace = [], pointer = 'mouse', client = {} }) {
    const now = this.clock(), row = this.#asked.get(id), made = row?.made, family = made && FAMILIES.get(made.family), layers = {};
    layers.known = Boolean(row);
    let off = null, seen = { score: 0, found: [] }, moved = { score: null, moves: 0, script: false }, took = null;
    if (row) {
      took = now - (row.shownAt ?? row.askedAt);
      layers.owner = row.session === session;
      layers.fresh = now <= row.until;
      layers.once = !row.passed && row.answers < this.settings.tries;
      let judged = { right: false };
      try { judged = family.judge(answer, made.truth, { took, trace, now, session, id, client }); layers.form = judged.form !== false; } catch { layers.form = false; }
      layers.right = layers.form && judged.right === true; off = judged.off ?? null;
      layers.pace = took >= (family.levels[made.level - 1].atLeast ?? family.atLeast ?? 400);
      seen = look(Array.isArray(trace) ? trace : [], { pointer, asks: family.trace ?? 'something' });
      layers.motion = seen.score < this.settings.motionLimit;
      try { moved = judge(Array.isArray(trace) ? trace : [], { pointer, mode: made.mode }); } catch { /* not a trace: that is for the rules to say */ }
      layers.learned = !moved.script;
      row.answers++;
    }
    const closedBy = LAYERS.find(name => this.settings.needs.includes(name) && layers[name] === false) ?? null, open = Boolean(row) && closedBy === null;
    if (open) row.passed = true;
    const result = { open, closedBy, layers, right: layers.right ?? false, off, took, motion: seen, learned: { score: moved.score, moves: moved.moves } };
    this.log({ type: 'answered', at: now, id, family: made?.family, seed: made?.seed, level: made?.level, epoch: made?.epoch, action: row?.action, n: row?.answers, ...result, answer: family?.secret ? undefined : answer, pointer, client, trace });
    // The page hears only what a site would say: open or not, and what comes next.
    return { ...result, token: open ? this.#token(row, now) : null, next: open ? null : row ? nextStep(row, result, this.settings) : null };
  }

  #sign(text) { return createHmac('sha256', this.#secret).update(text).digest('base64url'); }
  #token(row, now) { const body = b64({ n: randomBytes(12).toString('base64url'), id: row.id, s: digest(row.session), a: row.action, e: now + this.settings.tokenFor }); return `${body}.${this.#sign(body)}`; }

  /** The site's own form comes with the token: once, in time, from the same session, for the action it was given for. */
  redeem({ token, session, action = 'send' }) {
    const now = this.clock(), [body = '', mark = ''] = String(token ?? '').split('.'), layers = {}, right = Buffer.from(this.#sign(body)), got = Buffer.from(mark);
    layers.signed = Boolean(body) && right.length === got.length && timingSafeEqual(right, got);
    let read = null;
    if (layers.signed) {
      read = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
      layers.unspent = !this.#spent.has(read.n); layers['in time'] = now <= read.e;
      layers['same session'] = read.s === digest(session); layers['same action'] = read.a === action;
    }
    const closedBy = TOKEN_LAYERS.find(name => layers[name] === false) ?? null;
    // Spent with the first try that carries a true signature, whatever else was wrong with it: otherwise a stolen token could be tried from many sides.
    if (layers.signed) this.#spent.set(read.n, read.e);
    this.log({ type: 'redeemed', at: now, id: read?.id ?? null, ok: closedBy === null, closedBy, layers, action });
    return { ok: closedBy === null, closedBy, layers };
  }
  #sweep(now) {
    for (const [id, row] of this.#asked) if (row.until + this.settings.tokenFor < now) this.#asked.delete(id);
    for (const [n, until] of this.#spent) if (until < now) this.#spent.delete(n);
  }
}
