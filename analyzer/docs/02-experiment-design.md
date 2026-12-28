[Chinese edition](02-experiment-design.zh-CN.md)

# Experiment design for repeated comparisons

This proposal covers diagnosis, independent controls, testing fixes, and reserving evaluation data. Model training and stopping criteria are research proposals.

## Main recommendations

**Fix fingerprints through engineering. Reserve generative models for pointer, keyboard, and touch sequences.** Fingerprints are discrete and unsuitable for direct gradient-based GAN training. Retrain detectors every round, judge performance against the strongest detector, and make the final assessment on sealed data that stays out of routine work.

**Scope.** Find and fix inconsistencies in Waymark while reducing false positives. Run experiments only on the self-hosted range. Exclude feedback from third-party sites, CAPTCHA bypass, identity fabrication, and impersonation of individuals. Declare automation on sites that support Web Bot Auth. Natural input and explicit identification are compatible.

## Choosing an approach

| Target | Approach | Reason |
|---|---|---|
| Shape and speed of one pointer movement | Generative model | Continuous sequences support conditional generation given enough human samples with permission for that use. |
| Key hold times, intervals, and overlaps | Generative model | Surrounding key classes affect these continuous timing sequences. |
| Swipe and tap drift and pressure | Generative model | Same principle, with separate models by device type. |
| Wheel timing | Start with a statistical distribution, then model if necessary | Few dimensions make sampling practical. |
| Pre-click pauses and time between actions | Distributions conditioned on task context | Page content and model inference time matter. Random delays alone have proved ineffective. |
| Event delivery, trust flags, and coalesced samples | Engineering | Browser implementation determines these properties. Realistic paths cannot correct them. |
| User agent, client hints, platform, language, and time zone | Engineering | These discrete values constrain one another. They either agree or conflict. |
| Differences across workers, frames, and the main page | Engineering | An override missed a context. |
| TLS and HTTP/2 | Engineering | The network stack determines them. Use the matching Chromium version. |
| Canvas, WebGL, and fonts | Leave unchanged by default | Overrides often introduce conflicts. Prefer actual values. |

## Engineering fixes and regression tests

| Step | Input | Output |
|---|---|---|
| 1. Detect | Three JSONL files from this round | `result.json` with rule triggers, feature rankings, raw differences, and single-factor comparisons |
| 2. Identify the cause | Top features selected in at least 50% of runs | Code location and a minimal page reproducing each feature |
| 3. Fix | One cause | One patch. **Change one factor at a time** and record it in `actor.config`. |
| 4. Retest | Fresh data from the old and new arms | A single-factor comparison, compatibility tests, and task success rates |
| 5. Decide | Regression results | Merge, reject, or investigate further |

First remove unnecessary overrides, then use native browser behavior, then cover missing contexts. Consider new overrides last. [Study 2606.30119](https://arxiv.org/abs/2606.30119) found that concealment often increased detectability.

Merge only if all conditions hold.

- The target difference changes in the intended direction after testing by independent group and correcting for multiple comparisons (q < 0.05).
- No new rule triggers and no detector's AUC rises by more than 0.02.
- The lower bound of the 95% interval for the change in task success is at least −3 percentage points.

If the AUC without a feature family remains high, other signals still distinguish the arms. The overall score may stay high after one fix. Check the target feature directly.

## Generating pointer, keyboard, and touch sequences

**The generator handles only the interval between two meaningful actions.** The agent chooses destinations, clicks, and text.

- Inputs include start and end points, target size, device type, window dimensions, key classes without characters, and a random seed.
- Output is a sequence of timestamped events.
- After sampling, enforce the target boundary, monotonic timestamps, and a maximum total duration. These constraints need explicit checks beyond the loss function.
- Start with conditional autoregression or diffusion. A pure GAN can collapse to a few paths. Consider adding adversarial loss only during fine-tuning.

The proposed loss has four components.

1. Reconstruction or likelihood on human sequences, with the greatest weight.
2. Adversarial loss from multiple differentiable discriminators.
3. Distribution matching for speed, acceleration, turns, and duration.
4. A diversity penalty to prevent collapse.

Rules and gradient-boosted trees do not support backpropagation here. Use them only to rank generated samples and identify cases for the next training round. **Training a surrogate to approximate a sealed detector would leak the sealed set.**

**Record again in the browser before scoring.** Send generated events through the actual input path and collect them again through the range. FP-Agent recorded a 5.31 ms interval at the page when Browser Use specified 18 ms.

**Check for copying.** Find each generated sequence's nearest neighbor in the training set. Reject a sequence as memorized if its distance is markedly below typical nearest-neighbor distances between people.

### Preparing training data

Since version 0.4, the range stores raw readings first. Run `python -m range_analyzer learn` on exports to build training tables. See the [analyzer guide](../README.md). Static values and event sequences need different treatment.

| Data | File | Approach | Reason |
|---|---|---|---|
| Browser properties, fingerprints, headers, and connections | `static.npz` | Find differences with classifiers and fix them in code | Each value should match what Chrome reads on that machine. Generating a combination can describe a nonexistent machine. |
| Constant event fields such as a mouse contact area of 1 | `events/fixed` in `static.npz` | Same as above | Fix the input path once in code. |
| Pointer, keyboard, touch, and scroll sequences | `pointer.npz`, `key.npz`, `touch.npz`, `scroll.npz` | Generative models | Even one person varies between attempts. Distributions capture variation that rules cannot exhaustively describe. |
| Timing resolution, coalesced counts, and `merged` | Same sequence files | Engineering first, then generation | Delivery can change timing. Check that events arrive as sent before modeling. |

For static classifiers, identify **which columns differ**. Inspect each contribution, fix one issue, and retrain from scratch. Tens of thousands of columns with only dozens of sessions make memorizing machines easy. Trust only columns that remain stable when whole machines are held out.

For sequences, observe these conventions.

- `dt` measures milliseconds since the previous step. `mask` marks real steps. `known` identifies fields available at collection time. Missing fields are zero-filled, so ignoring `known` confuses absence with zero.
- Get generator inputs such as endpoints and target size separately from `click` and page layout. The sequences omit them.
- Keyboard data contains classes, hold times, and pairings without characters.
- `data.sequences(..., for_generating=True)` excludes people who did not separately allow model imitation. Classifier training does not require that additional permission.

**Separate the sealed set during preparation.** Keep every person, machine, and batch together. Freeze assignments. If new data connects the two sides, exclude the linked group from both. `load()` reads only training data. `open_sealed(out, milestone, why)` permits one recorded look per milestone. A value seen only in the sealed set receives code −2 to keep its identity private from training.

## One round

| Stage | Input | Action | Output | If the check fails |
|---|---|---|---|---|
| A. Collect | Frozen versions and configurations | Randomly interleave arms on identical tasks | Three JSONL files and a version list | Recollect if metadata probe AUC reaches 0.65. |
| B. Evaluate again | Data from A | Retrain four learned detectors from scratch and rerun rules | AUC for every arm and detector | Investigate leakage if the shuffled control deviates from 0.5. |
| C. Choose a target | Report from B | Select one engineering cause or generation target | One hypothesis | Collect more samples if no feature is stable. |
| D. Change | Hypothesis from C | Patch or update a model | Candidate version | No check here. |
| E. Retest | Old and new versions | Recollect and retrain from scratch | Single-factor comparison | Reject if any merge condition fails. |
| F. Sealed evaluation | Milestone releases only | Run once on sealed data | Milestone result | Do not tune from failure details. Use a fresh sealed set. |

Retraining in E is essential. In [study 2605.14786](https://arxiv.org/abs/2605.14786), random delays fooled the original model, but retraining restored detection. Improvement against the old detector alone is insufficient.

## Avoiding dependence on one detector

1. **Use the strongest result.** Read the Highest column. A mean or a single detector can hide a problem.
2. **Use different methods.** Include rules, linear models, boosted trees, randomized trees, and anomaly detection trained only on humans. The last can identify anomalies without prior examples of known agents. Before deployment add a sequence model that reads raw events.
3. **Hold out unfamiliar cases.** Rotate entire tools, configurations, and generators out of training.
4. **Use three disjoint participant groups** for generator training, detector training, and sealed evaluation.
5. **Hold out tasks and pages.** FP-Agent's behavior-only F1 dropped to 0.63 to 0.80 on unfamiliar tasks.
6. **Limit and record sealed evaluations.** Allow one per milestone. Repeated inspection turns the sealed set into training data.
7. **Check both layers.** Fingerprint, behavior, and combined results must all meet the targets. [Study 2611.31962](https://arxiv.org/abs/2611.31962) found that changing either layer alone left detectable differences.

## Stopping criteria

**Stop for success** when all of these hold for two consecutive rounds.

- The upper 95% interval bound for the highest detector AUC is at most 0.65.
- At a 5% false positive rate, the upper interval bound for the highest detection rate is at most 15%.
- Both conditions also hold on unseen tasks.
- Task success and completion time have not worsened.
- The nearest-neighbor check finds no copying.

Use upper bounds because a nonsignificant difference cannot establish equivalence. Adjust the example limits of 0.65 and 15% to the acceptable risk. Small samples should have difficulty meeting these criteria.

**Stop to limit costs** if any condition holds.

- The highest AUC improves by less than 0.02 for three rounds in a row.
- Remaining leading features come from things outside the execution layer's control, such as inference time.
- Further changes would harm success, compatibility, or accessibility.

**Stop immediately** for leakage across people or machines, tuning on sealed data, or use of human data beyond consent.

## Expected results

These hypotheses need verification with range data.

- Early findings will probably involve missing pre-click movement, near-zero key holds, and scrolling without a recorded cause.
- After those fixes, remaining differences will likely involve timing between actions and pre-click pauses.
- Generator improvements may only become visible once event delivery works correctly. **Start with engineering.**
