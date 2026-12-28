[Simplified Chinese](README.zh-CN.md)

# Work range

For a frozen, resumable plan with device and timing factors, adaptive follow-ups and build comparisons, use [campaigns](CAMPAIGNS.md). The original runner below still accepts individual jobs, including `--only timeline,handoff`.

Does a browser agent finish a job correctly, once, and without an unwanted side effect? These tests use made-up sites on loopback. A seed determines their records. A judge checks the answer, the requests and what the site accepted. The drivers run fixed steps without a language model. See the [design](DESIGN.md) and [browser measurements](../README.md).

## Choose a language

English is the default. Set `RANGE_LANG=en` or `RANGE_LANG=zh` before starting the process. Any other value stops the run. The setting covers the sites, scenario list, instructions, check names and report. Use a separate output directory for each language.

For example, the English order table has a **Refunded** filter and an **Amount** sort button. The creator feed shows compact view counts such as 12.3K and provides the exact count in the counter’s `title` attribute. Changing languages preserves the seeded order IDs, amounts, positions and faults.

The three `metadata/table-*` reading exercises deliberately show a complete table in the language named by the scenario (Chinese, German or Arabic). The instructions and report stay in the language you selected. A few Unicode inputs test entry and read-back. The upload and download fixtures keep their original filenames on disk. English instructions use a local file URL for the sample video.

## Run

Use Node 22.13 or later. Run these commands in `work/`. Listing scenarios and testing their judges require no browser.

```bash
npm test
RANGE_LANG=zh npm test
node run.mjs --list
RANGE_LANG=zh node run.mjs --list
```

For the Playwright control, install the arena's locked dependency and point `ARENA_CHROME` to your Chrome executable. With no override the control uses the installed Chrome channel.

```bash
(cd ../arena && npm ci)
export ARENA_CHROME="$(command -v google-chrome)"
node run.mjs --arms playwright --only metadata/feed-pages --out ../out/work-demo
```

For [Waymark Browser](https://github.com/guangxiangdebizi/waymark-browser), set `RANGE_RELEASE` to a build containing `dist/index.js` and its dependencies. The runner starts its own instance with Waymark’s external IP check and startup tab disabled. To compare on the same job, use

```bash
node run.mjs --arms waymark,playwright --only metadata/feed-pages \
  --release "$RANGE_RELEASE" --seed 1 --reps 1 --parallel 1 --out ../out/work-pair
```

- `--only` takes comma-separated IDs or prefixes. Omit it for the full set. `--list` shows which drivers each job supports. A driver with no implementation for a job skips it.
- `--arms` defaults to `waymark`. `waymark-fast` asks for fast input. `playwright` uses Chrome directly. `WAYMARK_RELEASE` can supply the default for `--release`. `--headed` opens the control with a window and requests a window for the shared Waymark instance.
- Start with `--parallel 1`. Some scenarios create extra instances, stop a test browser or run on a shifted process clock. Use a machine with room for them. The browser and site keep their own clocks.
- The [faults](src/faults.mjs) include delay, error status, disconnect, truncated response, lost response after a write, hang and sign-out. For example, a lost reply after publishing should prompt a read-back before another attempt.

## Read the result

Each run appends a line to `results.jsonl` with `lang` set to `en` or `zh`. The runner treats older rows without `lang` as Chinese and refuses to append results in a different language. It leaves existing rows intact. The next invocation skips existing combinations of scenario, arm and seed, including failures. Use an empty output directory to rerun a failure or change builds. The default is `out/work-latest` at the repository root.

`report.md` shows successes with a 95% interval, per-scenario medians, calls and reply sizes where available, and failures by seed. Small samples give wide intervals. Inspect individual checks in the JSONL, including missing or repeated items. A failure without a `known` marker makes the command exit unsuccessfully. Keep reports private because they can include paths and hardware details.

To add a job, define the world in `sites/` and the task, steps and judge in `scenarios/`. Add the same keys and placeholders to [English](i18n/en.json) and [Chinese](i18n/zh.json). Use stable selectors or catalogue labels in both drivers. Add a wrong-answer example for each check in `test/judges/`. See [contributing](../CONTRIBUTING.md).
