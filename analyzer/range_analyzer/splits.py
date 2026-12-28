"""Leak-free grouping.

Two sessions belong to the same group when they share a participant, a run or a
declared machine. Groups, never sessions, are assigned to folds.
"""

from __future__ import annotations

from collections import Counter

import numpy as np
from sklearn.model_selection import StratifiedGroupKFold

from .schema import ContractError, Session

GROUP_MODES = ("strict", "participant")


def assign_groups(sessions: list[Session], mode: str = "strict") -> np.ndarray:
    if mode not in GROUP_MODES:
        raise ValueError(f"unknown group mode {mode}")
    parent: dict[str, str] = {}

    def find(node: str) -> str:
        parent.setdefault(node, node)
        while parent[node] != node:
            parent[node] = parent[parent[node]]
            node = parent[node]
        return node

    for session in sessions:
        links = []
        if session.participant_id:
            links.append(f"participant:{session.participant_id}")
        if session.config.get("machine_id"):
            links.append(f"machine:{session.config['machine_id']}")
        if mode == "strict" or not links:
            links.append(f"run:{session.run_id}")
        for link in links:
            parent[find(f"session:{session.session_id}")] = find(link)
    return np.array([find(f"session:{s.session_id}") for s in sessions])


def group_counts(y: np.ndarray, groups: np.ndarray) -> dict[str, int]:
    return {"human": len(set(groups[y == 0])), "agent": len(set(groups[y == 1])),
            "mixed": len(set(groups[y == 0]) & set(groups[y == 1]))}


def require_splittable(sessions: list[Session], y: np.ndarray, groups: np.ndarray,
                       n_splits: int) -> None:
    counts = group_counts(y, groups)
    if min(counts["human"], counts["agent"]) >= n_splits:
        return
    size = Counter(groups).most_common(1)[0]
    raise ContractError(
        f"cannot build {n_splits} leak-free folds: {counts['human']} independent human "
        f"group(s) and {counts['agent']} independent agent group(s); the largest group "
        f"holds {size[1]} of {len(sessions)} sessions. Check whether one run_id or "
        "participant_id was reused for a whole batch. If run_id is only a batch label, "
        "use --group-mode participant.")


def folds(y: np.ndarray, groups: np.ndarray, n_splits: int, seed: int):
    splitter = StratifiedGroupKFold(n_splits=n_splits, shuffle=True, random_state=seed)
    result = []
    for train, test in splitter.split(np.zeros(len(y)), y, groups):
        overlap = set(groups[train]) & set(groups[test])
        if overlap:
            raise AssertionError(f"group leakage: {sorted(overlap)[:3]}")
        if len(set(y[train])) == 2 and len(set(y[test])) == 2:
            result.append((train, test))
    if not result:
        raise ContractError("no fold contains both humans and agents; collect more groups")
    return result
