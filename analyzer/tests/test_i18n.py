"""Catalogue and source checks for the analyzer and its round runner."""

import json
import re
import subprocess
from collections import Counter
from pathlib import Path
from string import Formatter

import pytest

import round_sample
from range_analyzer import round as rnd
from range_analyzer.cli import main
from range_analyzer.i18n import catalogue, language, t

ROOT = Path(__file__).resolve().parents[2]
CJK = re.compile(r"[\u2e80-\u312f\u31a0-\u31ff\u3400-\u4dbf\u4e00-\u9fff"
                 r"\uac00-\ud7af\uf900-\ufaff\ufe30-\ufe4f\uff01-\uffef\U00020000-\U000323af]")


def fields(text):
    return Counter((key, spec, conversion) for _, key, spec, conversion in Formatter().parse(text)
                   if key is not None)


def test_catalogues_match():
    en, zh = catalogue("en"), catalogue("zh")
    assert en.keys() == zh.keys()
    for key, value in en.items():
        assert fields(value) == fields(zh[key]), key
        assert not CJK.search(value), key


def test_sources_use_catalogue():
    if (ROOT / ".git").exists():
        tracked = subprocess.check_output(
            ["git", "ls-files", "--cached", "--others", "--exclude-standard", "-z", "--", "analyzer", "loop.py", "tests"], cwd=ROOT)
        paths = [ROOT / name for name in tracked.decode().split("\0") if name]
    else:
        paths = [ROOT / "loop.py", *(ROOT / "analyzer").rglob("*"), *(ROOT / "tests").rglob("*")]
    for path in paths:
        if not path.is_file() or path.name.endswith(".zh-CN.md") or path == ROOT / "analyzer/range_analyzer/i18n/zh.json":
            continue
        data = path.read_bytes()
        if b"\0" not in data:
            assert not CJK.search(data.decode()), path


def test_default_and_invalid_language(monkeypatch):
    monkeypatch.delenv("RANGE_LANG", raising=False)
    assert language() == "en"
    for value in ("", "fr", "ZH"):
        monkeypatch.setenv("RANGE_LANG", value)
        with pytest.raises(SystemExit, match="RANGE_LANG.*en.*zh"):
            main(["round"])


@pytest.mark.parametrize("langs", [(), ("zh",), ("en", "zh")])
def test_visit_language_is_independent_of_report_language(tmp_path, monkeypatch, langs):
    def change(who, visit, session):
        if langs:
            session["lang"] = langs[0] if who == "chrome" else langs[-1]

    data = rnd._load(round_sample.build(tmp_path / "data", change=change))
    findings = []
    for lang in ("en", "zh"):
        monkeypatch.setenv("RANGE_LANG", lang)
        r = rnd.analyse(data)
        text = rnd.render(r)
        if langs:
            names = t("list").join(t("language." + code) for code in langs)
            assert text.splitlines()[2] == t("visits.mixed" if len(langs) > 1 else "visits.language", names=names)
        else:
            assert text.splitlines()[2] == t("round.synthetic")
        if lang == "en":
            assert not CJK.search(text + json.dumps(rnd.to_json(r), ensure_ascii=False))
        findings.append((rnd.tells(r), [(i.id, i.layer, i.reason, i.k, i.n)
                                        for a in r["arms"] for i in a["items"]]))
    assert findings[0] == findings[1]


def test_language_change_after_consent(tmp_path):
    def change(who, visit, session):
        session.update(lang="en", consent_lang="zh", lang_changed=True)

    result = rnd.analyse(rnd._load(round_sample.build(tmp_path / "data", change=change)))
    names = t("list").join([t("language.en"), t("language.zh")])
    assert rnd.render(result).splitlines()[2] == t("visits.changed", names=names)
    assert not {"visit_languages", "visit_lang_changed"} & rnd.to_json(result)["quality"].keys()


def test_order_and_polarity_do_not_use_display_text(monkeypatch):
    from itertools import permutations
    from range_analyzer.contrast import Comparison, Reading
    from range_analyzer.polarity import control_tells
    from range_analyzer.wording import topic_of

    def visit(name, value):
        reading = Reading()
        reading.add(value)
        return {("http", name, "main", ""): reading}

    orders = [list(order) for order in permutations("abc")]
    for lang in ("en", "zh"):
        monkeypatch.setenv("RANGE_LANG", lang)
        control = [visit("headers.order", order) for order in orders[1:]]
        arm = [visit("headers.order", orders[0])] * 5
        d, = Comparison(control, arm).differences
        assert topic_of(d.name, d.path, d.kind, d.subject).id == "header_order:overall"
        assert d.as_dict()["subject"] == t("contrast.overall")
        assert (d.control.raw, d.arm.raw) == ("varies", "fixed")
        name = "automation.inspector.name_getter"
        control = [visit(name, x) for x in range(10, 16)]
        arm = [visit(name, x) for x in range(1, 7)]
        d, = Comparison(control, arm).differences
        assert d.kind == "range" and d.control_value == t("contrast.range", median=12.5, low=10, high=15)
        assert control_tells(d.full_name, d.control.raw, d.arm.raw)
