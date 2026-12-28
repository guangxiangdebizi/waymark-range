[Chinese edition](README.zh-CN.md)

# Offline analyzer

Use Python 3.11. Work in `analyzer/` with the environment from the [local walkthrough](../README.md) activated. The [arena](../arena/README.md) exports `sessions.jsonl`, `fingerprints.jsonl`, `events.jsonl` and supplemental data in `extra/`. Reports default to English. Set `RANGE_LANG=zh` for Chinese or `RANGE_LANG=en` for English. Other values stop the command. At the repository root, `python loop.py --lang zh --run r_demo --arms arms/pair.json --report-only` selects Chinese for an existing export. On a new run, `--lang` also sets the language for the arena and visit links. The report lists recorded visit languages and warns when they differ. Older exports without a language field remain readable. Run `python -m pip install -r requirements.txt` and `python -m pytest -q tests` for setup and tests. Fixtures are synthetic.

## Compare one round

```bash
python -m range_analyzer round ../out/r_pair --control chrome
```

The command writes `leaks.md` and `leaks.json` beside the export. Use `--out` to put them elsewhere. A single `plain-chrome-cdp` arm can be inferred. Otherwise name the control. The loop uses the same comparison for the opening of its report.

Read the groups, control and sample warnings first. The comparison separates findings covered by a rule from stable differences with no rule and from unresolved observations. It distinguishes execution contexts and request types. Intended device changes, version strings and ambient conditions such as network latency can explain a difference. A missing measurement does not establish agreement. The minimum for this comparison is five visits per side. `--min-visits` can raise it. The loop has a separate 20-group check. Neither threshold supplies a human baseline.

## Evaluate a labeled study

Use an export with multiple independent groups of consenting people and agents. A single loop run shares one run ID and may form just one group. To combine batches, export from the arena without `--run` into a fresh private folder. From this directory, with the same environment as the server, a local example is

```bash
(cd ../arena && node bin/arena.mjs export --out ../out/study)
python -m range_analyzer --sessions ../out/study/sessions.jsonl \
  --fingerprints ../out/study/fingerprints.jsonl --events ../out/study/events.jsonl \
  --out ../out/analysis
```

Read `report.md` and `result.json`. The loader checks the [contract](../arena/CONTRACT.md) and stops on suspected input text. Inspect rejected rows, data coverage and blockers before reading model scores. Rule thresholds are heuristics. Raw device readings can identify a machine, so learned detectors use derived consistency and behavior features. Check false positives, held-out performance and feature stability.

- `--group-mode strict` keeps linked runs, people and computers on one side of a split. Relaxing grouping can make results optimistic. Record the split strategy with any claim.
- `--folds`, `--seeds`, `--bootstrap` and `--fpr` control evaluation. Use `--help` for the accepted values.
- `--signal-map` accepts aliases as JSON, for example `{"js":{"webdriver":["wd_flag"]}}`. `--ja4-map` supplies a JSON map from JA4 values to engines. The corresponding engine check needs a reference.

## Prepare data for training

```bash
python -m range_analyzer learn ../out/study --out ../out/learn --sealed 0.2
```

`learn` accepts several input folders. It writes a static table, time sequences, labels, groups and a held-out split. It does not train a model. Keep `--salt` and `--split-by` fixed once training begins. Inspect warnings when arena versions differ. In the static codes, −1 means absent, −2 unseen during training and −3 unmeasured. A model can learn the collector version from missing columns.

```python
from range_analyzer.learn import load
data = load("../out/learn")
codes, numbers = data.static()
pointer = data.sequences("pointer", length=256, for_generating=True)
```

For imitation work always request `for_generating=True`. It filters out people who did not grant that separate permission. Never copy participant files off the host under the site's consent terms. When someone withdraws, delete derived files and regenerate from the cleaned export. The arena cannot clean a training folder, a report or a model for you.

## Published methods

[Coverage notes](docs/04-published-methods.md) describe an optional comparison with separately supplied code. Review the [licence notice](../NOTICE.md) first. Only run code you trust and have permission to use. The following commands execute local JavaScript and Python from `FP_AGENT_DIR`. Set it to an authorized checkout. Use an empty output directory.

```bash
node ../arena/tools/published.mjs --code "$FP_AGENT_DIR" --out ../out/comparison
python -m range_analyzer published ../out/comparison/export \
  --theirs ../out/comparison/theirs.json --code "$FP_AGENT_DIR"
```

## Design notes

[Research](docs/01-research.md) reviews published signals and datasets. [Experiment design](docs/02-experiment-design.md) separates engineering fixes from proposed modeling work. [Study protocol](docs/03-study-protocol.md) covers control groups, independence and outcome measures. Proposed experiments are separate from the commands above.
