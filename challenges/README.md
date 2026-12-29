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

The runner opens real pages in Chrome through Playwright from the arena (`npm ci --prefix ../arena`; set `ARENA_CHROME` for another Chrome, and `ARENA_CHROME_ARGS=--disable-gpu` where it cannot take pictures of a page):

```bash
node run.mjs --families slide-gap,pick-things --levels 1,3,5 --seeds 10 --out ../out/first
node run.mjs --answers solve,guess --seeds 5 --out ../out/bounds
node run.mjs --touch --lang zh --epochs 0,1,2 --out ../out/phone
```

`--answers` says who thinks. `solve` knows the truth and shows that a kind can be passed and is judged rightly. `guess` is chance. `command:<program>` is a model of yours: it gets one JSON line with the question, the pictures and a screenshot, and writes one with its answer, or `null` to give up. It never gets the truth.

`--motions` says whose hand moves. `jump`, `straight` and `curve` are built in. `bank:<file>` takes recorded or generated movements, for example those of [paper/generation](../paper/generation/README.md). **The same right answer with another hand** isolates what the movement alone does.

`--needs` says which layers close the gate, for example `--needs known,form,right` for the answer alone. All layers are recorded either way. Without it every layer closes the gate but one: `learned` is a detector that was taught how people move and how the usual scripts do. It finds the built-in hands, which the rules of `motion` let through. Add it to see who would pass a site that has learned: `--needs known,owner,fresh,once,form,right,pace,motion,learned`.

An interrupted run goes on where it stopped. Runs that broke are counted apart and never as a visitor's failure.

## The same questions for every model

A model that is asked on a live page gets another screenshot each time, and a second look costs as much as the first. For comparing models, freeze a set:

```bash
node set.mjs freeze --set ../out/set1 --seeds 10 --epochs 0,1      # questions, pictures and screenshots; the key in a file of its own
MODEL_URL=http://127.0.0.1:11434/v1 MODEL_NAME=... node set.mjs ask --set ../out/set1 --as mymodel --answers "command:node models/chat.mjs"
node set.mjs ask --set ../out/set1 --as guess --answers guess
node set.mjs score --set ../out/set1                               # scores.md and scores.csv
```

- Every question is asked once. What has an answer is not asked again, and an error of the service is not an answer.
- `manifest.json` names both files with their digests, the commit and the browser. A score is refused when a question no longer comes out of its seed the way it was frozen.
- The mean gives every kind the same weight, and its interval draws whole kinds, because questions of one kind stand or fall together. Two models are compared on the same questions.
- `models/chat.mjs` speaks OpenAI's chat format, which many services and local programs understand. It uses the same words for every model. It cannot hear, so it gives up on sounds, and the score says how often.
- A model should fail at the challenge and not at its form. Films are sent frame by frame, small pictures enlarged, positions asked for from 0 to 1000 across and down. `0` for a list of one is taken as `[0]`. The log keeps what the model said beside what was made of it. `MODEL_OPTIONS` adds fields to the request, for example `{"temperature":0}`.

## The same answers from different hands

Let hands take the answers to the form. One line for each pair of answer and hand:

```bash
node run.mjs --set ../out/set1 --answers set:../out/set1/mymodel,solve --motions curve,bank:people.json,bank:generated.json --out ../out/cross
```

The rules of the gate are the simple end of the scale. Detectors that are taught on what this run recorded are the other end:

```bash
python ../paper/generation/study.py judge --out ../out/e4 --traces ../out/cross/traces.jsonl --tag challenges
```

A bank is divided by the people it was recorded from, and a kind of challenge is only given movements of one part. So a detector is judged on kinds and people that it was not taught on.

## Agents that act on the page themselves

On paper a model says where the gap is. On the page it has to drag the knob, look, and correct itself, and a film does not wait for it. The distance between the two says how much is lost between knowing and doing.

In the browser of the range, an agent gets a picture of the page and says one thing to do a turn: click, drag, press now and let go later, hold, type, scroll, watch several pictures in a row, or give up. It is given no elements, no question as text and no truth.

```bash
MODEL_URL=... MODEL_NAME=... node run.mjs --set ../out/set1 --answers "acts:node models/agent.mjs" --as mymodel --steps 20 --out ../out/acts
```

An agent with a browser of its own, for example Waymark with a model behind it, gets addresses instead:

```bash
node server.mjs --set ../out/set1 --visits ../out/agents     # GET /visits?as=myagent lists what myagent has not answered yet
node run.mjs --report --out ../out/agents                    # how far everybody came, layer by layer
```

`node set.mjs score --set ../out/set1 --visits ../out/acts,../out/agents` puts both beside the answers on paper, on the same questions. The first answer counts. An address names a question by its digest and never by its seed. There are 15 minutes for an answer unless `--within` gives other seconds; the time taken is recorded.

## People on the same questions

```bash
node server.mjs --study ../out/people --set ../out/set1 --hosts name.example    # people take part at /study; without --set, on questions of their own
node people.mjs ../out/people                                                  # who did what, by kind and level
node set.mjs score --set ../out/set1 --people ../out/people                    # people beside the models
```

Each person agrees first, gets each kind at most once, may skip, says how hard it was, and can take everything back with a code. Movements are kept only for those who agree to that in a box of its own. The questions that fewest people have seen come first. Names, addresses and mail are not asked for. The server itself listens on this computer only: putting it before other people takes a proxy of yours, and whatever your institution asks for before a study.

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

Levels are ordered by their numbers, not by how hard people found them: no people have been measured here yet, and no model's result is published here. The rules in `src/behaviour.mjs` are simple and public; learned detectors read the same traces in `paper/generation`. Sounds are tones, not speech. A right answer by `solve` is a test of the range and must not be reported as somebody's success.
