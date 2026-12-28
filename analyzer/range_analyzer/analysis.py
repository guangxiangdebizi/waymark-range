"""Run the full analysis and return one JSON-serialisable result."""

from __future__ import annotations

import json
import re
from collections import Counter, defaultdict
from dataclasses import dataclass
from typing import Any

import numpy as np
from joblib import Parallel, delayed
from threadpoolctl import threadpool_limits

from . import behavior, fingerprint, importance, metrics, rules
from .detectors import (DETECTORS, MAIN_DETECTOR, evaluate, leave_one_out, out_of_fold,
                        score_outside)
from .i18n import t
from .schema import Dataset, Session
from .signals import SignalMap, SignalView
from .splits import assign_groups, group_counts, require_splittable

# Below this many independent groups per class the report refuses to conclude.
MIN_GROUPS = 20
SENSITIVE_NAME = re.compile(r"cookie|authori[sz]ation|token|session|\bip\b|address|geo", re.I)


@dataclass
class Settings:
    n_splits: int = 5
    seeds: tuple[int, ...] = (0, 1, 2)
    fprs: tuple[float, ...] = (0.01, 0.05)
    n_boot: int = 500
    group_mode: str = "strict"
    n_jobs: int = -1


def feature_table(dataset: Dataset, signal_map: SignalMap, refs: dict | None = None):
    rows = []
    for session in dataset.sessions:
        row = fingerprint.extract(session, signal_map, refs)
        row.update(behavior.extract(session))
        rows.append(row)
    names = list(rows[0])
    X = np.array([[np.nan if row[n] is None else float(row[n]) for n in names]
                  for row in rows], dtype=float)
    return names, X, rows


def raw_value_differences(sessions: list[Session], groups: np.ndarray,
                          limit: int = 25) -> list[dict]:
    """Raw fingerprint values that are common in one class and rare in the other.

    A lead list for engineers, never a detector input. A value seen on a single
    machine describes that machine, hence the minimum of three groups.
    """
    seen: dict[tuple, dict[str, set]] = defaultdict(lambda: {"human": set(), "agent": set()})
    observed: dict[tuple, dict[str, set]] = defaultdict(lambda: {"human": set(), "agent": set()})
    for session, group in zip(sessions, groups):
        for row in session.fingerprints:
            if SENSITIVE_NAME.search(row["name"]):
                continue
            key = (row["source"], row["name"], row.get("context") or "main")
            observed[key][session.actor_type].add(group)
            seen[(*key, fingerprint.canonical(row.get("value")))][session.actor_type].add(group)
    result = []
    for (source, name, context, value), members in seen.items():
        total = observed[(source, name, context)]
        if len(total["human"]) < 3 or len(total["agent"]) < 3:
            continue
        human = len(members["human"]) / len(total["human"])
        agent = len(members["agent"]) / len(total["agent"])
        if abs(agent - human) >= 0.3:
            result.append({"source": source, "name": name, "context": context,
                           "value": value[:80], "human_share": human, "agent_share": agent,
                           "human_groups": len(total["human"]),
                           "agent_groups": len(total["agent"])})
    result.sort(key=lambda r: -abs(r["agent_share"] - r["human_share"]))
    return result[:limit]


def confound_probe(sessions: list[Session], y, groups, settings: Settings) -> dict:
    """Can the label be guessed from how the experiment was run?

    Uses only device class, tasks, consent version and hour of day. A high AUC
    means the arms were not balanced, so any detector result is in doubt.
    """
    columns: dict[str, np.ndarray] = {}
    for i, session in enumerate(sessions):
        labels = {f"device={session.device_class}", f"consent={session.consent_version}"}
        labels |= {f"task={e.get('task_id')}" for e in session.events}
        hour = re.search(r"T(\d\d):", session.started_at)
        if hour:
            labels.add(f"daypart={int(hour.group(1)) // 6}")
        for label in labels:
            columns.setdefault(label, np.zeros(len(sessions)))[i] = 1
    varying = {k: v for k, v in sorted(columns.items()) if 0 < v.sum() < len(v)}
    if not varying:
        return {"auc": 0.5, "columns": []}
    X = np.column_stack(list(varying.values()))
    score = out_of_fold(X, y, groups, "logistic", settings.n_splits, settings.seeds[0])
    keep = np.isfinite(score)
    ranked = sorted(varying, key=lambda k: -abs(varying[k][y == 1].mean()
                                                - varying[k][y == 0].mean()))
    return {"auc": metrics.auc(y[keep], score[keep]), "columns": ranked[:5]}


def shuffled_label_control(X, y, groups, settings: Settings, runs: int = 5) -> dict | None:
    """Same pipeline with labels permuted between groups. Should sit near 0.5."""
    unique = sorted(set(groups))
    label = {g: int(round(y[groups == g].mean())) for g in unique}
    aucs = []
    for seed in range(runs):
        rng = np.random.default_rng(1000 + seed)
        mixed = dict(zip(unique, rng.permutation([label[g] for g in unique])))
        fake = np.array([mixed[g] for g in groups])
        if min(group_counts(fake, groups)[c] for c in ("human", "agent")) < settings.n_splits:
            continue
        score = out_of_fold(X, fake, groups, MAIN_DETECTOR, settings.n_splits, seed)
        keep = np.isfinite(score)
        aucs.append(metrics.auc(fake[keep], score[keep]))
    if not aucs:
        return None
    return {"mean_auc": float(np.mean(aucs)), "min": min(aucs), "max": max(aucs),
            "runs": len(aucs)}


def single_factor_contrasts(sessions: list[Session], names, X, groups, score,
                            n_boot: int) -> list[dict]:
    """Compare pairs of agent arms that differ in exactly one factor."""
    arms: dict[str, list[int]] = defaultdict(list)
    for i, session in enumerate(sessions):
        if session.is_agent:
            arms[session.arm].append(i)
    result = []
    ordered = sorted(arms)
    for a_index, a in enumerate(ordered):
        for b in ordered[a_index + 1:]:
            left, right = (sessions[arms[k][0]].factors for k in (a, b))
            changed = [k for k in sorted(set(left) | set(right))
                       if fingerprint.canonical(left.get(k)) != fingerprint.canonical(right.get(k))]
            if len(changed) != 1:
                continue
            ia, ib = np.array(arms[a]), np.array(arms[b])
            index = np.concatenate([ia, ib])
            side = np.concatenate([np.zeros(len(ia), int), np.ones(len(ib), int)])
            local_score, local_groups = score[index], groups[index]

            def shift(rows):
                s, v = side[rows], local_score[rows]
                return float(np.nanmedian(v[s == 1]) - np.nanmedian(v[s == 0]))

            tests = [(n, metrics.group_level_p(X[ia, j], groups[ia], X[ib, j], groups[ib]),
                      X[ia, j], X[ib, j]) for j, n in enumerate(names)]
            q_values = metrics.benjamini_hochberg([t[1] for t in tests])
            moved = sorted(((q, n, float(np.nanmedian(va)), float(np.nanmedian(vb)))
                            for (n, p, va, vb), q in zip(tests, q_values)
                            if q is not None and q < 0.05))
            result.append({
                "factor": changed[0], "a": a, "b": b,
                "value_a": left.get(changed[0]), "value_b": right.get(changed[0]),
                "groups_a": len(set(groups[ia])), "groups_b": len(set(groups[ib])),
                "score_shift": shift(np.arange(len(index))),
                "score_shift_ci": metrics.bootstrap(side, local_groups, shift, n_boot),
                "changed_features": [
                    {"feature": n, "q": q, "median_a": ma, "median_b": mb}
                    for q, n, ma, mb in moved[:5]],
            })
    return result


def crossover(extra: list[Session], X_extra, groups_extra, X, y, groups, column_sets,
              learned, settings: Settings) -> list[dict]:
    """People driving a tool other than plain Chrome.

    They separate the two causes of a detection. If a person in Waymark looks
    unusual on fingerprints but not on behaviour, the browser gives it away, not
    the way the agent acts. They are kept out of the human baseline.
    """
    rows = []
    tools = np.array([s.tool for s in extra])
    for tool in sorted(set(tools)):
        member = tools == tool
        entry = {"tool": tool, "sessions": int(member.sum()),
                 "groups": len(set(groups_extra[member])), "auc_vs_human": {}}
        for name, columns in column_sets.items():
            score = score_outside(X[:, columns], y, groups, X_extra[member][:, columns],
                                  groups_extra[member], MAIN_DETECTOR, settings.n_splits,
                                  settings.seeds[0])
            base = learned[name][MAIN_DETECTOR]["scores"][y == 0]
            base, score = base[np.isfinite(base)], score[np.isfinite(score)]
            label = np.r_[np.zeros(len(base), int), np.ones(len(score), int)]
            entry["auc_vs_human"][name] = metrics.auc(label, np.r_[base, score])
        rows.append(entry)
    return rows


def run(dataset: Dataset, signal_map: SignalMap, refs: dict | None = None,
        settings: Settings | None = None) -> dict[str, Any]:
    # The tables are small: many threads per tiny fit cost more than they give.
    with threadpool_limits(limits=1):
        return _run(dataset, signal_map, refs, settings or Settings())


def _run(dataset: Dataset, signal_map: SignalMap, refs: dict | None,
         settings: Settings) -> dict[str, Any]:
    # Group before separating, so a person is linked across both sets.
    everyone = dataset.sessions
    all_groups = assign_groups(everyone, settings.group_mode)
    baseline = np.array([s.is_agent or s.tool == "plain-chrome" for s in everyone])
    extra = [s for s, b in zip(everyone, baseline) if not b]
    sessions = [s for s, b in zip(everyone, baseline) if b]
    y = np.array([int(s.is_agent) for s in sessions])
    groups, groups_extra = all_groups[baseline], all_groups[~baseline]
    require_splittable(sessions, y, groups, settings.n_splits)
    names, X_all, rows_all = feature_table(dataset, signal_map, refs)
    X, X_extra = X_all[baseline], X_all[~baseline]
    rows = [r for r, b in zip(rows_all, baseline) if b]

    never = [n for j, n in enumerate(names) if not np.isfinite(X[:, j]).any()]
    kept = [j for j, n in enumerate(names) if n not in never]
    names, X, X_extra = [names[j] for j in kept], X[:, kept], X_extra[:, kept]
    is_fp = np.array([n.startswith("fp_") for n in names])

    # Rule detector: no training, so every session can be scored directly.
    verdicts = [rules.evaluate(row) for row in rows]
    rule_score = np.array([v["score"] for v in verdicts])
    rule_flag = np.array([v["flagged"] for v in verdicts], dtype=float)
    per_rule = []
    for rule in rules.RULES:
        outcome = [rule.fires(row.get(rule.feature)) for row in rows]
        share = {}
        for label, cls in (("human", 0), ("agent", 1)):
            known = [o for o, t in zip(outcome, y) if t == cls and o is not None]
            share[label] = float(np.mean(known)) if known else None
            share[f"{label}_evaluated"] = len(known)
        per_rule.append({"rule": rule.name, "text": rule.text, "weight": rule.weight,
                         "false_positives": rule.false_positives, **share})
    views = [SignalView(s.fingerprints, signal_map) for s in sessions]
    declared = np.array([fingerprint.declared_agent(v) for v in views], dtype=float)

    column_sets = {k: v for k, v in (
        ("fingerprint", is_fp), ("behavior", ~is_fp),
        ("combined", np.ones(len(names), bool))) if v.any()}
    jobs = [(s, d) for s in column_sets for d in DETECTORS]
    # Seeds are fixed inside each job, so the order of completion is irrelevant.
    done = Parallel(n_jobs=settings.n_jobs)(delayed(evaluate)(
        X[:, column_sets[s]], y, groups, d, settings.n_splits, list(settings.seeds),
        settings.fprs, settings.n_boot, deploy=s == "combined") for s, d in jobs)
    learned: dict[str, dict[str, dict]] = {s: {} for s in column_sets}
    for (set_name, detector), value in zip(jobs, done):
        learned[set_name][detector] = value

    main = learned["combined"][MAIN_DETECTOR]
    score = main["scores"]
    lenient = main["tpr_at_fpr"][str(max(settings.fprs))]
    tools = np.array([s.tool if s.is_agent else "human" for s in sessions])
    arm_names = np.array([s.arm for s in sessions])
    arms = []
    for arm in sorted(set(arm_names[y == 1])):
        index = np.flatnonzero((y == 0) | (arm_names == arm))
        index = index[np.isfinite(score[index])]
        mask = arm_names == arm
        flagged = lenient.get("flagged")
        arms.append({
            "arm": arm, "sessions": int(mask.sum()), "groups": len(set(groups[mask])),
            "auc": metrics.auc(y[index], score[index]),
            "auc_ci": metrics.bootstrap(
                y[index], groups[index],
                lambda i, k=index: metrics.auc(y[k][i], score[k][i]), settings.n_boot),
            "auc_by_detector": {
                **{d: metrics.auc(y[index], v["scores"][index])
                   for d, v in learned["combined"].items()},
                "rules": metrics.auc(y[index], rule_score[index])},
            "deployed_tpr": (float(np.nanmean(flagged[mask]))
                             if flagged is not None and np.isfinite(flagged[mask]).any() else None),
            "rule_flag_share": float(rule_flag[mask].mean()),
            "declared_share": float(declared[mask].mean()),
        })

    device = []
    for cls in sorted({s.device_class for s in sessions}):
        index = np.array([i for i, s in enumerate(sessions)
                          if s.device_class == cls and np.isfinite(score[i])])
        if len(index):
            device.append({"device_class": cls, "human": int((y[index] == 0).sum()),
                           "agent": int((y[index] == 1).sum()),
                           "auc": metrics.auc(y[index], score[index])})

    counts = group_counts(y, groups)
    blockers = []
    if dataset.synthetic:
        blockers.append(t("block.synthetic"))
    if min(counts["human"], counts["agent"]) < MIN_GROUPS:
        blockers.append(t("block.groups", human=counts['human'], agent=counts['agent'], minimum=MIN_GROUPS))
    confound = confound_probe(sessions, y, groups, settings)
    if confound["auc"] is not None and confound["auc"] >= 0.65:
        blockers.append(t("block.metadata", auc=confound['auc']))
    control = shuffled_label_control(X, y, groups, settings)

    result = {
        "conclusive": not blockers, "blockers": blockers, "synthetic": dataset.synthetic,
        "settings": {"n_splits": settings.n_splits, "seeds": list(settings.seeds),
                     "fprs": list(settings.fprs), "n_boot": settings.n_boot,
                     "group_mode": settings.group_mode},
        "data": {**dataset.quality, "human_sessions": int((y == 0).sum()),
                 "agent_sessions": int((y == 1).sum()), "groups": counts,
                 "arms": dict(Counter(arm_names[y == 1])),
                 "features_never_observed": never},
        "rules": {
            "auc": metrics.auc(y, rule_score),
            "auc_ci": metrics.bootstrap(
                y, groups, lambda i: metrics.auc(y[i], rule_score[i]), settings.n_boot),
            "human_flag_share": float(rule_flag[y == 0].mean()),
            "agent_flag_share": float(rule_flag[y == 1].mean()),
            "median_rules_evaluated": float(np.median([v["evaluated"] for v in verdicts])),
            "total_rules": len(rules.RULES), "per_rule": per_rule,
        },
        "learned": learned, "arms": arms, "device_classes": device,
        "unseen_tool": leave_one_out(X, y, groups, tools,
                                     settings.n_splits, settings.seeds[0]),
        "unseen_arm": leave_one_out(X, y, groups, arm_names,
                                    settings.n_splits, settings.seeds[0]),
        "univariate": importance.univariate(X, y, groups, names, settings.n_boot),
        "permutation": importance.permutation(X, y, groups, names, settings.n_splits,
                                              list(settings.seeds)),
        "families": importance.family_ablation(X, y, groups, names, settings.n_splits,
                                               settings.seeds[0]),
        "raw_value_differences": raw_value_differences(sessions, groups),
        "contrasts": single_factor_contrasts(sessions, names, X, groups, score,
                                             settings.n_boot),
        "crossover": crossover(extra, X_extra, groups_extra, X, y, groups, column_sets,
                               learned, settings) if extra else [],
        "controls": {"confound": confound, "shuffled_labels": control},
        "sessions": [
            {"session_id": s.session_id, "group": str(g), "arm": s.arm,
             "main_score": None if not np.isfinite(v) else float(v),
             "rule_score": r["score"], "rules_fired": r["fired"]}
            for s, g, v, r in zip(sessions, groups, score, verdicts)],
    }
    return jsonable(result)


def jsonable(value: Any) -> Any:
    """Drop per-session arrays and turn NaN into null."""
    if isinstance(value, dict):
        return {str(k): jsonable(v) for k, v in value.items()
                if not isinstance(v, np.ndarray)}
    if isinstance(value, (list, tuple)):
        return [jsonable(v) for v in value]
    if isinstance(value, (np.integer,)):
        return int(value)
    if isinstance(value, (float, np.floating)):
        return float(value) if np.isfinite(value) else None
    if isinstance(value, (np.bool_,)):
        return bool(value)
    return value


def dumps(result: dict) -> str:
    if "visit_languages" in result.get("data", {}):
        # Visit languages annotate Markdown only. Keep the on-disk JSON schema unchanged.
        data = {k: v for k, v in result["data"].items() if k not in ("visit_languages", "visit_lang_changed")}
        result = {**result, "data": data}
    return json.dumps(result, ensure_ascii=False, indent=2, allow_nan=False)
