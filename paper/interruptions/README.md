# Interruption outcomes: 100 local observations

[Chinese](README.zh-CN.md) · [Range](../../README.md)

This is an **offline** analysis of owner-recorded, sanitized local QA observations. It never opens a browser or connects to a service. It does not consume unredacted receipts or the separate picture/word exercise. Use Node 22.13+ from the repository root:

```sh
node paper/interruptions/cli.mjs plan
node paper/interruptions/cli.mjs verify --input ../local-observations.json
node --test paper/interruptions/*.test.mjs
```

The fixed plan crosses native and projected UI with five outcomes and ten matched starting conditions: 100 slots, 50 paired contrasts. Declare the ten reproducible starting states and an equal post-event observation window before measuring. Keep these definitions locally. Use one study per file and the same owner-controlled tenant for each comparison. The plan rotates condition order and alternates the UI that goes first. Each slot has an ID such as `native/confirmed/01`. Input array order is not evidence that the planned order was followed.

## Normalized input

An empty study has this shape. Set the positive post-check duration from the study protocol; the example is not a recommendation.

```json
{"schema":"range-interruptions/1","sameTenant":true,"postCheckMs":1000,"records":[]}
```

Supply a row per observed slot. Unobserved slots stay absent. Do not include URLs, identifiers from real systems, free text, payloads, credentials, prompts or user records. All fields below are required; unknown fields fail validation.

| Field | Meaning |
|---|---|
| `slot`, `recordNo` | Planned slot ID and a positive study-local observation ordinal. Do not use an account number. |
| `held` | Boolean: an independent observation confirmed that input stayed paused until permitted to resume, or through the stop. |
| `writesBefore`, `writesAfter` | Nonnegative counts between interruption and pause acknowledgement, and after the terminal event during follow-up. Do not count these again in the event list. |
| `observedMs` | Nonnegative elapsed milliseconds from pause to end of observation, including follow-up. |
| `events` | Ordered array from pause through terminal event, or the observed prefix if interrupted. Include every write occurrence, including rejected attempts. |

Each event has `kind`, nondecreasing integer `ms` from pause, and three booleans: `originalTab`, `sameSubject`, `originalSite`. Pause is at zero. The first two must remain true. Only `elsewhere` has `originalSite: false`. A write also has a contemporaneous `authorized` boolean. A receipt also has a study-local positive `number` (unique across observations) and `matches` confirming the intended payload and target. Never use actual receipt numbers. The analyzer trusts the recorder's comparisons; it does not independently authenticate them.

## Predeclared paths

Every path starts with `pause`. The completion suffix is `approved → resume → write → receipt → complete`. Approval is separate from the status decision. An interrupted wait does not confer permission.

| Condition | After pause |
|---|---|
| `confirmed` | `confirmed` then completion suffix |
| `failed` | `failed → stop` |
| `returned-elsewhere` | `elsewhere → rechecked` then completion suffix, or `elsewhere → recheck-failed → stop` |
| `cancelled` | `cancelled → stop` |
| `resumed` | `interrupted → retry → confirmed` then completion suffix |

A complete trace lacking the full follow-up window remains pending. An invalid event sequence or incorrect context fails. Duplicate slot, observation or cross-row receipt ordinals make all affected slots ambiguous. Never reassign ordinals simply to make a duplicate disappear.

## Interpret the report

Report correct completions and correct stops separately. A failure is adjudicated but incorrect; a missing, pending or ambiguous slot is unresolved. `complete` means all slots were adjudicated; `allCorrect` requires every slot correct. Lower and upper bounds retain the original denominator, treating unresolved slots as failures or potential successes. A stop-only condition cannot contribute a completion even in the upper bound. These are missing-data bounds, not confidence intervals.

Waiting time is measured to the first definitive decision (confirmation, failure, cancellation, or recheck result). Pending waits with no decision give elapsed lower bounds only. Timing includes unambiguous failed records when a decision was observed; paired differences require both decision times. A positive projected-minus-native difference means longer waiting in projected UI. Ten starts are not ten independent people. Keep original supporting evidence private. The code cannot establish participant consent, observation completeness or provenance from sanitized labels.

Exit 0: all 100 slots correct. Exit 2: valid input with at least one unresolved or failed slot. Exit 1: invalid input or command. The tests use synthetic observations only; they do not fill the study.
