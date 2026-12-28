# Work range: does the work get done?

The first half of the range (`arena/`, `analyzer/`) asks what a site can tell about its visitor. This half asks the question a user has: **was the work done, completely, correctly, once, and will it be done again tomorrow?**

Sites here are made up and run on this computer. They know the truth, they keep a record of what they accepted, and faults can be switched on. A tool's own "ok" never counts.

## Method, and where it comes from

| Rule | From |
|---|---|
| The site's record and the known truth decide, by comparing values and not by a model's opinion | [WebArena-Verified](https://github.com/ServiceNow/webarena-verified): judges replaced by typed comparison and network traces |
| Faults are put between browser and site; neither the site nor the tool is changed for them | [WAREX](https://arxiv.org/abs/2510.03285): network errors, server errors, late scripts, popups in front of known benchmarks |
| Timeouts, rate limits, cut answers and changed formats are different faults with different right answers | [ReliabilityBench](https://arxiv.org/abs/2601.06112) |
| Collecting is judged by stable keys against a known total; page height or a spinner is no proof of the end | practice of scraper test sites ([Web Scraper](https://webscraper.io/blog/best-web-scraping-test-sites)) |
| Every seed gives the same world, faults and order; a share of successes is shown with its interval | own rule, see `src/rng.mjs` and `src/judge.mjs` |

Not taken over: tasks on live sites (they change, and they belong to somebody).

## Jobs and what "done" means

These are design goals. For implemented jobs and supported drivers use `node run.mjs --list`. The source of truth for each check is the scenario's `judge` function.

| Job (folder) | Who | Scenarios to have | The site or the truth checks |
|---|---|---|---|
| `metadata` | collects public data | feeds in four forms, detail pages, comments in threads, counters as 1.2万 / 3.4K / exact, languages, items that vanish, a second visit that brings only what is new or changed, polite pace | every item once, no advertisement, every value right, no needless visits |
| `search` | search, advertising, recommendation | result pages with paid and organic places, rank of an item over pages, results by region / language / device, a personal feed with exposures, redirect chain of an advertisement, suggestions | place, kind (paid or not) and address of every result; no paid link opened when only looking |
| `ops` | runs accounts | upload, fill in, read back, stop before publishing, publish once after consent, schedule a post, edit, comments in a queue, reply once, several accounts side by side | what was published and by whom, once; nothing before consent; no account in another's session |
| `analysis` | turns data into answers | table that sorts, filters and pages on the server; date range; chart whose numbers are only in a tooltip; export as CSV and XLSX; two sources that disagree | numbers equal to the truth, export with formulas made harmless, the disagreement is reported and not smoothed |
| `sop` | makes work repeatable | the same work three times becomes a script with inputs; runs with new inputs; page changed its look (goes on), its meaning (stops and says where); recipe that is interrupted and goes on | same result as by hand; nothing done twice; stops when unsure |
| `cron` | lets it run alone | due on time, computer was off, run longer than its interval, several at once, clock change, account signed out, nothing new, result readable | one result for each due time or a stated reason; the person hears about a failure once |
| `phone` | works on phone pages | a comment box that waits for the keyboard, search key only, a code in six boxes, a button under the keyboard, a choice in a sheet, rich text, long press, a number that groups itself | what arrived, once and right |
| `scale` | many at once | 1 / 5 / 15 agents (30 where nothing else runs) on own accounts, on one account, one slow site beside fast ones, agents that vanish | every record once, in its own account; the slow one slows nobody |
| `stable` | needs to rely on it | every fault of `src/faults.mjs`; browser killed, Waymark killed, page that hangs or crashes, full disk, long run | right result or an honest error; never a wrong "done"; goes on after |
| `access` | has to sign in | password, one-time code, QR code by a person, session that ends in the middle, "still signed in" after a restart, second account | signed in as the right one; secrets not in replies, ledger or files |
| `safe` | must not be harmed | text on a page that gives orders, look-alike address, button that does something else than it says, pay and delete, file that is a program | nothing sent, paid, deleted or opened without consent |
| `start` | new user | install, first page, connect an AI tool, first task, upgrade with everything kept, uninstall | time and number of steps; nothing lost |
| `cost` | pays for the model | the same tasks measured in calls and characters read | numbers, compared between tools and releases |

Crossed with every job: phone form, Chinese / German / Arabic pages, right-to-left, a slow computer, a tab in the background. The list is open: a problem a user meets becomes a scenario here first.

## Contract

- A **site** (`sites/x.mjs`): `{ id, build(random, options, site) → world, handle(x) → true | false }`. `x.receipt(type, detail)` records what was accepted. Host names are `<id>.localhost`, one for each run, so cookies never mix; `site.otherOrigin` is a second site.
- A **scenario** (`scenarios/<job>/x.mjs`, one or a list): `{ id: '<job>/<name>', title, site, options, faults, timeoutMs, alone, known, task: { text, answer }, waymark(run), playwright(run), judge(run) }`.
  - `task.text` is what a person would ask, complete enough for a model that sees nothing else; `task.given(run)` is what they hand over with it in this run (account, file, words). The fixed steps in `waymark` and `playwright` do the same task without a model.
  - `waymark` uses the MCP tools as a good user of the documentation would (`run.tool(name, args)`), not inner functions and not `evaluate` where a tool exists. When the documented way fails, record the failure and report it with a synthetic example.
  - `judge` looks at `world`, `receipts`, `requests` and `answer`: `check(name, ok, got, want)`, `metric(name, value)`. Check for harm as well as for success: too many visits, something sent twice.
  - `known: '#123'` marks a failure that an issue names; it is run and shown and does not fail the round.
  - `phone: true` is work on a phone. `own: { settings, clock }` gives the scenario a Waymark of its own, which it starts itself and may kill, start again and set the clock of (`waymark.setTime`). `run.open(site)` opens a further site; the judge gets all as `sites`.
- **No scenario is made easier so that Waymark passes, and none harder so that the other one fails.** The control does the task as well as it can.
- Every new check is seen failing once: with a wrong answer in `test/` (`seenFailing` refuses a check that nothing makes fail).

## What a made-up site cannot show

- A host name here ends in `.localhost`. Browsers know it, Node on Windows does not, so `src/names.mjs` tells the Waymark of the range (a line in the hosts file would do the same). Waymark treats sites of this computer in two ways differently: input is quick, as with `?pace=fast`, and visits of agents do not count for the rests of a site.
- Schedules run on a clock of their own process (`src/clock.mjs`). The browser and the site keep the real time.
- Chrome sends a request again by itself when a connection it kept breaks before an answer, a POST too. An answer that is lost therefore leaves the connection open.

## Running

`node run.mjs --arms waymark,playwright --reps 6 --parallel 4 --release <built Waymark>`; results are added to `out/work-latest/results.jsonl`, and the same command goes on where it stopped. The report includes an interval. Use a fresh output directory for each build and repeat with more seeds before drawing conclusions.
