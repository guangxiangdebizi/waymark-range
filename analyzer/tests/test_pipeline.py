"""End to end on synthetic fixtures. Checks plumbing, never detection quality."""

import json

import numpy as np
import pytest

import synthetic
from range_analyzer.i18n import t
from range_analyzer import cli
from range_analyzer.analysis import Settings, feature_table, jsonable, run
from range_analyzer.report import cell, render
from range_analyzer.schema import load_dataset
from range_analyzer.signals import SignalMap

FAST = Settings(n_splits=3, seeds=(0,), n_boot=20)


@pytest.fixture(scope="module")
def paths(tmp_path_factory):
    return synthetic.build(tmp_path_factory.mktemp("data"), humans=12, per_human=2,
                           agent_runs=6)


@pytest.fixture(scope="module")
def result(paths):
    return run(load_dataset(*paths.values()), SignalMap(), settings=FAST)


def test_synthetic_data_can_never_be_conclusive(result):
    assert result["synthetic"] and not result["conclusive"]
    assert t("block.synthetic") in result["blockers"]
    assert t("study.synthetic") in render(result).split("##")[0]


def test_result_is_strict_json_and_reproducible(result, paths):
    text = json.dumps(result, allow_nan=False)
    again = run(load_dataset(*paths.values()), SignalMap(), settings=FAST)
    assert json.dumps(again, allow_nan=False) == text


def test_no_label_or_identity_reaches_the_features(paths):
    data = load_dataset(*paths.values())
    names, before, _ = feature_table(data, SignalMap())
    for i, session in enumerate(data.sessions):
        session.actor_type = "human" if session.is_agent else "agent"
        session.tool, session.tool_version, session.config = "other", "9", {"x": i}
        session.participant_id = session.run_id = session.session_id = f"changed{i}"
        session.started_at, session.consent_version = "2030-01-01T00:00:00Z", "v9"
    _, after, _ = feature_table(data, SignalMap())
    np.testing.assert_array_equal(before, after)


def test_controls_are_near_chance(result):
    assert abs(result["controls"]["shuffled_labels"]["mean_auc"] - 0.5) < 0.2


def test_single_factor_pair_is_found_and_multi_factor_is_not(result):
    pairs = {(c["factor"], c["value_a"], c["value_b"]) for c in result["contrasts"]}
    assert pairs == {("config.pointer", "curve", "direct")}


def test_low_fpr_is_refused_with_few_humans(result):
    entry = result["learned"]["combined"]["hist_gbdt"]["tpr_at_fpr"]["0.01"]
    assert entry["status"] == "not_estimable" and entry["needed"] == 100


def test_every_arm_reports_every_detector(result):
    for arm in result["arms"]:
        assert set(arm["auc_by_detector"]) == {
            "logistic", "hist_gbdt", "extra_trees", "human_only", "rules"}


def test_unbalanced_experiment_is_blocked(paths):
    data = load_dataset(*paths.values())
    for session in data.sessions:
        session.device_class = "phone" if session.is_agent else "desktop"
    result = run(data, SignalMap(), settings=FAST)
    assert t("block.metadata", auc=result["controls"]["confound"]["auc"]) in result["blockers"]


def test_people_in_waymark_stay_out_of_the_human_baseline(paths):
    data = load_dataset(*paths.values())
    moved = [s for s in data.sessions if s.session_id.endswith("-1") and not s.is_agent]
    for session in moved:
        session.tool = "waymark"
        # Same person, other browser: only the fingerprint changes.
        for row in session.fingerprints:
            if row["name"] == "navigator.webdriver":
                row["value"] = True
    result = run(data, SignalMap(), settings=FAST)
    entry, = result["crossover"]
    assert result["data"]["human_sessions"] == 12 and entry["sessions"] == 12
    assert entry["auc_vs_human"]["fingerprint"] > 0.9
    assert 0.2 < entry["auc_vs_human"]["behavior"] < 0.8
    assert t("study.crossover") in render(result)


def test_cli_writes_both_files_and_reports_bad_input(paths, tmp_path, capsys):
    args = ["--sessions", str(paths["sessions"]), "--fingerprints", str(paths["fingerprints"]),
            "--events", str(paths["events"]), "--folds", "3", "--seeds", "1",
            "--bootstrap", "20"]
    assert cli.main([*args, "--out", str(tmp_path / "out")]) == 0
    assert (tmp_path / "out" / "report.md").exists()
    json.loads((tmp_path / "out" / "result.json").read_text(encoding="utf-8"))
    args[1] = str(tmp_path / "missing.jsonl")
    assert cli.main([*args, "--out", str(tmp_path / "x")]) == 2
    assert t("error", message="").strip() in capsys.readouterr().err


def test_report_escapes_untrusted_text():
    assert cell("a|b\n<img>`x`") == "a\\|b &lt;img>'x'"


def test_jsonable_drops_nan():
    assert jsonable({"a": float("nan"), "b": np.float64(1)}) == {"a": None, "b": 1.0}
