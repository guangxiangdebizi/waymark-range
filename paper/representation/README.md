# E1 · What did the model actually receive?

[Simplified Chinese](README.zh-CN.md) · [Waymark's E1 capture](https://github.com/guangxiangdebizi/waymark-browser/tree/main/benchmarks/representation)

A snapshot's text field, the full MCP result and the result plus subsequent reads answer different questions. This offline comparison pairs **the same page and load** across builds, then gives each page one vote. A 75% reduction in one field is not a 75% reduction in task cost.

## Capture and compare

1. In each clean, trusted Waymark checkout, follow its E1 prerequisites and run `npm run bench:representation -- --out ../capture-A` (use a fresh directory for B). Use the same six fixtures, installed browser, readiness, load order, viewport and tokenizers. These are local synthetic pages. Keep both source folders unchanged.
2. From the Range root, run with Node 22.13+. The output directory must be new, its parent must exist and it should be outside both inputs. Use `out/` for private results.

```sh
node paper/representation/compare.mjs --baseline ../capture-A --candidate ../capture-B --out out/e1-pair --recount ../waymark-browser
node --test paper/representation/*.test.mjs
```

The comparator imports `manifest.json`, `run.json`, `counts.csv`, `diagnostics.csv`, `integrity.csv` and `truth.csv`. Omit `--recount` for a standard-library comparison of exported counts only. **Prefer recount for paper figures.** Point it at a trusted Waymark checkout with matching fixtures, read declarations and installed `js-tiktoken`; this option runs library code from the checkout, never from a capture. It checks local rank-file hashes, served HTML hashes, snapshot payloads, read parts, character and byte counts, text hashes and token counts. It encodes each result separately, not the concatenated string. It does not recompute the upstream ground-truth annotations.

The default contrast holds all declared overrides fixed. For an intentional setting change, supply `--vary key1,key2` listing exactly the changed `configOverrides` keys. Other settings drift, incompatible tokenizer files, different fixture bytes, differing browser product strings, differing load schedules and duplicate cells fail closed. Changed dependency names appear under `changed.dependencies`: compare the measured bundles, not an isolated code change. Platform, fonts and unobserved environmental changes still require operator review.

## Read the results

- `coverage.csv`: both sides for every planned page/load. A missing value in any selected view or tokenizer, invalid page state, unverified read or truncated observation excludes the **whole page** from both runs. This is stricter than comparing each upstream column on its own available rows. The exit code is 2 for incomplete comparisons, 1 for invalid inputs and 0 for complete comparisons. A zero denominator is null.
- `pages.csv`: means over repeated loads for each page and tokenizer. `delta` is candidate minus baseline tokens. `l0_text_field` is a diagnostic; `l0_snapshot` is the entire tool text; `l0_plus_reads` includes the prescribed reads. All three use `html_initial` as the shared denominator.
- `comparisons.csv`: `*EqualPageReduction` averages page-level `1 - view / HTML`; `*PooledReduction` is `1 - sum(view) / sum(HTML)` after averaging reloads. `pooledCandidateVsBaseline` compares the same view across builds. Positive reductions mean fewer tokens. `changePercentagePoints` is the change in the equal-page reduction, in percentage points. The three size counts refer to distinct pages.
- `summary.json`: source hashes, coverage, denominator, aggregate contrasts and upstream fact/operable-target counts per reload. No page contents, model replies, error text or capture paths enter the tables. A full two-build recount covers 2 × 6 × 3 × 4 × 2 = 288 cells. This is a selected four-view comparison, not a second replication of every upstream column.

The sample unit is a static fixture, not an individual reload or a production website. A retained fact is not proof of comprehension. Local BPE counts are not provider usage, money saved, or cost per successful task. Keep capture files and results private.
