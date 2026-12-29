# Waymark Range 0.5.0

Choose a guide for observing a browser on your own site, reading the evidence or checking a job on a fictional site.

[简体中文](README.zh-CN.md) · [Project home](../README.md) · [Waymark Browser](https://github.com/guangxiangdebizi/waymark-browser)

- [Try it on one computer](#try-it-on-one-computer)
- [Compare a browser](#compare-a-browser)
- [Read a report](#read-a-report)
- [Host for invited people](#host-for-invited-people)
- [Add a signal](#add-a-signal)
- [Add a work scenario](#add-a-work-scenario)
- [Understand the data](#understand-the-data)
- [Run a campaign across builds](../work/CAMPAIGNS.md)
- [Compare verification formats](../study/README.md)
- [Experimental design and sources](experiments.md)
- [Reproduce the paper measurements](../paper/README.md)

## Try it on one computer

Start with the [one-computer walkthrough](../README.md#start-on-one-computer). It sets up a local site, sends scripted Chrome through one slider task and checks the export. This first run needs no Waymark build. Look for `out/r_smoke/report.md`.

- **See the pages** in the [illustrated tour](tour.md). A fresh visitor needs a private invitation to reach the tasks.
- **Try a job** with the [work range](../work/README.md#run). The `metadata/feed-pages` example checks whether a driver collects each item once. It starts its own site.

## Compare a browser

Follow the [paired run](../README.md#run-a-round-against-waymark) with [pair.json](../arms/pair.json). An *arm* is one named combination of driver and settings. The two arms do the same task on the same computer. Scripted Chrome provides a control. A comparison with people needs separate, consented visits.

Use the [loop settings](../arena/README.md#loop-settings) to vary one setting, then [follow a round](architecture.md#one-round) from invitation to report. Keep the task list, entry and browser version comparable.

## Read a report

| If you have | Start here |
|---|---|
| `out/r_pair/report.md` | Check failed visits in `plays.json` and group counts in `samples.json`. Read [how findings are made](architecture.md#from-difference-to-finding). |
| An arena export | [Compare one round](../analyzer/README.md#compare-one-round) for `leaks.md` and `leaks.json`. For several independent groups, [evaluate a labeled study](../analyzer/README.md#evaluate-a-labeled-study). |
| A work result | Find the scenario, arm and seed in `results.jsonl`. Read the failed checks alongside the [work report](../work/README.md#read-the-result). |

## Host for invited people

Use the [arena operator guide](../arena/README.md#hosting) and [invitation commands](../arena/README.md#invitations-and-data). Compare [entry visibility](signals.md#entry-visibility) before choosing ports. Review the consent text and [deletion path](architecture.md#storage-and-retention). Test withdrawal on a private trial export first.

Keep participant data on the host. Send invitations privately. Use only the invented task values. A shared invitation gives each participant a personal withdrawal address to save.

## Add a signal

1. Find the existing [signals](signals.md) and [collector design and catalogue](../arena/design.md). Check [what is left out](signals.md#exclusions).
2. Describe the measurement, a control and a possible false alarm in the [signal proposal](../.github/ISSUE_TEMPLATE/new-signal.md).
3. Review consent, update the [contract](../arena/CONTRACT.md) as needed and follow the [catalogue and test instructions](../arena/README.md#tests-and-catalogue).

## Add a work scenario

Read the [site and judge contract](../work/DESIGN.md#interfaces). Pair a [seeded site](../work/sites/feed.mjs) with a [scenario and judge](../work/scenarios/metadata/feed.mjs). Give the judge a [plausible wrong answer](../work/test/judges/metadata.mjs) to reject. Use the [scenario proposal](../.github/ISSUE_TEMPLATE/new-work-scenario.md) to describe forbidden side effects. Run `node work/run.mjs --list` to see implemented jobs and drivers.

## Understand the data

[Architecture](architecture.md) maps the modules and storage. [Signals](signals.md) connects readings to source files. The [export contract](../arena/CONTRACT.md) gives the field formats. Join the files on `session_id`. In the [offline analyzer](../analyzer/README.md#prepare-data-for-training), a separate permission governs use of human input rhythms for imitation.

<details>
<summary>Research, experiments and published methods</summary>

Some of these experiments are proposals.

- [Research review](../analyzer/docs/01-research.md) covers signals and datasets.
- [Experiment design](../analyzer/docs/02-experiment-design.md) separates browser fixes and model experiments.
- [Study protocol](../analyzer/docs/03-study-protocol.md) covers controls, independent groups and metrics.
- [Coverage of published methods](../analyzer/docs/04-published-methods.md) explains the [optional comparison](../analyzer/README.md#published-methods).

</details>

<details>
<summary>Releases, contributions and terms</summary>

- [Changelog](../CHANGELOG.md) · [Contributing and checks](../CONTRIBUTING.md) · [Bug report template](../.github/ISSUE_TEMPLATE/bug.md)
- [MIT license](../LICENSE) · [Third-party notices](../NOTICE.md) · [Arena notice](../arena/NOTICE.md)

</details>

**Next** · [Take the illustrated tour →](tour.md)
