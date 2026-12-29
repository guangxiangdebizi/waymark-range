# E4 · Can a generator pass for a hand, and for how long?

[Simplified Chinese](README.zh-CN.md) · [Paper experiments](../README.md) · [Design](../../analyzer/docs/02-experiment-design.md)

A generator that fools yesterday's detector has shown little: the detector can learn as well. Here both sides learn in turn. A generator is judged only by detectors that are **taught from nothing against it**, on people neither side has met, and by the strongest of five kinds. What the old detector would have said is reported beside it, because the distance between the two is the finding.

Scope: the operator's own range and public recordings. No site is contacted, no result of a third-party detector is used, and nothing here is wired into a browser product. Detectors are a result as much as generators are: every round leaves both.

## Who teaches whom

| People | Share | Use |
|---|---:|---|
| `generator` | 40% | teach the generators and the critics inside their training |
| `detector` | 40% | teach and test the detectors, five folds by person |
| `sealed` | 20% | opened once for each named milestone, and that is written down |

| Arm | What it is |
|---|---|
| `jump`, `straight`, `minimum jerk` | no model, a line, the textbook curve |
| `waymark` | the planner of a Waymark checkout, asked through `waymark.mts` |
| `another person` | a recorded movement turned and stretched to fit |
| `flow` | learns people's movements only |
| `gan` | the same network against critics only |
| `adversarial-1..3` | goes on from `flow` with people's movements, critics, distributions and variety; each round meets new critics |
| `people again` | the same people drawn twice: a detector must find nothing |
| `as recorded` | people without our display: shows what the way of recording alone gives away |

All arms go the ways of the same people, through the same display: whole pixels, one event a frame. Otherwise a detector learns the pipeline.

## Run

Python 3.11 or newer; a GPU with 4 GB makes it an evening instead of a week.

```bash
cd paper/generation
python -m pip install -r requirements.txt     # torch for your GPU: see pytorch.org
python people.py mousetask MouseTask_dataset.json.gz --out ../../out/people
A="--people ../../out/people --out ../../out/e4"
python study.py teach $A --arm flow
python study.py teach $A --arm gan
for r in 1 2 3; do python study.py teach $A --arm adversarial --round $r; done
python study.py move  $A --waymark ../../../waymark-browser
python study.py judge $A
```

Then through a real browser, because a page is told something else than what was sent. People's movements take the same way:

```bash
python study.py paths $A && node replay.mjs --paths ../../out/e4/paths.jsonl --out ../../out/e4/seen.jsonl
python study.py judge $A --moves ../../out/e4/seen.jsonl --tag browser
```

`study.py bank` writes the movements for the [challenge range](../../challenges/README.md), where the same right answer is given by different hands; `study.py judge --traces` then judges what that run recorded. `keys.py` does the same for typing: how long keys are held and when the next one goes down. `sealed --milestone NAME`, for both, is for the end.

`gate.py teach` makes the small detector that the challenge range carries itself (`learned.json`, the `learned` layer of its gate). It knows the people who also taught the generators and six movements that nobody learned, but no generator, so that it can be tried on all of them. `gate.py weigh --traces` says what it finds in a run.

## Read

- **auc** 0.5: the detector cannot tell; 1.0: it always can. The interval is over persons, not over movements.
- **found_at_5**: share found by a limit that 5% of people pass, chosen on people set aside.
- `taught_on` = `shown`: the detector knew this generator. `taught_on` ≠ `shown`: what it says about one it never met.
- **visit**: what a detector said of six movements, averaged. A site sees more than one.
- **For how long** is in `...-soon.csv`: the same after 1, 2, 3 and 6 movements of a visit, or 1, 2, 5 and 10 pieces of a typist. `how` = `mean` averages what was said of each piece. `how` = `hand` is a detector taught on the pieces together: how much every number varies from piece to piece. Movements that pass one by one need not pass as one person.
- `shapes` in the JSON: distance of each measurable number from people's, beside the distance between two halves of the people.
- `copies` in `moves.json`: share of movements closer to a recorded one than 1% of people's are. Well above 0.01 means learned by heart.

## Data

Pointer: Freihaut and Göritz, [Study-Data: Longitudinal Study about the relationship between computer mouse usage and emotional states](https://zenodo.org/records/6559329), CC BY 4.0. Only times and positions of the click task are read, no personal data. Typing: Dhakal, Feit, Kristensson and Oulasvirta, [136M Keystrokes](https://userinterfaces.aalto.fi/136Mkeystrokes/), CHI 2018, free for research and non-commercial use with attribution; kept are kind, hand and row of a key, not which key. Neither data nor trained models are in this repository.

Recordings of this range go in with `python people.py range <folder of range_analyzer learn>`. Only people who ticked the separate box for generating are read.

## Limits

One click task on one website, with a mouse, recorded in 2021. The targets' size is not in the file, so no arm knows it. Between two clicks only: when to move and where to is somebody else's decision, and a detector of whole sessions sees that too. Touch has no public counterpart here and waits for recordings of this range. A result against these five detectors says nothing about a product's.
