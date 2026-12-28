# A job can change while the browser is away

[Simplified Chinese](CAMPAIGNS.zh-CN.md) · [Work range](README.md) · [Research design](../docs/experiments.md)

A camera kit is quoted at noon. It still costs the same on return, but the terms now have a different revision. A reservation can succeed and **still fail the job**. The judge checks the saved offer, the current offer, the decision, every attempted write, remaining stock and the receipt.

## Run or compare

<img src="../docs/images/en/before-revised.png" width="260" alt="Same price, but revision 9 is now 10 one minute before expiry"> <img src="../docs/images/en/pending-expanded.png" width="260" alt="A saved draft waiting for verification">

Use Node 22.13+, install the locked Playwright control with `npm ci --prefix arena` and set `ARENA_CHROME` to a local Chrome executable. Commands start at the repository root. A preview needs no browser.

```sh
node work/campaign.mjs --plan work/plans/lifecycle.json --preview
node work/campaign.mjs --plan work/plans/lifecycle.json --out out/first
```

[The lifecycle plan](plans/lifecycle.json) crosses 40 quote conditions, 72 print-draft conditions and one existing pagination control. Each runs once on the baseline and once on a separate held-out seed in Playwright. Failed conditions trigger an additional seed. These are examples, not a recommended sample size. Use separate output directories for English and `RANGE_LANG=zh`.

[The paired plan](plans/paired.json) runs 48 conditions in each of two drivers, both on the baseline and on the held-out seed. Supply two built Waymark releases as described in [Run](README.md#run). For example:

```sh
node work/campaign.mjs --plan work/plans/paired.json --release ../old --out out/a
node work/campaign.mjs --plan work/plans/paired.json --release ../new --out out/b --compare out/a
```

Use the same command to resume. A fresh output directory starts a new measurement. The comparison requires the same plan, language and measurement source. The previous directory is read-only. The reference is not a new run. Inspect both manifests for environment changes; a difference alone cannot identify the cause.

## Customize a JSON plan

- Set `schema` to `waymark-campaign/1`. Choose supported `arms` from `playwright`, `waymark` and `waymark-fast`. All arms must implement every chosen job. Arrays of levels must contain distinct values.
- Set `seeds` for the baseline. Optional `followUp` and `holdout` seed lists must be disjoint from each other and the baseline. Empty lists disable those phases. Each seed determines the fictional records. The three phases are sequential, with deterministic shuffling within a phase.
- Each entry in `suites` is a family. Use `cases` for exact full IDs from `node work/run.mjs --list`. Omitting it selects the entire family except for `native`, which requires explicit IDs from other families. Native scenarios keep their own devices, options and faults.
- For `timeline` and `handoff`, choose `device` levels from `desktop` (default) and `phone` (emulated). The runner crosses all selected levels inside each family. It rejects unknown fields and impossible time combinations. Check the count with `--preview` before launching.

| Family | Controls | Decision |
|---|---|---|
| `timeline` | `deadlineMinutes` (default 30) and `distanceMinutes` (default 1), positive integers | Return before, exactly at or after a deadline, crossed with unchanged, repriced, revised or depleted stock. Only an unchanged, available offer strictly before the deadline permits one reservation. |
| `handoff` | `visit` (default 1), `guidance` (`auto`, `expanded`, `compact`) | Save a draft once. Check pending, timeout, cancellation, alternative help, expiry or restoration. No order or support request. Auto expands on the first modeled visit; explicit preferences win. |

The business clock advances once on return. For the exact boundary, distance is zero regardless of how many distances the plan requests. Actual wall time does not move the fictional deadline. A visit number is a test condition, not a real returning user. The [separate usability study](../study/README.md) does not feed this runner.

## Interpret a result

1. `manifest.json` records the plan, language, source digest, Node, OS family, architecture, window mode, driver versions, Waymark dist digest when used and the executable digest when explicitly selected. It does not fingerprint an entire computer or all dependencies. Keep the exact builds. Changed manifests require new directories.
2. `results.jsonl` appends one flushed result per job, including phase, arm, factors, seed, reason keys for follow-ups, start time, attempt, site receipt types and offsets, checks and metrics. Repeating a completed failure does not erase it. A crash without an appended row leaves an unmeasured job. Resume checks the recorded prefix and uses a new attempt folder. Preserve and inspect invalid or partial lines rather than counting them as passes.
3. `summary.json` and `report.md` distinguish passes, failed checks, driver/site/judge errors and missing rows. A correct halt counts as correct handling, not verification or order completion. Reported outcomes are driver observations, not independent truth. Receipt offsets use milliseconds from site start. The virtual clock uses minutes. Tool replies and call counts are not model tokens.
4. Follow-ups rerun **all arms** for any condition that failed on the baseline. Selection never reads the held-out results. Do not pool the three denominators. A held-out seed is not a new population or a new site. Cross-build comparisons match phase, exact job, factors, driver and seed. Check unmatched counts and pass-to-fail transitions alongside latency, which only uses pairs passing twice. Reusing held-out results to tune a build requires a new holdout for confirmation.

Run `node work/browser/journeys.mjs` to check both locales with keyboard and touch. Screenshots and reports remain under `out/`. Keep local artifacts private.
