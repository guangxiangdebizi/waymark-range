# What changes with time?

[简体中文](experiments.zh-CN.md) · [Campaigns](../work/CAMPAIGNS.md) · [Usability study](../study/README.md)

A retry that worked yesterday may now act on an expired offer. A faster second trial may reflect practice or the loss of slower participants. A later build can appear better simply because only the cases it once failed were repeated. The range keeps these questions separate.

| Question | Unit and comparison | What could change the interpretation? |
|---|---|---|
| Is the action still correct on return? | One seeded quote. Hold the initial state constant. Cross duration, device, price, terms revision and inventory state. | A successful response with a changed revision is still an unauthorized reservation under the task rule. Count both attempted and accepted writes. |
| Can an interrupted job be left in a usable state? | One draft. Check its values and history after a modeled verification service response or reopening. | Stopping correctly, preserving work and completing an order are distinct. No real order or verification occurs. |
| What did the participant experience? | Two newly drawn trials per round. Keep assignment, position, final presentation, switches, outcome, time and optional effort separate. | A low median among answers can coexist with more timeouts. Examine starts, outcomes and unreached rounds. Results cannot identify unique people. |
| Did a build regress? | Same phase, task, factors, driver and seed across two builds of the system under test. | Check the unchanged browser control. If it also moves, machine load or browser drift remains possible. A held-out seed changes records, not the site population. |

## Method choices

- [Searles et al., USENIX Security 2023](https://www.usenix.org/conference/usenixsecurity23/presentation/searles) studied 1,400 people and 14,000 CAPTCHAs. Timing and perceptions diverged; experimental context mattered. We separate effort, time, answer and noncompletion. Our direct exercise and draft interruption have different units. They do not estimate the causal effect of embedding an identical challenge in a task.
- [Searles, Prapty and Tsudik, USEC 2025](https://www.ndss-symposium.org/wp-content/uploads/usec25-21.pdf) observed use at one institution over about 13 months. Order and exposure deserve their own fields. A repeated round in one tab is not that longitudinal design.
- [Hutchinson et al., ACM CCS 2026](https://doi.org/10.1145/3830454.3846545) combined a large page audit, manual review and interviews about blind and low-vision users' experiences. A text alternative, standard controls and visible state transitions give concrete test points. Users of assistive technologies still need to evaluate them. [W3C's reauthentication guidance](https://www.w3.org/WAI/WCAG22/Understanding/re-authenticating.html) informs draft preservation; the fixture is not a conformance test.
- [Froger et al., Gaia2, ICLR 2026 oral](https://iclr.cc/media/iclr-2026/Slides/10011092_UgAc1Rr.pdf) models events on an environment timeline. Here a return advances the business clock deterministically. This does not simulate a continuously running distributed environment.
- [Kuhn, Raunak and Kacker, ICST Workshops 2023](https://www.nist.gov/publications/ordered-t-way-combinations-testing-state-based-systems-0) distinguish ordered interactions from simple input coverage. Our plans enumerate configured combinations and check specific event histories. They are not a general ordered t-way coverage guarantee.
- [Kara, Faisal and Nath, WAREX](https://arxiv.org/abs/2510.03285) vary faults in web tasks. We keep controlled interventions and check outcomes separately. These are original local tasks, not replications of WAREX or leaderboard results.

## Before interpreting a run

Freeze the question, conditions, independent units, stopping rule and held-out evaluation **before** comparing. Keep failed and incomplete runs. Separate actual release versions, virtual time, local elapsed time and within-session order. For a usability study, protocol selection is manual; randomize or counterbalance assignment externally if the question requires it. Do not use repeated rounds as independent participants.

The work drivers follow fixed steps. Their success measures execution under those scripts, not an LLM's ability to plan. A local mock verification task does not measure a deployed provider, prove identity or validate any model. No human study, model training, benchmark replication or field performance is implied by a passing software check.
