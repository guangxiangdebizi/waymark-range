// Three forms of an answer that the kinds of this part share, and how each is judged. What is not of the form is no answer at all.

/** Places chosen, in any order. `off` counts what was chosen wrongly and what was missed. */
export function samePlaces(answer, right) {
  if (!Array.isArray(answer) || answer.some(i => !Number.isInteger(i) || i < 0)) return { form: false };
  const got = [...new Set(answer)], off = got.filter(i => !right.includes(i)).length + right.filter(i => !got.includes(i)).length;
  return { right: off === 0, off };
}
/** A number as text. Digits of a full-width keyboard are digits. */
export function sameNumber(answer, right) {
  if (typeof answer !== 'string' || !/^\d{1,4}$/.test(answer.normalize('NFKC').trim())) return { form: false };
  const off = Number(answer.normalize('NFKC')) - right; return { right: off === 0, off };
}
export const isPoints = answer => Array.isArray(answer) && answer.length > 0 && answer.every(p => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite));
/** Points in the order of `targets`, each `within` px of its own. `off` is the largest distance. */
export function nearPoints(answer, targets, within) {
  if (!isPoints(answer)) return { form: false };
  if (answer.length !== targets.length) return { right: false };
  const off = Math.max(...answer.map(([x, y], i) => Math.hypot(x - targets[i][0], y - targets[i][1]))); return { right: off <= within, off: Math.round(off * 10) / 10 };
}
/** For `guess`: every place with the chance `p`, but never none. */
export const someOf = (n, rng, p) => { const out = [...Array(n).keys()].filter(() => rng.chance(p)); return out.length ? out : [rng.int(0, n - 1)]; };
export const anywhere = ({ w, h }, rng) => [rng.int(8, w - 8), rng.int(8, h - 8)];
