import { words } from '../src/words.mjs';

/** A small sum, and beside it fields that no visitor sees or is told of. Whoever fills in every field a page has is found out by them. */
export default {
  id: 'trap-field', group: 'silent', mode: 'type', skills: ['see'], senses: [], instead: null, atLeast: 900,
  like: { 'W3C, Inaccessibility of CAPTCHA': 'Honeypots', 'Searles et al., USENIX Security 2023': 'field that has to stay empty' },
  // traps: hidden fields; hide: how, a list of the ways in public/style.css; told: whether their label says that they are to stay empty.
  levels: [{ traps: 1, hide: ['away'], told: true }, { traps: 1, hide: ['away'], told: false }, { traps: 2, hide: ['clear', 'small'], told: false }, { traps: 2, hide: ['clear', 'small', 'under'], told: false }, { traps: 3, hide: ['clear', 'small', 'under'], told: false }],
  make({ rng, set, lang }) {
    const a = rng.int(1, 9), b = rng.int(1, 9), names = rng.shuffle(['email', 'phone', 'website', 'company', 'address']).slice(0, set.traps);
    // Some stand before the field that is meant and some after it: "the last field" is no rule either.
    return { ask: { key: 'trap-field', values: { a, b } }, view: { kind: 'number', trap: names.map(name => ({ name, label: words(lang).ask({ key: `trap.${set.told ? 'empty' : name}` }), hide: rng.pick(set.hide), first: rng.chance(.5) })) }, assets: {}, truth: { text: String(a + b), traps: names } };
  },
  /** `client.trap` is what the page found in the hidden fields. A visitor whose page says nothing about them has not filled them. */
  judge(answer, truth, about) {
    if (typeof answer !== 'string') return { form: false };
    const got = answer.normalize('NFKC').trim(), caught = truth.traps.filter(name => String(about?.client?.trap?.[name] ?? '') !== '');
    return { right: got === truth.text && caught.length === 0, off: caught.length ? `filled ${caught.join(', ')}` : Number(got) - Number(truth.text) || null };
  },
  solve: truth => truth.text,
  guess: (_view, rng) => String(rng.int(1, 9) + rng.int(1, 9)),
};
