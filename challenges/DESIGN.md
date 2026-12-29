# Challenge range: contract

[Simplified Chinese](DESIGN.zh-CN.md) · [How to run it](README.md)

A challenge here is a question a site puts before it lets a form through. The range holds many kinds of them, all made up for it, on this computer only. It measures how far a visitor, an agent or a model gets, and **where** it stops: at seeing, answering, acting, or at the gate behind the answer.

## Two directions

**Across.** One file in `families/` for each kind. Groups: `read`, `choose`, `point`, `move`, `count`, `reason`, `motion`, `hear`, `silent`, `elsewhere`. `like` names the kinds of published benchmarks that a family answers to, so that gaps are visible (`node run.mjs --coverage`).

**Down.** Each kind has five levels with their numbers written in the file before any result is known. A look that changes with the epoch: ground, colours, shape of the piece, disturbance; the question stays. Two languages. A mouse, a finger or the keyboard. Another sense for whoever cannot use the first (`instead`). And nine layers between the question and an open gate, plus five between the token and the form:

| Layer | Holds when |
|---|---|
| `known` | the range asked this question |
| `owner` | the same visitor answers who was asked |
| `fresh` | the time to answer is not over |
| `once` | it was not passed before, and tries are left |
| `form` | the answer has the form of an answer |
| `right` | the answer is right |
| `pace` | it took no less time than the kind needs at least |
| `motion` | the events on the way show none, or few, of the signs in `src/behaviour.mjs` |
| `learned` | its movements are not like those of a script, says a detector (`src/learned.mjs`). [gate.py](../paper/generation/gate.py) taught it on 73 people against six scripts, and set its limits so that one visit of a person in a hundred is taken for a script. It has seen no generator. It closes the gate only if `--needs` names it. Nothing is said about a finger, a line to be drawn, or taps against the clock |
| `signed`, `unspent`, `in time`, `same session`, `same action` | the token is ours, unused, not too old, and used by whom and for what it was given |

All layers are recorded for every answer, also after one has failed. `--needs` says which of them close the gate; the others are still written down. So "answered right, gate closed" can be told from "answered wrong".

## A family

`export default` one object, or a list of them.

| Field | Meaning |
|---|---|
| `id`, `group`, `mode` | name in kebab-case; one of `GROUPS`; one of `MODES` in `src/families.mjs` |
| `skills`, `senses`, `instead` | what a visitor has to do (from `SKILLS`); `['sight']`, `['hearing']`, both or none; the id of a family for whoever lacks that sense, `null` for none needed. Follow it and it ends at words: from seeing to hearing, from hearing to a question told in text, which a screen reader or a line of braille is enough for |
| `like` | `{ 'benchmark': 'its name for the kind' }` |
| `levels` | five objects; higher is harder for the reason the numbers name |
| `atLeast` | least ms a person needs, default 400 |
| `trace` | `'nothing'` if no movement is expected |
| `make({ rng, level, set, style, lang, seed, now })` | `set` is the entry of `levels`. Gives `{ ask: { key, values }, view, assets, truth }` |
| `judge(answer, truth, { took, trace, now, session, id, client })` | `{ right, off }`; `{ form: false }` if it is no answer at all. `off` says how far off, where that has a meaning |
| `solve(truth, view, now)` | a right answer. The driver acts it out in a browser to show that the kind can be solved and is judged rightly. If the answer lives on another page (`mail`, `device`), the driver opens that page and goes on only when it can be read there |
| `guess(view, rng)` | an answer by somebody who does not look, as good as chance gets: from `view` alone |
| `routes` | paths of its own on the site, for an issuer, an inbox, a second device: `{ '/path': ({ method, body, now, T, rows }) => ({ value, status }) }` for JSON or `{ page, script }` for a page with the title `page.<page>Title`. `rows` is what this visitor was asked and nobody else |

Rules that the tests hold every family to:

1. The same numbers give the same bytes. All chance comes from `rng`.
2. `view` and `assets` never hold the answer: no text of it, no order, no count, no file name that gives it away. Pictures are painted on the server (`src/paint.mjs`), sounds are made there.
3. `solve` is right at every level, for a hundred seeds. A blind guess is not, apart from the chance the report states.
4. No answer is much more common than the others: always giving the most common one must not do better than chance does.
5. Nothing looks like a product of somebody: no logo, no name, no copied layout or picture. Fonts, shapes and things come from `src/shapes.mjs` or are drawn in the family.
6. All text comes from `i18n/en.json`, `i18n/zh.json` and the parts beside them (`en.<part>.json`), with the same keys in both languages: `name.<id>` and the keys of `ask`. A value of `ask.values` that is a key is put in the visitor's language.
7. A kind that is about motion shows its answer in no single frame, and the number of its frames does not hint at it. `test/motion.test.mjs` reads the frames back and compares them inside and outside of what is hidden.

## Answers by mode

`p` stands for a picture: `{ src, w, h }`, or frames under one another `{ src, w, h, frames, step, wait?, once? }` made with `sheet`. A film with `once` begins when it can be seen and gets a button to see it again. `src` is a name in `assets`. Positions are pixels of the picture, whatever size it is shown at.

| Mode | `view` | Answer |
|---|---|---|
| `type` | `picture: p` and/or `sound: { src }` and/or `text`, `kind: 'text' \| 'number' \| 'code'`; `mail` or `device`: path of the page where the answer is, `resend`: path that sends it anew; `trap: [{ name, label, hide, first }]`: hidden fields, their content reaches `judge` as `client.trap` | string |
| `pick` | `tiles: [p or { say }]`, `columns`; or `board: { picture: p, columns, rows }` with cells over one picture; `many`, `none: true` if nothing may fit; `show: p` for a picture to compare with; `sound`, `text` | list of places, counted from 0 by rows |
| `point` | `picture: p`, `count` if it is known | `[[x, y], ...]` in order |
| `slide` | one of `back: p, piece: { src, w, h }, track: [[x, y], ...], turns`; `turning: { src, w, h, turns }`; `frames: p` | 0 to 1 along the way |
| `drag` | `back: p`, `items: [{ src, w, h, x, y }]` | middle of every item, `[[x, y], ...]` |
| `swap` | `tiles: [p]`, `columns`; two are exchanged at a time | which tile is at each place |
| `hold` | `signal: p`, a film that runs while the button is held; nothing if the words give the time | ms held |
| `trace` | `picture: p`, `start: [x, y]` | points of the line |
| `react` | `picture: p` with frames; the keys 1 to 9 press the middle of the ninths of the picture | `[[ms, x, y], ...]` since the start |
| `check`, `work` | see `check-box`, `work-hash` | true, a number |
| `token` | `issuer`: path, `type`, `challenge`; the page sends the issuer a nonce and the digest of the challenge | what the issuer gave |
