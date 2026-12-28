# Contributing to Waymark Range

[简体中文](CONTRIBUTING.zh-CN.md)

Use only systems you own and participants who agreed. Use synthetic fixtures in tests and examples. Keep invitations, profiles, addresses, recordings, exports and private reports out of issues and pull requests. Report sensitive problems privately to the maintainers.

## Run the checks

From the repository root, use the [local prerequisites](README.md#start-on-one-computer). The unit tests work without a running site.

```bash
python3.11 -m venv ../.range-venv
. ../.range-venv/bin/activate
python -m pip install -r analyzer/requirements.txt
(cd arena && npm ci && npm test)
python -m unittest discover -s tests
(cd analyzer && python -m pytest -q tests)
(cd work && npm test)
```

This tests the English edition. Set `RANGE_LANG=zh` and run the tests again for the Chinese one.

For browser tests, set `ARENA_CHROME` to the absolute path of Chrome. The arena runs one file at a time. The optional keyboard test also needs `ARENA_WAYMARK` set to a [Waymark Browser](https://github.com/guangxiangdebizi/waymark-browser) source checkout.

```bash
export ARENA_CHROME="$(command -v google-chrome)"
(cd arena && npm run test:e2e)
node work/run.mjs --arms playwright --only metadata/feed-pages --out out/work-check
```

Use a fresh work output directory on each run so completed cases run again.

## Propose a change

- For a signal, explain what a page can read, what might cause a false alarm and what the collector leaves out. Review consent, removal and the [export contract](arena/CONTRACT.md). Update `arena/catalog/catalog.mjs` and the texts of both languages, run `(cd arena && npm run catalog)` and test the measurement and its control.
- For a [work scenario](work/README.md), define seeded records, the requested outcome and forbidden side effects. Include a test where a plausible wrong answer fails the judge.
- For a fix, give a small reproduction and a regression test. State which commands you ran. Pages and documents come in English and Chinese. Update both, and keep each page in one language. Check [third-party terms](NOTICE.md) before reusing any material.
