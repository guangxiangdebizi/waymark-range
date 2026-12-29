# E7: field workload accounting (formerly E6)

[Chinese](README.zh-CN.md) · [Example plan](plan.json) · [Synthetic input](synthetic.json)

This offline calculator joins a predeclared schedule to locally normalized observations for review orders, periodic collection and concurrent office work. It does not read service logs, contact websites, authorize a study or verify any person's identity. No participant data is included.

## Run

Use Node.js 22.13+ from the repository root:

```sh
node paper/field/cli.mjs --plan paper/field/plan.json
node paper/field/cli.mjs --plan paper/field/plan.json --data paper/field/synthetic.json
node --test paper/field/*.test.mjs
```

The first command emits the design targets and a SHA-256 digest over canonical plan JSON. Register the plan and digest independently before observation. A digest checks consistency, not chronology. The second prints local aggregate JSON. The example is intentionally incomplete: one cancelled review correctly stops, one change is confirmed and two workspaces overlap for 10 of 60 observed minutes. It cannot fill the field quotas.

## Scope and data contract

Use one authorized host clock, one plan revision and one nonoverlapping prospective window per input. Start with 28 complete local calendar days. If a natural fault stratum lacks ten cases, extend by whole seven-day windows and submit the complete cumulative input again. No interpolation or backfill from drills. Extra time after a sufficient fault sample is flagged. The original 28-day counts remain separate. A missing schedule requires source review and a new complete observation window, not a rate based on surviving logs.

Use the linked JSON as an exact template. Only closed fields, integer codes and enumerated outcomes are accepted. Codes are positive, randomly assigned study ordinals local to each table; never use operational identifiers. Null denotes an unknown match, measurement or decision. Times are **relative whole minutes** from day 1, except waits in seconds and memory in bytes. Intervals are half-open. Events at the end belong to the next window. All scheduled deadlines must be inside the input window.

- Plan: freeze task families per flow, fault definitions, maintenance intervals (`flow,start,end`) and exceptional local day lengths (`day,minutes`, day 1 onward; default 1,440). The example `minimumGroup` is an illustrative source disclosure threshold, editable before registration. Revisions cannot be pooled. Maintenance stays in the denominator.
- Data: set `kind` to `synthetic` or `field`, bind `planHash`, and set `approved` only after source approval. Mark `complete.schedule/events/receipts` **per flow**. These are independent source attestations, not inferred from record presence. Include the independent change inventory, restart inventory and all required sampling segments when declaring coverage.
- `jobs`: one independent scheduled business key, including missed jobs. Supply `flow`, `family`, `at`, `due`, the preregistered `event` (or `normal`, `unknown`) and expected write intent. Sort ties by original schedule order. `attempts` link retries to that key. Results: `done|stopped|failed|timeout|unknown`. Review-only `waits` and `restored` denote manual intervention durations and same-record, same-tab recovery. Collection-only `visit`: `none|clear|interrupted|unknown`. No retry creates another business case.
- `receipts`: independent proof per accepted operation (`read|dual|write`), with attempt key and ternary `matched`. For read-only review use a review receipt or dual check. Repeated identical proof IDs count once; distinct writes still count. For collection, `changes` contains every expected change (`id,job`); link a write by `change`, or use null when unlinked. `checked,correct` are source-confirmed field counts. On-time completion counts a matching receipt for a completed attempt by the deadline; unique changes and duplicate writes are separate metrics.
- `observed` and `processes` are coverage and process intervals (`start,end`). `activity` adds a `space` code. Merge intervals per space before counting simultaneous active spaces. No active interval outside the observation window increases overlap. Process intervals are unioned across the host, not summed by flow. `restarts` records all expected pairs (`id,job,result,region`), with `restored|login|wrong|unknown` and a ternary region match.
- `outages`: `start,end,halfOpen,success,clear`; null end means still down at cutoff. Recovery to first success and backlog clearance are measured separately from half-open. `memory`: daily `day,deltaBytes`; missing days stay missing.
- `drills` use a separate ID, flow, event and ternary `passed`. For `controls` each selected natural job has separate `human` and `system` paths on the same fictional `copy` with ternary `passed`. Different initial copies cannot be paired.

For office attribution, use one attempt per dispatched operation. Multiple distinct accepted receipts remain separate operations. A dispatch with no receipt counts once as unknown.

## Read the report

The first ten normal and first ten natural fault cases **by schedule order** per flow give 60 case slots and 120 matched control executions. Incidence uses the full natural population, never this selected comparison. Unknown events produce bounds, not a point estimate. Fractions carry their numerator and denominator; empty denominators yield null. `action` flags source gaps, necessary extensions, shortfalls or evidence needing review. It never certifies a paper result. Missing attempts and missing proof remain in the counts.

Keep all inputs and outputs inside the approved source boundary. Never provide names, domains, raw timestamps, free text, personal records or service identifiers. The report omits join keys. In field mode it withholds small task groups and whole sparse day-by-family cross-tabs. These measures are not an anonymity guarantee: overlapping summaries, daily values or a single person's repeated work can still identify someone. Require source-owner disclosure review and complementary suppression before sharing aggregates. No individual counts, incidence outside the window or causal effects follow from this report.
