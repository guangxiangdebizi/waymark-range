# Architecture

Follow one visit through Waymark Range 0.5.0 to see who measures what, how a comparison is made and which files survive withdrawal.

[简体中文](architecture.zh-CN.md) · [Guides](README.md)

- [Two kinds of run](#two-kinds-of-run) · [One visit](#one-visit)
- [One round](#one-round) · [From difference to finding](#from-difference-to-finding)
- [Work range](#work-range) · [Module map](#module-map)
- [Storage and retention](#storage-and-retention) · [Trust boundaries](#trust-boundaries)
- [Where do I change X?](#where-do-i-change-x)

## Two kinds of run

The **arena** observes a browser during a visit. The **work range** checks the result of a job. Both can drive the same [Waymark Browser build](https://github.com/guangxiangdebizi/waymark-browser). They start separate instances and write separate reports.

```mermaid
flowchart TD
    L["loop.py"] --> C["Scripted Chrome"]
    L -->|MCP| W["Waymark Browser"]
    R["work/run.mjs"] -->|MCP| W
    R --> P["Playwright"]
    C --> S["Arena site"]
    W --> S
    W --> F["Fictional site"]
    P --> F
    S --> E["Arena export"]
    E --> A["Offline analyzer"]
    A --> B["Browser report"]
    F --> J["Scenario judge"]
    J --> T["Work report"]
```

The loop asks the arena CLI for invitations and an export. It calls the analyzer locally. The work runner instead gives a judge the expected records and what the site accepted. MCP is the tool interface that the drivers use to operate Waymark.

## One visit

A fresh visit to the home page shows an explanation. An invitation opens the consent form. Only agreeing starts a session. The second checkbox grants **separate permission** to use input rhythms for imitation training.

```mermaid
sequenceDiagram
    participant B as Browser
    participant S as Arena
    participant D as Store
    B->>S: Open private invitation
    S->>D: Check token and available places
    S-->>B: Show consent and task count
    B->>S: Agree and start
    S->>D: Save session and permissions
    S-->>B: Set cookie and open task list
    B->>S: Send page, frame and worker probes
    S->>D: Save readings and network data
    loop Each task
        S-->>B: Show seeded task
        B->>S: Send event batches and answer
        S->>D: Save events and grading checks
    end
    opt Review and withdraw
        B->>S: Open My data
        S-->>B: Show this session
        B->>S: Confirm withdrawal
        S->>D: Delete by participant and clean exports
        S-->>B: Request removal of browser marks
    end
```

[The operator](../arena/src/server/invites.mjs) assigns the actor, run and task options when creating the link. A shared invitation can reuse a participant code when the browser still has its session for that link. Save the personal withdrawal address on the task list. A shared link alone cannot identify whose data to remove.

<details>
<summary>What happens between consent and the first task?</summary>

1. [The server](../arena/src/server/app.mjs) checks the token, expiry, remaining places, agreement and disk space. It creates a session and tests whether the browser returns the cookie. A keyed URL can carry the session when cookies fail.
2. With both entries running, an automatic invitation starts at the proxy. The route page tries the direct entry and can stay on the proxy. The session records the chosen `entry`. Check `entry_changed` and any row-level `entry` before comparing.
3. On the task list, [the browser](../arena/public/fp/run.js) looks for earlier marks, checks functions and asks frames and workers for readings. It makes test requests. The server can describe a connection already open when consent was given. It writes observations against the new session.
4. The browser sends named readings and a map of larger data blocks. Only missing blocks need uploading. It tries to leave marks and sample timings. A 25-second fallback enables the start button even when a probe stalls. Later task pages repeat the short automation checks.
5. The [task generator](../arena/src/tasks/index.mjs) uses seed, kind and repetition. The page gets the instructions. The answer key stays on the server. A saved submission marks the task done even when a check failed. Look at `ok` and `checks` in `extra/tasks.jsonl` for correctness.

</details>

## One round

An **arm** is one named driver configuration. A **visit** is one session. A **round** collects arms under a run ID. Start the arena first. After the [paired run setup](../README.md#run-a-round-against-waymark), run this from the repository root.

```bash
python loop.py --arms arms/pair.json --run r_pair --machine m_demo --tasks slider --reps 1
```

1. **Resolve the arms.** [loop.py](../loop.py) requires scripted Chrome (`plain-chrome-cdp`). In [pair.json](../arms/pair.json) it is paired with Waymark. A derived arm names an earlier `from` and changes exactly one key.
2. **Start the drivers.** Each active Waymark arm gets a separate folder and loopback port. The loop reads its version from `/health`. [Chrome](../arena/tools/drive-chrome.mjs) uses Playwright. [Waymark](../arena/tools/drive-waymark.mjs) uses fixed MCP steps. A `person` arm waits for a local participant only with `--people`.
3. **Play in order.** Within each repetition the loop issues a new invitation for each active arm. The run ID seeds the tasks. Loop `--reps` repeats visits. Arena invite `--reps` repeats tasks inside one visit.
4. **Collect and compare.** The loop closes its Waymark instances, appends driver outcomes to `plays.json` and fetches the run export. If every visit failed, it stops before building a new report. A partial failure can leave a report and a nonzero exit.
5. **Read the files.** Under `out/r_pair/`, start with `plays.json`, `samples.json` and `report.md`. `tells.json` counts fingerprint check hits by arm. Repeating the command adds visits. With the same arms and run, `--report-only` reads the local export without launching browsers or fetching data.

<details>
<summary>Which control and which sample count?</summary>

The opening comparison uses the **first scripted Chrome** in the arms file. The loop's later raw-value tables use the configured control and can also compare a derived arm with its parent. Without an explicit control the resolver prefers a scripted Chrome parent for a derived Chrome arm, then Chrome with matching device, proxy variable and entry, then another Chrome. Check which one the table names.

| Readout | Unit and threshold |
|---|---|
| [Arena progress](../arena/src/server/progress.mjs) | Target 20 groups per kind and device. Requires completed fingerprinting and all planned tasks submitted. Counts agent sessions and distinct human participant codes. Excludes people’s visits with automation traces. |
| [Loop samples](../loop.py) | Target 20 groups per arm. Counts exported agent sessions and distinct human codes after trace filtering. Can include partial visits. Check machine counts too. |
| [Round comparison](../analyzer/range_analyzer/round.py) | Minimum five usable visits per side for a reading. `--min-visits` can raise it. Human groups are listed separately in the usual Chrome comparison. |

One visit checks the pipeline. Twenty visits on one machine still describe one machine. Use [independent groups](../analyzer/docs/03-study-protocol.md) for a labeled study. To change builds while holding tasks fixed, reuse the seed in separate datasets. For the loop, use the same run ID with fresh `ARENA_DATA` and `RANGE_OUT` and restart the site.

</details>

## From difference to finding

The opening of `report.md` and the standalone [round command](../analyzer/README.md#compare-one-round) use the same comparison. The latter writes `leaks.md` and `leaks.json`. Read the control, coverage and sample warnings first. **A missing reading is unknown.**

| Report layer | How an item gets there |
|---|---|
| 1 · Rule | A known check fires in the tested arm and never in the control. Both have enough evaluated visits and their 95% Wilson intervals do not overlap. |
| 2 · Stable difference | A value, list member, ordering or numeric range separates the groups without an existing rule covering the finding. The comparison checks conditions and direction. |
| 3 · Unresolved | Too few readings, only one side measured, a shared rule hit, unstable or close results, a control-side trace, or a confounding condition can leave a question open. |

**Example.** Suppose `navigator.webdriver` is true in every scripted Chrome visit and false in the tested arm. The difference repeats, but the trace belongs to Chrome. [Polarity](../analyzer/range_analyzer/polarity.py) puts it under `control_tell`. Matching scripted Chrome alone cannot tell you how a human operates a browser.

<details>
<summary>Follow a reading through the Python files</summary>

1. [schema.py](../analyzer/range_analyzer/schema.py) loads the three core files. [arena.py](../analyzer/range_analyzer/arena.py) expands compound readings. [signals.py](../analyzer/range_analyzer/signals.py) resolves aliases for checks. For example, the HTTP and JavaScript user agents remain separate sources.
2. [fingerprint.py](../analyzer/range_analyzer/fingerprint.py) checks consistency. [behavior.py](../analyzer/range_analyzer/behavior.py) derives measures such as click duration. [rules.py](../analyzer/range_analyzer/rules.py) skips unavailable inputs. The round counts each rule separately. The weighted rule score belongs to the separate labeled analysis.
3. [contrast.py](../analyzer/range_analyzer/contrast.py) groups raw readings by source, name, context and request type or realm. One visit gets one vote even if a value recurs. A value or list item seen in every measured visit on one side and none on the other can qualify. Header order uses relative pairs. A recorded `context.failed` is itself an occurrence.
4. For variable numeric readings it can compare per-visit medians. Clear ranges must be disjoint. The gap must be at least the wider range. Median magnitudes must differ by at least 20% of the larger one, or the medians must differ in sign. A separation seen only after dropping outliers stays unresolved.
5. [round.py](../analyzer/range_analyzer/round.py) sets aside expected device changes, ambient readings and version-only changes. Different engine versions can explain API differences. It flags different runs, device classes, recorded machine sets when complete, or mixed configurations within a group. These warnings can demote stable differences. Check the actual entry and tasks yourself.
6. The polarity check also covers `automation.webdriver.value`, higher inspector name or stack counts in the control, and lower `event.mousemove.buttons` there. [wording.py](../analyzer/range_analyzer/wording.py) groups related evidence. The loop’s later raw-value tables use simpler filters. A line there can still be unresolved in the opening.

</details>

## Work range

[work/run.mjs](../work/run.mjs) discovers scenarios, selects supported driver methods and shuffles combinations of scenario, arm and seed. Each site starts on loopback with seeded records. The runner supports `waymark`, `waymark-fast` and `playwright`. Scenarios supply fixed steps. Some need a separate Waymark instance, a shifted process clock or an exclusive run.

For example, [ops/publish-unsure](../work/scenarios/ops/studio.mjs) simulates a lost reply after publishing. The site can have accepted a write even if the driver saw no reply. The judge can check receipts for a duplicate. A pass requires at least one check, every check passing and no driver error. Site errors also produce a failed check. A `known` failure stays in the report but does not by itself fail the command.

<details>
<summary>Find a job by the result you need to verify</summary>

| Check | Implemented scenarios |
|---|---|
| Collection and search | [Feeds](../work/scenarios/metadata/feed.mjs), [work details](../work/scenarios/metadata/works.mjs), [rank and ads](../work/scenarios/search/results.mjs) |
| Writes and analysis | [Drafts, publishing and replies](../work/scenarios/ops/studio.mjs), [tables, charts and files](../work/scenarios/analysis/books.mjs) |
| Repeat runs | [Procedures and recovery](../work/scenarios/sop/desk.mjs), [schedules](../work/scenarios/cron/daily.mjs) |
| Devices and load | [Phone pages](../work/scenarios/phone/pages.mjs), [concurrent agents](../work/scenarios/scale/crowd.mjs) |
| Failures and side effects | [Faults and recovery](../work/scenarios/stable/stock.mjs), [misleading pages and actions](../work/scenarios/safe/trap.mjs) |

Run `node work/run.mjs --list` from the repository root for current IDs and supported methods. The [design notes](../work/DESIGN.md) also describe proposed jobs.

</details>

## Module map

The first column links to the folder. The next names the main files.

| Folder | Files and responsibility | Guide | Tests |
|---|---|---|---|
| [Root](../) and [arms](../arms/) | `loop.py` resolves arms, drives visits and writes comparisons | [Loop](../arena/README.md#loop-settings) | [Loop](../tests/test_loop.py) |
| [arena/bin](../arena/bin/) and [deploy](../arena/deploy/) | `arena.mjs` starts the site and manages data. `nginx-range.conf` defines the proxy | [Hosting](../arena/README.md#hosting) | [Entries](../arena/test/e2e/entries.test.mjs) |
| [arena/src/server](../arena/src/server/) | `app.mjs` routes sessions. `net.mjs` and `proxied.mjs` handle connections | [Entries](signals.md#entry-visibility) | [Transport](../arena/test/unit/transport.test.mjs) · [Proxy](../arena/test/unit/proxied.test.mjs) |
| [Server data](../arena/src/server/) | `ingest.mjs` checks input. `store.mjs`, `parts.mjs` and `export.mjs` manage files | [Contract](../arena/CONTRACT.md) | [Data](../arena/test/unit/data.test.mjs) · [Parts](../arena/test/unit/parts.test.mjs) |
| [arena/public](../arena/public/) and [catalog](../arena/catalog/) | `fp/run.js`, `recorder.js` and `raw.js` measure. `catalog.mjs` describes named rows | [Signals](signals.md) | [Coverage](../arena/test/e2e/completeness.test.mjs) · [Consent](../arena/test/e2e/consent.test.mjs) |
| [Task server](../arena/src/tasks/) and [pages](../arena/public/tasks/) | `index.mjs` makes and grades tasks. `common.js` submits answers | [Design](../arena/design.md) | [Tasks](../arena/test/unit/tasks.test.mjs) |
| [arena/tools](../arena/tools/) | `drive-chrome.mjs` and `drive-waymark.mjs` operate the site | [Pair](../README.md#run-a-round-against-waymark) | [Browser checks](../arena/test/e2e/) |
| [analyzer/range_analyzer](../analyzer/range_analyzer/) | `round.py` and `contrast.py` compare visits. `analysis.py` evaluates studies. `learn.py` prepares data | [Analyzer](../analyzer/README.md) | [Round](../analyzer/tests/test_round.py) · [Pipeline](../analyzer/tests/test_pipeline.py) · [Learn](../analyzer/tests/test_learn.py) |
| [work/src](../work/src/) | `arms.mjs` runs drivers. `server.mjs` hosts sites. `faults.mjs` simulates failures | [Run](../work/README.md) | [Core](../work/test/core.test.mjs) |
| [work/sites](../work/sites/) and [scenarios](../work/scenarios/) | `feed.mjs` builds the example site and its namesake scenario defines the judge | [Contract](../work/DESIGN.md#interfaces) | [Judges](../work/test/judges.test.mjs) |

## Storage and retention

**Withdrawal covers all sessions for one participant code.** [Deletion](../arena/src/server/store.mjs) removes personal invitations, removes those sessions, sweeps unused blocks and scrubs matching rows and unused parts in registered, writable exports at their original paths. Shared invitations remain available to others. Revoking a link alone leaves the sessions intact.

Paths below are relative to `ARENA_DATA` (default `./data` in the arena working directory) unless specified.

| Where | What stays | Until when |
|---|---|---|
| `invites/` | Invitation metadata under a hash of the token | Valid for 14 days by default, normally one session or 200 for a shared link. Expiry blocks use. Revocation or personal deletion removes the file. |
| `sessions/<id>/` | `session.json` with secret hash, JSONL readings and events, compressed stream and `parts/` | Withdrawal, operator deletion or age from session start. Default 90 days. Sweep at startup and every six hours. `ARENA_RETENTION_DAYS=0` disables age removal. |
| `pool/` | Compressed blocks shared by content hash using hard links where supported | Swept when no session still links to them. |
| `exports.json` and `deletions.jsonl` | Export paths and deletion time, reason and count respectively | No automatic expiry here. The deletion log omits participant and session IDs. |
| Browser | Secure session cookie, pending stream batches in tab storage, [site marks](signals.md#storage-marks) | Cookie lasts one day. Pending batches can retry in the tab. Mark cookie and HTTP cache use the retention period capped at 365 days, or 365 when disabled. Other stores have their own lifetimes. |
| CLI export directory | Three core files and `extra/`, including `progress.json` | Registered files can be scrubbed. Refresh aggregate progress with a new export. |
| `RANGE_OUT/<run>/` and other output folders | Loop export, driver files, logs, profiles, reports, analysis and training outputs | The arena cannot clean derived files, moved copies, backups or remote downloads. Remove these separately. |
| Work output, default `out/work-latest/` | `results.jsonl`, `report.md`, `files/` and runner state | Managed separately. Restart skips previously recorded combinations, even failed ones. Use a fresh directory to rerun. |

The withdrawal response expires the cookie, asks the browser to clear site data and runs [marks.js](../arena/public/fp/marks.js). After server-only deletion the landing or invitation page can detect an orphaned mark cookie on return. A browser that never returns or lacks that cookie can retain marks. Closing a tab does not withdraw a visit.

## Trust boundaries

- **Visitor and site.** Keep invitation, session and withdrawal URLs private. The server assigns actor labels, checks the session and filters submissions. JavaScript readings remain claims from that browser. The other origin uses a one-time frame key. The [parent page](../arena/public/fp/run.js) checks the frame window and origin. The [frame](../arena/public/fp/frame.js) checks the parent origin.
- **Proxy and site.** Only a trusted proxy should supply `X-Range-*`. Keep the backend on loopback and overwrite those fields. Review logs for links and addresses. See the [deployment example](../arena/deploy/nginx-range.conf).
- **Host and analysis.** Keep participant data and analysis on the host as promised on the consent page. Use optional SSH fetch only for agent-only runs. Even a filtered export can identify a device. For imitation use [the permission filter](../analyzer/README.md#prepare-data-for-training) with `for_generating=True`.
- **Driver and site.** Use systems you own, synthetic task data and isolated profiles. The work runner uses local sites. The [optional published-method comparison](../analyzer/README.md#published-methods) executes separately supplied code. Review it and its terms before use.

## Where do I change X?

| Change | Start here | Also check |
|---|---|---|
| Invitation or consent | [Links](../arena/src/server/invites.mjs) and [page text](../arena/src/server/pages.mjs) | [Version gate](../arena/src/server/config.mjs) and [withdrawal](../arena/src/server/app.mjs) |
| New signal or exclusion | [Probe code](../arena/public/fp/) and [exclusions](../arena/public/fp/exclusions.js) | [Ingestion](../arena/src/server/ingest.mjs), [catalogue](../arena/catalog/catalog.mjs) and [contract](../arena/CONTRACT.md) |
| Task or arm | [Generator](../arena/src/tasks/index.mjs), [page](../arena/public/tasks/) or [arm files](../arms/) | [Both drivers](../arena/tools/) and [loop validation](../loop.py) |
| Rule or interpretation | [Checks](../analyzer/range_analyzer/fingerprint.py), [rules](../analyzer/range_analyzer/rules.py) and [polarity](../analyzer/range_analyzer/polarity.py) | [Wording](../analyzer/range_analyzer/wording.py) and [round examples](../analyzer/tests/round_sample.py) |
| Job or failure mode | [Sites](../work/sites/), [scenarios](../work/scenarios/) and [faults](../work/src/faults.mjs) | [Examples the judges must reject](../work/test/judges/) |

**Next** · [Look up a signal →](signals.md)
