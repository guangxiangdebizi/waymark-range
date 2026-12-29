# Long-run reliability

[Chinese](README.zh-CN.md) · [Range](../../README.md)

The question is whether **30 local clients can keep working for 72 consecutive hours** under two write schedules. Measure mixed, all-write, all-write, mixed (ABBA). Each schedule therefore has two independent starts. The denominator is **288 machine-hours** plus setup, five minutes of warm-up per start and any failed attempts. A minute or an hourly median is not another replicate.

## Read evidence without starting a browser

Use Node 22.13+ from the Range root. No package install is needed to plan, inspect, verify or run the tests.

```sh
node paper/reliability/cli.mjs plan
node paper/reliability/cli.mjs inspect --run ../one-Waymark-run
node paper/reliability/cli.mjs verify --out out/reliability
node --test paper/reliability/*.test.mjs
```

`inspect` reads the original Waymark `wm-longrun/1` files: `state.json`, `samples.jsonl` and optional `gaps.jsonl`. At [Waymark 890a187](https://github.com/guangxiangdebizi/waymark-browser/blob/890a187/benchmarks/concurrency/longrun.ts) the stock driver always requests writes, defaults to hourly samples and can resume across restarts. Its state does not attest the rotating workload or a monotonic measurement window. These records remain descriptive and cannot fill a formal slot. Interval counts may straddle sample boundaries in that older format.

`verify` expects one folder per slot and one subfolder per attempt. It prints JSON. Exit 0 means full exposure; 2 means missing or rejected evidence. A malformed command or unreadable individual input exits 1. A failed attempt remains visible. Restarting an interrupted slot needs a fresh uninterrupted run; never append a new process to the old record.

## Collect from a local source build

Use a trusted, clean Waymark **source checkout** with its locked dependencies and compiled `dist/`, not only a CLI installation. The collector imports the actual benchmark modules from that checkout, including `Agent.turn`, `Measures`, `BenchSite`, ledger seeding, process-tree sampling and manifest generation. The Range starts its own headless Waymark server, separate local data folder and local page. Each client has its own MCP connection, named profile and target page. This is a fixed local client workload, not 30 reasoning models, the desktop window benchmark or an external site.

Set `ARENA_CHROME` to an installed Chrome executable. Keep the output outside Waymark. On a dedicated machine, reserve space for **all** audit and browser data. The command keeps data for review; do not publish it. No command adjusts power settings, schedules jobs or restarts a stopped run.

```sh
node paper/reliability/cli.mjs collect --source ../waymark-browser --out out/reliability --slot mixed-1 --smoke
```

This diagnostic uses one lane, three turns and a 1 MiB history. Files go to `diagnostics/`. It never earns exposure. For a planned **72-hour** measurement remove `--smoke`. Start only the next unobserved slot: `mixed-1`, `all-write-1`, `all-write-2`, `mixed-2`. Each invocation starts one slot. Use the same build, machine and power conditions throughout. Confirm a crashed sampler did not leave a browser running before starting another attempt.

- Formal starts seed at least 100 MiB, check the actual bytes after warm-up and sample once per monotonic minute. Mixed writes when `(lane + turn) % 3 == 0`, zero-based. All-write requests a write on every turn. The per-lane starts let the verifier recompute the intended counts. Actual attempts, correct read-backs, local page receipts and stray writes are distinct measures. Final in-flight turns have not contributed completion counters.
- Each slot needs 4,320 ordered minute records. Inspect missing slots, the longest sampling interval, stops, wall versus elapsed time, telemetry, failure counts, throughput, memory, handle and process counts. `inFlight` counts outstanding client turns, not an unobserved internal queue. Time slopes use the median of the pairwise slopes of the hourly medians within a full slot. Missing time never becomes a zero measurement.
- A completed exposure is not a pass on reliability. Errors remain in its totals. The verifier checks source/build/browser identity, order, repetition, chronology, sample hashes and arithmetic consistency. Digests catch accidental edits, not a fabricated provenance chain. Keep original logs and independent machine records. A repository commit cannot verify physical isolation or a power policy.
- This module covers the long-run experiment only. Do not extrapolate to the separate short open/closed-loop matrix, fault recovery, live-model runs or real-user traffic.
