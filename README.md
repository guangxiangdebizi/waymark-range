# Waymark Range 0.5.0

[简体中文](README.zh-CN.md) · [Waymark Browser](https://github.com/guangxiangdebizi/waymark-browser) · [Changelog](CHANGELOG.md) · [MIT](LICENSE)

<div align="center">

[![CI](https://github.com/guangxiangdebizi/waymark-range/actions/workflows/ci.yml/badge.svg)](https://github.com/guangxiangdebizi/waymark-range/actions/workflows/ci.yml)
[![MIT](https://img.shields.io/badge/license-MIT-2b7489)](LICENSE)

<img src="docs/images/en/mydata.png" width="760" alt="A visitor's own page: 249 values the site has read, with two highlighted because the page and its workers disagree">

*What one visit showed: 249 values. Two are highlighted because the page and its workers disagree.*

[Guides](docs/README.md) · [A visit in pictures](docs/tour.md) · [How it is built](docs/architecture.md) · [Every signal](docs/signals.md) · [Security policy](SECURITY.md)

</div>

**[Paper experiments](paper/README.md)** · Compare complete tool replies, measure the same task under different read policies, freeze full benchmark schedules and verify reliability and field evidence. Runs and participant records stay outside Git.

**New on main:** The [challenge range](challenges/README.md): KINDS kinds of verification challenge drawn here from seeds, five levels each, with looks that change over time. Every layer between the question and the receipt is scored apart, and people, models and hands can be measured on the same frozen questions. [Generators against detectors](paper/generation/README.md): pointer and typing models judged only by detectors taught anew on people neither side has met.

[Run a time-aware campaign](work/CAMPAIGNS.md) to test a return visit before, at or after expiry. Compare builds on the same jobs and separate failure-triggered runs from held-out seeds. [Try the local verification study](study/README.md) to compare visual and text exercises with fixed or adaptive guidance. [Methods and evidence limits](docs/experiments.md).

For browser developers, agent authors and researchers. Run a site you own to find out what a page can observe about a browser and its operator. Compare an automated browser with ordinary Chrome on the same computer. Then check whether the agent can finish a job on a made-up site with a known answer.

**Use only systems you own and invite only people who agree to take part.** Keep links, recordings and reports private. Pages, tasks and reports are in English. Set `RANGE_LANG=zh` for Chinese.

## How the parts fit

`loop.py` gives [Waymark](https://github.com/guangxiangdebizi/waymark-browser) and a scripted Chrome matching tasks on the [arena](arena/README.md). The site saves observations after consent. The [analyzer](analyzer/README.md) reads the export offline and reports differences. Change one setting or build, then repeat. The [work range](work/README.md) tests the same Waymark build separately. Its sites record what actually happened, so a successful tool call alone cannot pass a job.

## Why this is open source

I want people to be able to ask what a website can see about their browser and check the answer on a site they control. Opening Waymark Range is my contribution to network security, AI security and data security worldwide. I hope countries, companies, other organisations and individuals can each use these tests to strengthen their security infrastructure, even one check at a time. I firmly believe in open source as cooperation in which everyone gains: a test I share may help you spot something I missed, and yours may help me. If this resonates with you, wherever you are and whatever you work on, come and make progress together with me.

| Who | What you can do with Waymark Range |
| --- | --- |
| A company using browser agents | Check that a [draft on a simulated site](work/DESIGN.md) stays unpublished until approval. |
| A website operator or defender | [Compare direct and proxied visits](arena/README.md) to see which connection details disappear behind a proxy. |
| A privacy or data protection team | [Rehearse withdrawal](arena/README.md) and check that the participant's rows disappear from a registered, writable export. |
| A researcher or teacher | Use the [offline analyzer](analyzer/README.md) to distinguish a missing reading from a match with scripted Chrome. |
| A public body | [Set a retention period](arena/README.md) for sessions on a server you operate. |
| Someone on their own computer | [Issue yourself a private invitation](arena/README.md) and try the slider task with test data. |

[Open an issue](https://github.com/guangxiangdebizi/waymark-range/issues) with a small, fictional example of a test you'd add or a non-security bug. Keep invitations and session files private.

## Start on one computer

Use a POSIX shell in the repository root, Node.js 22.13 or later, Python 3.11 with venv, OpenSSL and a local Chrome executable. The commands use headless mode. If Chrome has another name, set `ARENA_CHROME` to its absolute path instead of using `command -v`.

```bash
export RANGE_LOCAL=1 ARENA_PORT=9730 ARENA_FRAME_PORT=9731 ARENA_STUN_PORT=0
export ARENA_CHROME="$(command -v google-chrome)" ARENA_TEST_CERT=1 ARENA_E2E_HEADED=0
python3.11 -m venv ../.range-venv
. ../.range-venv/bin/activate
python -m pip install -r analyzer/requirements.txt
(cd arena && npm ci && node bin/arena.mjs cert)
(cd arena && exec node bin/arena.mjs serve) &
site_pid=$!
```

Wait for `arena 0.5.0`. In the same shell run a single Chrome visit. This checks the path from invitation to report. Skip `cert` on later starts while the certificate exists.

```bash
python loop.py --arms arms/chrome.json --run r_smoke --tasks slider --reps 1
(cd arena && node bin/arena.mjs validate --dir ../out/r_smoke)
```

The main page is at `https://localhost:9730`. Opening it without an invitation just shows an explanation. The second port serves a frame. The loop trusts the local test key in its disposable browsers only. Keep this shell and the site open for the next round. Finish with `kill "$site_pid"`.

## What the site keeps

- A valid invitation and an explicit agreement start a session. The operator sets its label. A separate optional checkbox permits using a person's input rhythms to train an imitation model. Use fictitious task values only.
- The site records browser and device features, page, frame and worker readings, rendering and timing samples, HTTP and connection details, task outcomes, mouse and touch paths, scrolling, key categories and timing, focus and available motion events. Site-local marks measure return visits.
- The recorder excludes actual keystrokes and typed, selected or clipboard text. It does not request location, camera or microphone access. The server sees the address in memory. It stores the IPv4 /24 or IPv6 /48 prefix and can look up the network and country offline. Direct connections can include raw handshake bytes and masked HTTP/2 and SYN data. Treat exports as sensitive. See the [data contract](arena/CONTRACT.md).
- **My data** shows the participant's data and download. **Withdraw** deletes sessions under the participant code, personal invitations and matching records in registered exports still at their original locations. A shared invitation stays usable by others. Withdrawal clears browser marks. After server-side deletion a returning browser can clear them on its next visit. Otherwise some marks can remain.
- Sessions expire after 90 days by default. The server checks at startup and every six hours. `ARENA_RETENTION_DAYS=0` disables automatic removal. Expiry and invitation validity are separate. The operator must remove moved copies, backups, profiles and derived files, including reports and training exports. Keep participant data on the server as promised on the consent page.

## Run a round against Waymark

1. Prepare a built [Waymark Browser](https://github.com/guangxiangdebizi/waymark-browser) folder (0.40.2 or newer) with its dependencies and `dist/index.js`. For a source checkout beside this one, run `(cd ../waymark-browser && npm ci && npm run build)`. Set `RANGE_RELEASE` to that folder.
2. Choose a machine code without personal information. With the site still running, play one short task in each browser. The loop starts a separate Waymark instance. The paired arms use the same Chrome executable. The Waymark driver uses MCP and fixed steps. Local runs disable Waymark’s external IP check and startup tab.

```bash
export RANGE_RELEASE="$(cd ../waymark-browser && pwd)"
python loop.py --arms arms/pair.json --run r_pair --machine m_demo --tasks slider --reps 1
(cd arena && node bin/arena.mjs progress --run r_pair)
```

3. Inspect `out/r_pair/plays.json` for failed visits. Repeat the same command to add visits. For the desktop task set omit `--tasks` and use a new run ID. For another build set `RANGE_RELEASE` again and use a new run ID. The run ID also seeds the tasks. To hold the tasks fixed across builds, use the same ID with separate `ARENA_DATA` and `RANGE_OUT` directories and restart the site for each dataset.
4. Use `arms/default.json` for more settings. A derived arm changes exactly one key. Other examples cover graphics, phone emulation, windows, proxies and people. See [loop settings](arena/README.md#loop-settings).

## Read a report

Start with `out/r_pair/report.md`. Check **Sample size** and `samples.json` before interpreting a difference. The loop asks for 20 groups per arm. Arena progress counts completed sessions for agents and distinct participants without automation traces for people. The loop can also see partial sessions, so check progress and task outcomes. A single visit gives a lead.

Read the network and graphics table first. Then look at rule hits (`tells.json`), differing values by context and request, and behavior medians and ranges. A missing measurement is unknown. The analyzer's separate [round comparison](analyzer/README.md) needs at least five visits per side for its stable-difference checks. That threshold does not replace the loop's sample check.

## Work range

```bash
node work/run.mjs --list
node work/run.mjs --arms playwright --only metadata/feed-pages --out out/work-demo
```

The local sites generate data from a seed. Judges compare answers and site receipts with the expected records. A draft must stay unpublished. A list must contain every expected item once. Use `--arms waymark,playwright --release "$RANGE_RELEASE"` to compare both drivers on supported jobs. Inspect `results.jsonl` and `report.md` in the output directory. A repeated command skips finished scenario, arm and seed combinations. Use a new directory for another build. See [work examples and faults](work/README.md).

## Host for invited participants

Use the [hosting guide](arena/README.md#hosting) to replace the example domains, configure TLS, private storage and retention, and keep invite URLs and IPs out of logs. Use the same configuration for the server and its CLI. Test withdrawal before inviting anyone. Share each URL privately. With a shared link, ask participants to save their own withdrawal address.

```bash
(cd arena && node bin/arena.mjs invite --type human --shared --run r_people)
(cd arena && node bin/arena.mjs progress --run r_people)
```

A localhost link works only on this computer. Run analysis on the host for participant data. The optional SSH fetch copies exports to another computer. Use it for agent-only runs.

## Waymark Browser and fixes

[Waymark Browser](https://github.com/guangxiangdebizi/waymark-browser) is the MIT browser project. Its Python package is `waymark-browser`. This repository measures it. Reproduce a difference, check the control, isolate one change, then rerun the browser comparison and the relevant job. File a minimal synthetic example without session files.

- The [0.3 notes](CHANGELOG.md) describe a control error. A Playwright launch flag changed the TLS ClientHello and JA4 in Chromium 159. The range removed it from the control.
- The [0.4 notes](CHANGELOG.md) explain how the site records browser functions and changes after load. The [Browser changelog](https://github.com/guangxiangdebizi/waymark-browser/blob/main/CHANGELOG.md) records a real fix in 0.38.0. A script that answered graphics card queries stood out in six of six range visits. New accounts now use the host card by default. In 0.37.0, the phone keyboard began taking space on the page so waiting comment boxes could open. The [phone scenarios](work/scenarios/phone/pages.mjs) exercise that behavior.

## Limits

Scripted Chrome can expose automation signals such as `navigator.webdriver`. Matching it says nothing about looking human without recordings from consenting people doing the same tasks. A phone-shaped window cannot stand in for a physical phone. One computer cannot represent all hardware.

Behind the example TLS proxy on port 443 the arena cannot see the client's JA3/JA4, HTTP/2 frames, TCP SYN or QUIC Initial. Check `entry` before comparing. The direct entry can observe QUIC Initial packets, but it does not provide full HTTP/3.

[Contributing and tests](CONTRIBUTING.md) · [Third-party notices](NOTICE.md)
