[Chinese edition](03-study-protocol.zh-CN.md)

# Study protocol

This proposed protocol covers control groups, sample sizes, consent, splits, and false positives. The suggested sizes are design choices. See the [analyzer guide](../README.md) for enforced checks.

## Recommended scale

- **Pilot.** Start with 20 people and 20 runs per configuration. Use this only to check collection and the workflow. Draw no conclusions.
- **Full study.** Recruit at least 60 people for four sessions each. Run each configuration independently 60 times across at least three machines.
- **False positive rate below 1%.** Supporting this claim takes about 300 independent participants with zero false positives.

## Arms

| Arm | Operator | Browser or tool | `actor` | Purpose |
|---|---|---|---|---|
| H0 | Human | Standard Chrome on a personal device | human / plain-chrome | Human baseline |
| H1 | Human | Standard Chrome on a lab machine | human / plain-chrome | Control for differences between personal and lab equipment |
| H2 | Human | Waymark on a lab machine | human / waymark | Separate browser effects from input effects |
| A0 | Agent | Standard Chrome with CDP on a lab machine | agent / plain-chrome-cdp | Automation baseline |
| A1 | Agent | Default Waymark | agent / waymark | Current performance |
| A1.x | Agent | Waymark with one change | agent / waymark | Single-factor comparison |
| A2 | Agent | OpenDive | agent / opendive | Desktop interaction control |

H2 is inexpensive and especially informative. If it resembles an agent, the browser may explain the difference. If H2 resembles H0 but A1 does not, the input method may be responsible. The analyzer reports H2 separately and excludes it from the human baseline.

Use the same model, prompts, tasks, and machines for A0 and A1 to isolate browser effects.

A2 is optional. The current scripts provide drivers only for standard Chrome and Waymark.

## Tasks

Use at least six tasks covering short and long forms, search and filtering, long-form reading, a drag or slider, a multipage flow, and error correction. Give every participant and run the same set. Vary the order with a Latin square. Reserve two more tasks exclusively for sealed evaluation.

Randomly interleave all arms during the same time periods. Collecting all human data before agent data can bias results. The metadata probe predicts labels from device, task, consent version, and time of day. An AUC of 0.65 or higher blocks a conclusion.

## Sample sizes

| Goal | Required sample | Calculation |
|---|---|---|
| Claim a false positive rate ≤ 5% | 59 independent people, zero false positives | 95% upper bound with zero events, 1 − 0.05^(1/n) |
| Claim a rate ≤ 2% | 149 people, zero false positives | Same bound |
| Claim a rate ≤ 1% | 299 people, zero false positives | Same bound |
| Detect a drop in detection rate from 90% to 70% | 59 independent runs per configuration | Two-sided 5% test, 80% power |
| Detect a drop from 90% to 60% | 29 runs per configuration | Same test |
| Detect a medium difference (d = 0.5) in one feature | 66 runs per configuration | Rank test before multiple comparison correction |
| Detect a large difference (d = 0.8) | 26 runs per configuration | Same test |
| Estimate AUC 0.75 within roughly ±0.10 | 60 people and 40 runs | Hanley–McNeil |
| Estimate AUC 0.75 within roughly ±0.08 | 100 people and 60 runs | Same method |

**Recruit independent participants.** Repeated sessions have diminishing returns. With four sessions per person and a within-person correlation of 0.3, 240 sessions represent roughly 126 independent samples. Resample by person for intervals.

## Splitting data

1. **Split by group.** Keep sessions sharing a participant, run, or machine together on one side. The code raises an error if groups cross folds.
2. **Hold out machines.** Use at least three machines per configuration. [Study 2611.31962](https://arxiv.org/abs/2611.31962) reported an AUC drop from 0.980 to 0.618 after holding out entire devices.
3. **Assign participants once before collection.** Stratify by device type. Allocate 40% to generator training, 40% to detector development, and 20% to sealed evaluation.
4. **Within development data**, repeat five-fold grouped cross-validation with three random seeds.
5. **Set thresholds in training folds only.** Prefer the deployment estimates in the report. The accompanying test curve estimates tend to be optimistic.

## Single-factor comparisons

- Change one key in `actor.config` at a time. The analyzer finds pairs differing in one factor and skips pairs with two or more differences.
- Candidate factors include pointer path (direct or generated), key timing, input delivery, scrolling, pre-click pause, headless or visible mode, and viewport source.
- Run paired configurations back to back with the same task, machine, and model seed.
- For potentially interacting factors such as pointer path and input delivery, add a 2 × 2 design.

## Metrics

| Metric | How to use it |
|---|---|
| AUC | Overall separation, with a 95% interval from group resampling |
| Detection at 1% and 5% false positive rates | Primary measures. The analyzer withholds estimates below 1 / false positive rate human sessions. |
| Observed false positive rate | Check whether the threshold holds for unseen people. With no false positives, give an upper bound instead of reporting zero. |
| Human trigger rate by rule | Decide whether to keep each rule. |
| Single-feature separation and q-value | Test by independent group and apply the Benjamini–Hochberg correction. |
| Feature importance stability | Inspect selection frequency, Nogueira index, and rank correlation. Avoid prioritizing engineering by rank below an index of 0.4. |
| AUC on held-out tools and configurations | Check generalization to unseen agents. |
| Task success and duration | Read `ok`, `started_ms`, and `ended_ms` in `extra/tasks.jsonl`. |

**AUC varies widely in small samples.** In eight synthetic batches with 60 human and 60 agent sessions each, both labels used exactly the same generator. AUC ranged from 0.36 to 0.61 and averaged about 0.47. A single 0.6 cannot establish a difference, and a 0.4 cannot rule one out.

## Human data

- Explain what the study collects, the purposes, whether it trains generative models, the retention period, and how to withdraw. Require a separate opt-in for generative training.
- Store only key classes. The analyzer stops immediately on event fields such as `key`, `code`, or `text` without echoing their contents.
- Generate random participant IDs and keep contact information separately. On withdrawal, delete sessions, exports, and derived data by ID.
- Recruit assistive technology users separately and report their false positives separately. Keep their records in the study even if they appear to be outliers.

## Export conventions

- `run_id` identifies a batch. Strict splitting groups sessions by shared batch, participant, or machine. A single batch supports a round comparison but is unsuitable for strict cross-validation.
- Use `--machine` to record a pseudonymous `actor.config.machine_id` for machine isolation.
- Export renumbers `seq` within each session. `page_seq` is the page-local index. See the [data contract](../../arena/CONTRACT.md) for timing.
- `coalesced` counts combined samples. See the [catalogue](../../arena/design.md) for names and `range_analyzer/signals.py` and `--signal-map` for aliases.
