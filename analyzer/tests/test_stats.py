import numpy as np
import pytest
from sklearn.metrics import roc_auc_score

from range_analyzer import metrics, rules
from range_analyzer.schema import ContractError
from range_analyzer.splits import assign_groups, folds, require_splittable
from helpers import make_session


def test_auc_matches_sklearn_with_ties():
    rng = np.random.default_rng(0)
    for _ in range(20):
        y, s = rng.integers(0, 2, 50), rng.integers(0, 6, 50).astype(float)
        assert metrics.auc(y, s) == pytest.approx(roc_auc_score(y, s))
    assert metrics.auc(np.zeros(4, int), np.arange(4.0)) is None


def test_tpr_at_fpr_does_not_reward_constant_scores():
    y = np.array([0] * 100 + [1] * 10)
    assert metrics.tpr_at_fpr(y, np.ones(110), 0.01) == 0
    score = np.concatenate([np.arange(100), np.full(10, 98.5)])
    assert metrics.tpr_at_fpr(y, score, 0.01) == 1
    assert metrics.tpr_at_fpr(y, score, 0.001) == 0


def test_low_fpr_needs_enough_humans():
    assert not metrics.estimable(99, 0.01) and metrics.estimable(100, 0.01)
    assert metrics.zero_events_upper(59) == pytest.approx(0.05, abs=0.001)


def test_bootstrap_resamples_groups_not_sessions():
    rng = np.random.default_rng(1)
    centre = rng.normal(size=12)
    values = np.repeat(centre, 50)
    groups = np.repeat([f"g{i}" for i in range(12)], 50)
    y = np.repeat([0, 1], 300)
    low, high = metrics.bootstrap(y, groups, lambda i: values[i][y[i] == 0].mean(), 400)
    # Treating the 300 sessions as independent would give a width of about 0.2.
    assert high - low > 0.6


def test_benjamini_hochberg_known_values():
    q = metrics.benjamini_hochberg([0.01, None, 0.04, 0.03])
    assert q == [pytest.approx(0.03), None, pytest.approx(0.04), pytest.approx(0.04)]


def test_nogueira_stability():
    same = np.tile([1, 1, 0, 0, 0, 0], (6, 1))
    assert metrics.nogueira_stability(same) == pytest.approx(1)
    rng = np.random.default_rng(0)
    noise = np.array([rng.permutation([1] * 5 + [0] * 45) for _ in range(200)])
    assert abs(metrics.nogueira_stability(noise)) < 0.05


def test_groups_join_participant_run_and_machine():
    sessions = [
        make_session(session_id="1", run_id="a", participant_id="p"),
        make_session(session_id="2", run_id="b", participant_id="p"),
        make_session(session_id="3", run_id="b"),
        make_session(session_id="4", run_id="c", config={"machine_id": "m"}),
        make_session(session_id="5", run_id="d", config={"machine_id": "m"}),
        make_session(session_id="6", run_id="e")]
    g = assign_groups(sessions)
    assert g[0] == g[1] == g[2] and g[3] == g[4] and len(set(g)) == 3
    loose = assign_groups(sessions, "participant")
    assert loose[0] == loose[1] != loose[2]


def test_folds_never_share_a_group():
    groups = np.repeat([f"g{i}" for i in range(20)], 4)
    y = np.repeat([0, 1], 40)
    seen = []
    for train, test in folds(y, groups, 5, 0):
        assert not set(groups[train]) & set(groups[test])
        seen.extend(test)
    assert sorted(seen) == list(range(80))


def test_reused_run_id_is_an_error_with_a_reason():
    sessions = [make_session(session_id=str(i), run_id="batch", participant_id=f"p{i}",
                             actor_type="human" if i < 10 else "agent") for i in range(20)]
    y = np.array([int(s.is_agent) for s in sessions])
    with pytest.raises(ContractError, match="run_id"):
        require_splittable(sessions, y, assign_groups(sessions), 5)
    require_splittable(sessions, y, assign_groups(sessions, "participant"), 5)


def test_rules_add_up_and_keep_unknown_apart():
    weak = rules.evaluate({"fp_software_renderer": 1.0})
    assert not weak["flagged"] and weak["evaluated"] == 1
    several = rules.evaluate({"fp_software_renderer": 1.0, "pointer_teleport_click_share": 1.0,
                              "scroll_uncaused_share": 1.0})
    assert several["flagged"]
    assert rules.evaluate({})["evaluated"] == 0


def test_every_rule_points_at_a_real_feature():
    from range_analyzer import behavior, fingerprint
    from range_analyzer.report import feature_text
    from range_analyzer.signals import SignalMap
    session = make_session()
    features = {**fingerprint.extract(session, SignalMap()), **behavior.extract(session)}
    assert {r.feature for r in rules.RULES} <= set(features)
    assert set(features) == set(feature_text())
