"""Movements that nobody learned: what tools do today, and two marks at either end of the scale.

`jump` is what automation does without any model. `another person` turns and stretches a recorded movement to fit the way there is
to go: as human as it gets, and still found when its shape does not fit the distance. `minimum jerk` is the textbook curve.
`external` asks a program for paths, one JSON line for a movement in, one out; `waymark.mts` does so with Waymark's own planner.
"""

from __future__ import annotations

import json
import subprocess
from pathlib import Path

import numpy as np

from movement import LENGTH, Way, course_of, place


def _curve(points: np.ndarray, t: np.ndarray) -> tuple[np.ndarray, float]:
    """Points at any times -> LENGTH of them at equal steps of time."""
    at = np.linspace(t[0], t[-1], LENGTH)
    return np.stack([np.interp(at, t, points[:, k]) for k in (0, 1)], 1), float(t[-1] - t[0])


def jump(way: Way, rng: np.random.Generator) -> tuple[np.ndarray, np.ndarray]:
    at = np.linspace(0, 1, LENGTH)[None, :, None]
    return way.start[:, None] + np.where(at < 1, 0.0, 1.0) * (way.end - way.start)[:, None], np.full(len(way), 60.0)


def straight(way: Way, rng: np.random.Generator) -> tuple[np.ndarray, np.ndarray]:
    at = np.linspace(0, 1, LENGTH)[None, :, None]
    return way.start[:, None] + at * (way.end - way.start)[:, None], 120 + 110 * np.log2(way.distance / 24 + 1)


def minimum_jerk(way: Way, rng: np.random.Generator) -> tuple[np.ndarray, np.ndarray]:
    """Flash and Hogan 1985, with a time by Fitts' law, a slight bow and a correction at the end, as in Waymark's example."""
    d, delta = way.distance, way.end - way.start
    lasts, bow = 120 + 110 * np.log2(d / 24 + 1), rng.uniform(-0.08, 0.08, len(way)) * d
    over = np.where(d > 120, rng.uniform(0.02, 0.06, len(way)), 0.0)
    fix = np.where(over > 0, rng.uniform(40, 90, len(way)), 0.0)
    at = np.linspace(0, 1, LENGTH)[None] * ((lasts + fix) / lasts)[:, None]
    t = np.clip(at, 0, 1)
    s = 10 * t**3 - 15 * t**4 + 6 * t**5
    along = s * (1 + over[:, None]) - np.where(at > 1, (at - 1) / np.maximum(at[:, -1:] - 1, 1e-9), 0) * over[:, None]
    across = np.sin(np.pi * t) * (bow / d)[:, None]
    return place(np.stack([along, across], -1), way), lasts + fix


def another_person(people):
    """`people` must be the ones who teach the generators: a detector would know its own again."""
    d = np.log(people.way.distance)
    order = np.argsort(d)

    def draw(way: Way, rng: np.random.Generator) -> tuple[np.ndarray, np.ndarray]:
        near = np.clip(np.searchsorted(d[order], np.log(way.distance)) + rng.integers(-25, 26, len(way)), 0, len(order) - 1)
        chosen = order[near]
        return place(people.course[chosen], way), people.ms[chosen]
    return draw


def external(command: list[str], cwd: Path | None = None):
    def draw(way: Way, rng: np.random.Generator) -> tuple[np.ndarray, np.ndarray]:
        lines = "".join(json.dumps({"id": i, "from": {"x": a[0], "y": a[1]}, "to": {"x": b[0], "y": b[1]}, "viewport": {"width": 1280, "height": 800}, "purpose": "click", "seed": int(s)}) + "\n"
                        for i, (a, b, s) in enumerate(zip(way.start.tolist(), way.end.tolist(), rng.integers(0, 2**31, len(way)))))
        done = subprocess.run(command, input=lines, capture_output=True, text=True, encoding="utf8", cwd=cwd, check=False)
        answers = {}
        for line in done.stdout.splitlines():
            if line.startswith("{"):
                row = json.loads(line)
                answers[row["id"]] = row["points"]
        if len(answers) != len(way):
            raise RuntimeError(f"{len(answers)} of {len(way)} paths came back. {done.stderr[-400:]}")
        xy, ms = np.empty((len(way), LENGTH, 2)), np.empty(len(way))
        for i in range(len(way)):
            points = answers[i]
            t = np.cumsum([0.0] + [max(0.0, float(p.get("dt", 0))) for p in points])
            t = np.maximum(t, np.arange(len(t)) * 1e-3)  # two points at one time: the later one counts
            xy[i], lasts = _curve(np.array([way.start[i], *[(p["x"], p["y"]) for p in points]]), t)
            ms[i] = max(lasts, 1.0)
        return xy, ms
    return draw
