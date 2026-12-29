# Paper experiments

[Simplified Chinese](README.zh-CN.md) · [Waymark Range](../README.md) · [Methods and limits](../docs/experiments.md)

Start with the claim, not the easiest number to collect. A smaller snapshot text field can coexist with a larger full reply. Fewer replies can reduce tool traffic without reducing model usage. A lower bill can result from giving up earlier. Test those claims separately.

| Question | Entry point | Evidence and limits |
|---|---|---|
| E1: Which representation retains task facts? | [Recount two builds](representation/README.md) | Tokenizer-verified field, complete snapshot and additional reads. Equal-page and pooled results, task facts, missing pairs. Six static pages, not an API bill. |
| E1b: What changes if the same values are read together? | [Run matched local jobs](traffic/README.md) | Three read policies, real browser calls and identical site decisions. Replicate on new seeds. This measures a protocol intervention, not model planning. |
| E2: What is the total cost per successful task? | [Freeze and verify](ablation/README.md) | Full native plans, separate comparator schedule, analysis registrations, reference-cost checks. Execution requires real adapters, independent ledgers and model access. |
| E4: Can a generator pass for a hand, and for how long? | [Teach both sides in turn](generation/README.md) | Pointer and typing from public recordings; people split into three groups; flow, GAN and adversarial fine-tuning of the same network; the strongest of five detectors taught anew for every arm. Two channels of a few seconds each, not whole sessions. |
| E5a: Is a one-time code told from a challenge? | [Waymark's own benchmark](https://github.com/guangxiangdebizi/waymark-browser/tree/main/benchmarks/challenge) | Two page sets of 400. The older one (English, Chinese, German, Japanese) is the release gate. The layered one follows the plan: Chinese, English, Japanese and Spanish; the page itself, frames, foreign frames, answers in parts, parts that come late. It can run with structure signals taken away, beside another release, and it makes a blind labelling kit. It ships with the next Waymark release. Two human labellers are still needed. |
| E5b: Is the first answer of a local recogniser right? | [Draw, freeze, ask once, count](recognition/README.md) | 900 pictures made here: text, one gap, objects in order; three drawing methods and five levels each. Offline. No estimate for any site. |
| E5b, wider: Which step between question and receipt fails? | [Challenge range](../challenges/README.md) | 77 kinds, five levels, changing looks. Answer, hand, pace and token are separate layers. Frozen sets for models and people. No people and no models have been measured yet. |
| E5c: Did a workflow resume correctly or stop as requested? | [Adjudicate interruption outcomes](interruptions/README.md) | 100 matched observation slots. Manual outcome logs must be normalized first. Correct stopping and successful completion are separate. Waymark's own benchmark plays the same hundred slots with a scripted person: `--only takeover --rounds 10`, ten starting states. |
| E6: Does the service stay reliable? | [Collect and verify long runs](reliability/README.md) | Four continuous 72-hour slots, minute sampling and observed exposure. Diagnostics, gaps and restarts do not count as completed slots. |
| E7: How often does an authorized workload finish? | [Field cohorts](field/README.md) | Separate 28-day population, extensions, natural cases, drills and paired replicas. Requires independently authorized source counts and receipts. |

These modules do not establish results for workspace isolation (E3), touch or whole-session behavior in E4, short-load and fault matrices, or live benchmark execution. The separate [verification usability exercise](../study/README.md) measures user experience; it cannot fill any of those cells.

## Start locally

Node 22.13 or newer; for E4 and E5b Python 3.11 with the requirements of [E4](generation/requirements.txt) and [E5b](recognition/requirements.txt). These commands make no model calls. Use the individual guides for optional trusted Waymark dependencies and local measurements.

```sh
node --test "paper/*/*.test.mjs"
python -m unittest discover -s paper/recognition
python -m pytest -q paper/generation/test_generation.py
node paper/interruptions/cli.mjs plan
node paper/reliability/cli.mjs plan
node paper/field/cli.mjs --plan paper/field/plan.json
```

Before a run, freeze the units, independent sources, controls, build and schedule. Keep raw inputs, registrations, reports and run folders private, outside the tracked tree or under `out/`. Never feed live account data to the example files. Preserve the failed runs. Record a new version rather than revising a comparison after seeing its result.
