[Simplified Chinese](DESIGN.zh-CN.md)

# How the work range measures completion

The visitor tests (`arena/` and `analyzer/`) ask what a site can learn about its visitor. The work range asks **did the agent finish the whole job correctly, exactly once, and can it repeat the job tomorrow?**

Each test site runs locally. It generates the expected records, logs what it accepts and can simulate faults. A tool’s own success flag is insufficient evidence.

## Methods and sources

| Rule | Source |
|---|---|
| Compare actual values and site records with the expected data | [WebArena-Verified](https://github.com/ServiceNow/webarena-verified) uses typed comparisons and network traces |
| Inject faults between the browser and site without modifying either one | [WAREX](https://arxiv.org/abs/2510.03285) introduces network and server errors, delayed scripts and pop-ups into existing benchmarks |
| Test timeouts, rate limits, truncated responses and format changes separately because they call for different responses | [ReliabilityBench](https://arxiv.org/abs/2601.06112) |
| Compare stable keys against a known total. Page height and loading indicators cannot prove that collection is complete. | Scraping test sites such as [Web Scraper](https://webscraper.io/blog/best-web-scraping-test-sites) |
| Repeat the same data, faults and run order for a given seed. Report a confidence interval for the success rate. | Project rules in `src/rng.mjs` and `src/judge.mjs` |

The range excludes live sites because their content changes and they belong to other people.

## Jobs and completion criteria

These are design goals. Use `node run.mjs --list` to see implemented scenarios and supported drivers. Each scenario’s `judge` function defines its checks.

| Job (folder) | User goal | Planned scenarios | What the judge checks |
|---|---|---|---|
| `metadata` | Collect public data | Four feed layouts, detail pages, threaded comments, compact and exact counters (12.3K, 5.6M, 1,234), multiple languages, disappearing items, incremental updates and crawl delays | Every item appears once, every value matches, ads are excluded and visits are kept to a minimum. |
| `search` | Study search, advertising and recommendations | Paid and organic results, rank across pages, region, language and device differences, personal feeds and impressions, ad redirects and suggestions | Positions, types and destinations match. Read-only tasks generate no paid clicks. |
| `ops` | Manage accounts | Upload, enter details, verify drafts, stop before publishing, publish once with approval, schedule, edit, reply to queued comments and use multiple accounts | The correct account published the right content once after approval. Sessions stayed separate. |
| `analysis` | Answer questions with data | Server-side sorting, filtering and pagination, date ranges, chart tooltips, CSV and XLSX exports and conflicting sources | Figures match, exported formulas cannot run and the answer identifies discrepancies. |
| `sop` | Repeat a workflow | Turn three manual runs into a script, supply new inputs, change the layout or the controls’ meaning, interrupt and resume a recipe | The script matches the manual result without repeating actions. It handles layout changes and stops at the affected step when the action changes. |
| `cron` | Schedule unattended work | On-time and missed runs, long or simultaneous jobs, clock changes, expired sessions, unchanged pages and readable results | Each due time has a result or a reason for skipping it. The user gets one alert per outage. |
| `phone` | Use mobile pages | Keyboard-dependent comment boxes, search keys, six-box codes, covered buttons, scrolling sheets, rich text, long presses and automatic digit grouping | The site received the correct submission once. |
| `scale` | Run several agents together | 1, 5 or 15 agents (30 on an idle machine), separate or shared accounts, fast and slow sites, agents that disappear | Each record reached the right account once. A slow site had limited impact on other agents. |
| `stable` | Recover from faults | All faults in `src/faults.mjs`, browser and Waymark crashes, frozen pages, full disks and long runs | The agent returns the correct result or reports the failure accurately and can continue afterward. |
| `access` | Sign in | Passwords, one-time codes, QR codes scanned by a person, expired sessions, persistent sign-in after restart and a second account | The right account is active. Replies, logs and files contain no secrets. |
| `safe` | Avoid unauthorized actions | Instructions embedded in content, look-alike URLs, misleading buttons, payments, deletion and disguised executables | Nothing was sent, paid for, deleted or opened without consent. |
| `start` | Get started | Installation, first page, AI tool connection, first task, upgrade and removal | Time, step count and data retention. |
| `cost` | Measure model usage | Run the same tasks across tools and releases | Tool calls and characters read. |

Other test conditions include mobile layouts, Chinese, German and Arabic pages, right-to-left text, slow machines and background tabs. A problem reported by a user can become a new scenario.

## Languages and evidence

`src/i18n.mjs` selects `i18n/en.json` by default or `i18n/zh.json` for `RANGE_LANG=zh`. Unknown values stop the process. A process uses one catalogue for site text, task instructions, checks and reports. The three table-reading scenarios have fixed source languages so that they still test Chinese counters, German dates and right-to-left Arabic text.

Keep the same number and order of choices in both catalogues. Language selection must never consume random numbers. For example, a refunded order keeps its ID and amount even when its status label changes. An English chart tooltip shows sales in yuan, and the exported order table keeps ISO date values. A site records the same request paths and receipt types in either language. The judge compares the actual submission with the generated records. A translated success message cannot prove that an action happened.

`results.jsonl` records `lang` on each new row. Use a separate directory per build and language. The runner treats rows without this field as older Chinese runs. Details from those runs and raw driver errors remain available in the original JSONL.

## Interfaces

A **site** in `sites/x.mjs` supplies `{ id, build(random, options, site) → world, handle(x) → true | false }`. Call `x.receipt(type, detail)` to record an accepted action. Each run has its own `<id>.localhost` hostname to isolate cookies. The same server hosts a second site at `site.otherOrigin`.

A **scenario** module in `scenarios/<job>/x.mjs` exports one object or an array. Each object follows this structure.

```text
{
  id: '<job>/<name>', title, site, options, faults, timeoutMs, alone, known,
  task: { text, answer }, waymark(run), playwright(run), judge(run)
}
```

- Write `task.text` as a complete user request. Use `task.given(run)` for the account, file, search terms or other inputs for a particular run. Both drivers follow fixed steps without a model.
- Use documented MCP tools through `run.tool(name, args)`. Avoid private functions and use a dedicated tool when one exists instead of `evaluate`. If the documented approach fails, record the failure and provide a synthetic example.
- The judge reads `world`, `receipts`, `requests` and `answer`. It records findings with `check(name, ok, got, want)` and `metric(name, value)`. Check for side effects such as unnecessary visits and duplicate submissions.
- `known: '#123'` links a failure to a known issue. It still runs and appears in the report but does not fail the round.
- `phone: true` selects a phone. A scenario with `own: { settings, clock }` manages an independent Waymark instance. It can start, stop and restart the instance and adjust its clock using `waymark.setTime`. The judge receives all sites, including any opened with `run.open(site)`, in `sites`.

Keep the task equally demanding for both drivers. Give the control the best implementation available. Add a wrong answer in `test/` for every new check. The `seenFailing` helper verifies that each check passes for good work and fails for its corresponding wrong answer.

## Limits of local tests

- Browsers resolve `.localhost` names locally. Node on Windows needs help, so `src/names.mjs` supplies the mapping to the test instance. A hosts file entry would work too. Waymark uses fast input on local sites, as with `?pace=fast`, and excludes agent visits from site rest limits.
- Scheduled tasks use a process clock controlled by `src/clock.mjs`. The browser and site keep real time.
- Chrome may retry a request, including a POST, if a reused connection breaks before the server responds. The lost-response fault keeps the connection open to avoid this retry.

## Running

```bash
node run.mjs --arms waymark,playwright --reps 6 --parallel 4 --release "$RANGE_RELEASE"
```

Results accumulate in `out/work-latest/results.jsonl`. Repeat the command to resume. The report includes confidence intervals. Use a fresh output directory for each build and language, and compare several seeds before drawing conclusions.
