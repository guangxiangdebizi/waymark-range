# E1b · The cost of splitting a read

[Simplified Chinese](README.zh-CN.md) · [E1 static measurements](../representation/README.md) · [Quote scenarios](../../work/CAMPAIGNS.md)

Does the same quote require more tool traffic when an agent reads it piecemeal? E1b is a **supplemental, local protocol diagnostic**. It counts actual returned text during the scripted workflow. It does not measure a model's planning, API usage, task billing or production performance.

## Run

Use Node 22.13+, a local Chrome executable and a trusted **built** Waymark checkout with `dist/index.js` and installed `js-tiktoken@1.0.21`. The code loads those local libraries and starts a disposable Waymark instance; use only trusted builds. The output directory must be new, with an existing parent. From the Range root:

```sh
node paper/traffic/run.mjs --source ../waymark-browser --chrome /path/to/chrome --out out/traffic --seeds 1,2,3
node --test paper/traffic/*.test.mjs
```

To compare an initial batch and a replication with disjoint seeds, run `node paper/traffic/compare.mjs out/initial out/replication out/contrasts.csv`. It verifies both digests and recomputes the matched totals, requiring the same measured inputs except for start time and schedule. The CSV separates all tasks from the before/at/after subsets. Do not sum those overlapping rows. Argument and reply counts are separate; reductions are fractions.

Alternatively set `ARENA_CHROME`. `RANGE_LANG` selects one language, English by default; keep different runs in separate directories. A single seed runs all twelve existing local quote tasks under all three policies, not twelve independent sites. Add seeds before testing to vary fixture records; do not use the results of one seed to make population claims.

## Intervention

The [original task](../../work/scenarios/timeline/kit.mjs) saves an offer, returns before, exactly at or after the deadline, and checks whether terms or availability changed. The exact same ten fields are requested in one of three ways:

| Policy | Calls at the quote page | Fields per call |
|---|---:|---|
| `grouped` | 1 | 10 |
| `section` | 3 | 4 saved, 4 current, 2 clock |
| `field` | 10 | 1 at a time |

Every policy uses the same way of opening the page, the same actions and the same confirmation read after a required reservation. Field grouping changes **real MCP calls**. The driver reassembles the returned values before the original decision logic and site judge execute. A digest of the action sequence, requested fields, returned logical values and final answer must agree across policies. Transient URLs and tab identifiers are not part of this equality test; their actual token costs remain counted.

The order of cases and the order of policies within each case are deterministically shuffled by seed. Each trial gets a fresh loopback site and its own task connection. Trials share a disposable browser runtime within a run; randomized order is not a guarantee against latency, cache or order effects.

## Evidence and interpretation

- `manifest.json` records the schedule and language before launch, build version, source and executable digests and the two tokenizer rank-file hashes. Keep original builds; an entry-point hash alone is not a complete dependency snapshot.
- `results.jsonl` preserves every completed attempt, including failed jobs. It contains per-call counts, check verdicts and digests, not reply text, raw page content or argument values. `MeasuredAgent` counts the text items in each `tools/call` result joined with a newline, as the normal client does, **before** the tool wrapper removes its envelope. Compact JSON arguments are counted separately. Initialization, cleanup, JSON-RPC transport framing, model prompts, caching and model outputs are excluded. Transport failures have no measured reply and are never interpreted as zero-token successes.
- `summary.json` distinguishes all observed traffic from blocks where all three policies passed with matching semantics. Only those blocks contribute paired contrasts. A block is one scenario and seed. Positive pooled reduction means fewer tokens than the named reference; equal-block reduction averages per-block changes. A zero denominator gives null. Failed, unmatched and absent runs stay visible. An incomplete run returns exit code 2, configuration or startup errors return 1. An interruption may leave only a plan and a partial log. Never overwrite it; start another run in a new directory.

A reduction here may reflect repeated tool-result structure rather than more compact task facts. Inspect read-only traffic alongside the all-call total and check the paired denominator before using a number. Keep all runtime artifacts private.
