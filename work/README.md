# Work range

Does a browser agent finish a job correctly, once, and without an unwanted side effect? These tests use made-up sites on loopback. A seed determines their records. A judge checks the answer, the requests and what the site accepted. The drivers run fixed steps without a language model. See the [design](DESIGN.md) and [browser measurements](../README.md).

## Run

Use Node 22.13 or later. Run these commands in `work/`. Listing scenarios and testing their judges require no browser.

```bash
npm test
node run.mjs --list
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

Each run appends a line to `results.jsonl`. The next invocation skips existing combinations of scenario, arm and seed, including failures. Use an empty output directory to rerun a failure or change builds. The default is `out/work-latest` at the repository root.

`report.md` shows successes with a 95% interval, per-scenario medians, calls and reply sizes where available, and failures by seed. Small samples give wide intervals. Inspect individual checks in the JSONL, including missing or repeated items. A failure without a `known` marker makes the command exit unsuccessfully. Keep reports private because they can include paths and hardware details.

To add a job, define the world in `sites/` and the task, steps and judge in `scenarios/`. Add a wrong-answer example for each check in `test/judges/`. See [contributing](../CONTRIBUTING.md).
