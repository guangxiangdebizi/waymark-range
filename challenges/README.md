# Challenge range

[Simplified Chinese](README.zh-CN.md) · [Contract for a kind of challenge](DESIGN.md) · [Range](../README.md)

An agent finds the gap, drags the piece into it, and the form still does not go through. Did it miss, was it too quick, did its movement give it away, or was the token used twice? Most published benchmarks score the answer. This range scores every step between the question and the receipt, for many kinds of challenge, on made-up pages on your own computer.

Every challenge is drawn or composed here from a seed. None is a copy of a provider's, none talks to one, and a result says nothing about how often anybody would pass on a real site.

## Look at it

Node 22.13 or later, no dependencies:

```bash
cd challenges
node server.mjs            # prints an address on this computer
```

The first page lists all kinds. Choose a level (1 to 5), an epoch (how challenges look at that time) and a seed. `node run.mjs --list` prints the same list, `node run.mjs --coverage` compares it with the kinds in Open CaptchaWorld, MCA-Bench, MirrorCAPTCHA and Next-Gen CAPTCHAs.

## Measure

The runner opens real pages in Chrome through Playwright from the arena (`npm ci --prefix ../arena`; set `ARENA_CHROME` for another Chrome):

```bash
node run.mjs --families slide-gap,pick-things --levels 1,3,5 --seeds 10 --out ../out/first
node run.mjs --answers solve,guess --seeds 5 --out ../out/bounds
node run.mjs --touch --lang zh --epochs 0,1,2 --out ../out/phone
```

`--answers` says who thinks. `solve` knows the truth and shows that a kind can be passed and is judged rightly. `guess` is chance. `command:<program>` is a model of yours: it gets one JSON line with the question, the pictures and a screenshot, and writes one with its answer, or `null` to give up. It never gets the truth.

`--motions` says whose hand moves. `jump`, `straight` and `curve` are built in. `bank:<file>` takes recorded or generated movements, for example those of [paper/generation](../paper/generation/README.md). **The same right answer with another hand** isolates what the movement alone does.

`--needs` says which layers close the gate, for example `--needs known,form,right` for the answer alone. All layers are recorded either way.

An interrupted run goes on where it stopped. Runs that broke are counted apart and never as a visitor's failure.

## Read the result

| Column | Meaning |
|---|---|
| answered right | the answer was right, whatever happened to it afterwards |
| gate opened | all needed layers held |
| form sent | the token was accepted and the site has the message |
| right, but closed by | how many right answers failed, and at which layer |

`results.jsonl` has a row for each visit with every layer. `traces.jsonl` has the movements, in pixels within the box and without any key's name. Both stay on your computer.

## Over time

A site does not stand still, and neither does a visitor:

- `--epoch-days 7` on the server gives challenges another look every seven days, from the calendar. In a run, `--epochs 0,1,2,3` asks for them directly. A solver that learned one look can so be measured on the next.
- `/form?plan=rising` asks for nothing at first, then more with every closed gate. `plan=adaptive` never repeats a kind and moves the level with the visitor's record. `plan=fixed` is for measuring. A plan with a seed takes the same way again.
- An answer after its time, a second use of a token and a token from another session are layers of their own.

## Limits

Levels are ordered by their numbers, not by how hard people found them: no people have been measured here yet. The rules in `src/behaviour.mjs` are simple and public; learned detectors read the same traces in `paper/generation`. Sounds are tones, not speech. A right answer by `solve` is a test of the range and must not be reported as somebody's success.
