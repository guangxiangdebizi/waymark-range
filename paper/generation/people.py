"""People's movements between two clicks, from public recordings and from this range.

    python people.py mousetask MouseTask_dataset.json.gz --out <folder>
    python people.py range <folder of `range_analyzer learn`> --out <folder>

Writes movements.npz (one row a movement), split.json (which person teaches what) and source.json. Persons are shared out before
anything is trained, by a hash of their id: 40% teach the generators, 40% teach and test the detectors, 20% stay sealed. No
person is on two sides. Of the public file only times and positions are read: no age, sex, handedness or answers about mood.
"""

from __future__ import annotations

import argparse
import gzip
import hashlib
import json
from collections import Counter
from pathlib import Path

import numpy as np

from movement import MAX_MS, MIN_MS, Way, course_of

SOURCES = {
    "f8650fddbbe8105179490a306ca3de9d6d7dd6cf2f61467a05719828c2e29a7f": {
        "name": "Freihaut & Goeritz, Study-Data: Longitudinal Study about the relationship between computer mouse usage and emotional states",
        "url": "https://zenodo.org/records/6559329", "licence": "CC BY 4.0", "changes": "only times and positions of the click task, cut into movements"},
}
SHARES = {"generator": 0.4, "detector": 0.4, "sealed": 0.2}
LEFT_PX = 3.0      # the pointer has set off once it is this far from the last click
NEAREST_PX = 40.0  # shorter ways are no way: the same target pressed again


def side_of(person: str, salt: str) -> str:
    drawn, upto = int(hashlib.sha256(f"{salt}/{person}".encode()).hexdigest()[:12], 16) / 16**12, 0.0
    for name, share in SHARES.items():
        upto += share
        if drawn < upto:
            return name
    return name


def cut(events: list[tuple[float, float, float, bool]], why: Counter) -> list[np.ndarray]:
    """[(t, x, y, is click)] of one visit -> movements [K, 3], each from the first event off the last target to the next click."""
    out, clicks = [], [i for i, e in enumerate(events) if e[3]]
    for a, b in zip(clicks, clicks[1:]):
        part = np.array([e[:3] for e in events[a:b + 1]], dtype=float)
        why["movements"] += 1
        if np.hypot(*(part[-1, 1:] - part[0, 1:])) < NEAREST_PX:
            why["nearer than 40 px"] += 1
            continue
        if np.any(np.diff(part[:, 0]) < 0):
            why["the clock went back"] += 1
            continue
        off = np.hypot(part[:, 1] - part[0, 1], part[:, 2] - part[0, 2]) > LEFT_PX
        first = int(np.argmax(off))
        # From the last event before it set off, with the time of one frame between them: how long the hand rested is not movement.
        body = part[first - 1:]
        body[0, 0] = max(body[0, 0], body[1, 0] - 17.0)
        lasts = body[-1, 0] - body[0, 0]
        if len(body) < 4:
            why["fewer than 4 events"] += 1
        elif not MIN_MS <= lasts <= MAX_MS:
            why["under 60 ms or over 10 s"] += 1
        else:
            body[:, 0] -= body[0, 0]
            why["used"] += 1
            out.append(body)
    return out


def mousetask(file: Path, why: Counter):
    """-> (person, visit, movement) of the public click task: seven targets a visit."""
    data = json.load(gzip.open(file, "rt", encoding="utf8"))
    for person, of in data.items():
        for visit, task in of["TaskData"].items():
            if task.get("noMouseCon"):
                why["visits without a mouse"] += 1
                continue
            rows = task["mTaskData"]
            # The file holds the events under "0", "1", "10", "11", ..., "2": the number says the order, the place does not.
            rows = [rows[k] for k in sorted(rows, key=int)] if isinstance(rows, dict) else rows
            events, target = [], 0
            for e in filter(None, rows):
                if e["e"] == "Cl" and e["cN"] > target:  # the second report of the same press is left out
                    target = e["cN"]
                    events.append((e["t"], e["x"], e["y"], True))
                elif e["e"] == "Mo":
                    events.append((e["t"], e["x"], e["y"], False))
            for body in cut(events, why):
                yield person, visit, body


def from_range(folder: Path, why: Counter):
    """The same from an export of this range that went through `python -m range_analyzer learn`. Only people who ticked the box
    for generating are read; the sealed part of that export stays closed."""
    import sys
    sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "analyzer"))
    from range_analyzer.learn import load
    data = load(folder)
    q = data.sequences("pointer", for_generating=True)
    for x, dt, mask, session in zip(q["x"], q["dt"], q["mask"], q["session"]):
        row = data.sessions[session]
        if row["who"] != "person":
            continue
        t, x = np.cumsum(dt[mask]), x[mask]
        events = [(float(a), float(b[0]), float(b[1]), b[2] == 1) for a, b in zip(t, x) if b[2] in (0, 1)]
        for body in cut(events, why):
            yield row["participant"], row["session_id"], body


def write(rows, out: Path, salt: str, about: dict, why: Counter) -> dict:
    persons, visits, courses, ms, way, events = [], [], [], [], [], []
    for person, visit, body in rows:
        course, lasts = course_of(body[:, 0], body[:, 1:])
        gaps = np.diff(body[1:-1, 0])
        persons.append(person); visits.append(visit); courses.append(course); ms.append(lasts); events.append(body)
        way.append([*body[0, 1:], *body[-1, 1:], float(np.clip(np.median(gaps), 4, 40)) if len(gaps) > 2 else 16.7])
    if not persons:
        raise SystemExit("No movement of a person in there.")
    names, sides = sorted(set(persons)), {}
    for name in names:
        sides[name] = side_of(name, salt)
    index = {name: i for i, name in enumerate(names)}
    seen = {v: i for i, v in enumerate(dict.fromkeys(visits))}
    out.mkdir(parents=True, exist_ok=True)
    lengths = np.array([len(e) for e in events])
    np.savez_compressed(out / "movements.npz", person=np.array([index[p] for p in persons]), visit=np.array([seen[v] for v in visits]),
                        course=np.stack(courses), ms=np.array(ms), way=np.array(way), side=np.array([sides[p] for p in persons]),
                        events=np.concatenate(events).astype(np.float32), lengths=lengths)
    used = Counter(sides[p] for p in persons)
    summary = {**about, "salt": salt, "people": dict(Counter(sides.values())), "movements": dict(used), "visits": len(seen), "counted": dict(why)}
    (out / "source.json").write_text(json.dumps(summary, indent=2) + "\n", encoding="utf8")
    return summary


def open_sealed(folder: Path, milestone: str | None) -> None:
    """The sealed side opens only by name of a milestone, once, and that is written down beside the data."""
    log = Path(folder) / "OPENED.jsonl"
    before = [json.loads(line)["milestone"] for line in log.read_text(encoding="utf8").splitlines()] if log.exists() else []
    if not milestone or milestone in before:
        raise PermissionError("The sealed people open once for each named milestone." if not milestone else f"Already opened for {milestone}.")
    with log.open("a", encoding="utf8") as f:
        f.write(json.dumps({"milestone": milestone}) + "\n")


class People:
    """movements.npz of one side."""

    def __init__(self, folder: Path, side: str, milestone: str | None = None):
        folder = Path(folder)
        if side == "sealed":
            open_sealed(folder, milestone)
        with np.load(folder / "movements.npz") as z:
            mine = z["side"] == side
            self.person, self.visit, self.course, self.ms = z["person"][mine], z["visit"][mine], z["course"][mine], z["ms"][mine]
            w = z["way"][mine]
            ends = np.cumsum(z["lengths"])
            rows = z["events"]
            self.events = [rows[e - n:e] for e, n, m in zip(ends, z["lengths"], mine) if m]
        self.way = Way(w[:, :2], w[:, 2:4], w[:, 4])

    def __len__(self) -> int:
        return len(self.person)

    def few(self, most: int, seed: int) -> np.ndarray:
        """Rows with at most `most` movements of a person, whole visits, in the order they were made."""
        rng, out = np.random.default_rng(seed), []
        for p in np.unique(self.person):
            mine = np.flatnonzero(self.person == p)
            visits = rng.permutation(np.unique(self.visit[mine]))
            taken: list[int] = []
            for v in visits:
                if len(taken) >= most:
                    break
                taken += mine[self.visit[mine] == v].tolist()
            out += sorted(taken[:most])
        return np.array(out)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("source", choices=["mousetask", "range"])
    parser.add_argument("path", type=Path)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--salt", default="range-generation-1", help="keep it: another one puts people on other sides")
    o = parser.parse_args()
    why: Counter = Counter()
    if o.source == "mousetask":
        digest = hashlib.sha256(o.path.read_bytes()).hexdigest()
        if digest not in SOURCES:
            raise SystemExit(f"Not the published file (sha256 {digest}).")
        rows, about = mousetask(o.path, why), {**SOURCES[digest], "sha256": digest}
    else:
        rows, about = from_range(o.path, why), {"name": "recordings of this range, people who agreed to generating"}
    print(json.dumps(write(rows, o.out, o.salt, about, why), indent=2))


if __name__ == "__main__":
    main()
