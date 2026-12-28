"""The record as input for training: `python -m range_analyzer learn <round folder>... --out <folder>`.

    <out>/open/     sessions.csv, static.npz + static_columns.json, pointer.npz, key.npz, touch.npz, scroll.npz
    <out>/sealed/   the same for the part that training never reads, and OPENED.jsonl: who looked at it, and when
    <out>/schema.json, groups.json

`load(out)` gives the open part and has no way to the sealed one. `open_sealed(out, milestone, why)` gives the sealed one, once
per milestone, and writes that down. Training itself is not in here.

The folder is written anew each time, from exports. After somebody has withdrawn, export again and run this again: nothing of
them is left.
"""

from __future__ import annotations

import argparse
import csv
import hashlib
import json
import re
import shutil
import sys
from collections import Counter, defaultdict
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Iterable

import numpy as np

from .raw import Surfaces, rows, stream
from .schema import ContractError

SCHEMA_VERSION = "1"
KEY_CLASSES = ["letter", "digit", "space", "backspace", "enter", "modifier", "nav", "other"]
# A sequence ends where nothing came for this long: what follows is another action.
GAP_MS = {"pointer": 1000.0, "touch": 1000.0, "scroll": 1000.0, "key": 5000.0}
FEATURES = {
    "pointer": ["x", "y", "kind", "buttons", "pressure", "width", "height", "tilt_x", "tilt_y", "merged"],
    "key": ["key_class", "down", "repeat", "ime", "hold_ms", "modifiers"],
    "touch": ["finger", "x", "y", "kind", "radius_x", "radius_y", "rotation", "force", "touches"],
    "scroll": ["kind", "delta_x", "delta_y", "delta_mode", "scroll_x", "scroll_y"],
}
KINDS = {"pointer": {"move": 0, "down": 1, "up": 2, "cancel": 3}, "touch": {"start": 0, "move": 1, "end": 2, "cancel": 3},
         "scroll": {"wheel": 0, "scroll": 1, "scrollend": 2}}
LABELS = ["session", "session_id", "group", "part", "who", "arm", "release", "engine", "computer", "participant", "tool", "device_class",
          "run", "visit", "entry", "consent", "generate_ok", "automation_traces", "tasks_ok", "started_at", "arena_version", "raw_record"]
# Different on every visit whoever comes, or a name for one visit: a model could only learn the visit from it.
ONE_VISIT = re.compile(r"^marks\.found|(^|[ .])(connection|timeOrigin|lastModified|navigationId)$|navigation\.(currentEntry|activation).*\.(id|key)$|_raw\b|\.raw\b|^ip\.|ja3\b|ja3_raw\b|^headers\.(content-length|if-none-match)")


# ---- groups and the sealed part ----
def links_of(row: dict[str, Any], by: str) -> list[str]:
    """What ties a session to others: the same person, computer or run. Sessions that share one of them stay together."""
    machine = (row["actor"].get("config") or {}).get("machine_id")
    links = [f"participant:{row['participant_id']}"]
    if by != "participant" and machine:
        links.append(f"machine:{machine}")
    if by == "strict" and not (row["actor"]["type"] == "human"):
        links.append(f"run:{row['run_id']}")
    return links


def group_sessions(sessions: list[dict[str, Any]], by: str) -> dict[str, str]:
    """session_id -> name of its group (the smallest link in it, so the name stays while the group does)."""
    parent: dict[str, str] = {}

    def find(node: str) -> str:
        parent.setdefault(node, node)
        while parent[node] != node:
            parent[node] = parent[parent[node]]
            node = parent[node]
        return node

    for row in sessions:
        first, *rest = links_of(row, by)
        for link in rest:
            a, b = find(first), find(link)
            if a != b:
                parent[max(a, b)] = min(a, b)
        find(first)
    return {row["session_id"]: find(links_of(row, by)[0]) for row in sessions}


def choose_sealed(groups: dict[str, str], members: dict[str, set[str]], before: dict[str, Any], share: float, salt: str) -> tuple[dict[str, str], list[str]]:
    """group -> "open", "sealed" or "left out". What was open once stays open and what was sealed stays sealed, by the links in
    it; a group in which both have grown together belongs to neither any more."""
    was_open, was_sealed = set(before.get("open", [])), set(before.get("sealed", []))
    out, torn = {}, []
    for name in sorted(set(groups.values())):
        links = members[name]
        if links & was_open and links & was_sealed:
            out[name] = "left out"
            torn.append(name)
        elif links & was_sealed:
            out[name] = "sealed"
        elif links & was_open:
            out[name] = "open"
        else:
            drawn = int(hashlib.sha256(f"{salt}/{name}".encode()).hexdigest()[:8], 16) / 2**32
            out[name] = "sealed" if drawn < share else "open"
    return out, torn


# ---- static values ----
# The browser had not answered when the page stopped waiting. That says how busy the computer was, not what the browser is.
LATE = ["throws", "Error", "timed out"]


def flat(value: Any) -> str:
    text = json.dumps(value, ensure_ascii=False, sort_keys=True)
    return text if len(text) <= 200 else f"sha256:{hashlib.sha256(text.encode()).hexdigest()[:16]} ({len(text)} characters)"


def leaves(path: str, value: Any) -> Iterable[tuple[str, Any]]:
    """An answer that is a table of its own: one column for each of its entries. Lists stay whole, their order is a trait."""
    if isinstance(value, dict) and value:
        for key, inner in value.items():
            yield from leaves(f"{path}{'' if key.startswith(path) else ' '}{key[len(path):] if key.startswith(path) else key}", inner)
    else:
        yield path, value


def timings(table: dict[str, Any]) -> Iterable[tuple[str, float]]:
    """The samples of arena/public/fp/timing.js, (what was timed, ms) each. Here they become three numbers per session; whoever
    wants the course of them finds every sample in the record."""
    kind, cols = table["type"].split("/")[1], table["cols"]
    if kind == "cost":  # of the measuring itself
        return
    if kind == "frame":
        order = cols["t"]
        yield from (("frame step", b - a) for a, b in zip(order, order[1:]) if b > a)
        yield from (("frame called late", c - t) for c, t in zip(cols["called"], cols["t"]))
        return
    label = cols.get("work") or [str(v) for v in cols.get("asked", [""] * table["n"])]
    for column in ("took", "step", "apart", "left", "until_it_runs", "base", "output"):
        for what, value in zip(label, cols.get(column, [])):
            if value is not None:
                yield " ".join(filter(None, [kind, what, "" if column == "took" else column])), float(value)


def static_values(fingerprints: Iterable[dict[str, Any]], surface: Iterable[tuple[str, str, str, dict[str, Any]]], tables: list[dict[str, Any]]) -> dict[str, tuple[str, Any]]:
    """name -> (family, value). A name that was read several times with different answers holds the sorted answers."""
    seen: dict[str, tuple[str, dict[str, Any]]] = {}

    def add(family: str, name: str, value: Any) -> None:
        if not ONE_VISIT.search(name.split(" | ")[0]):
            seen.setdefault(name, (family, {}))[1][flat(value)] = value

    for row in fingerprints:
        where = row.get("realm") or row.get("context")
        request = f" | {row['request']}" if row.get("request") else ""
        add(f"named/{row['category']}", f"{row['name']} | {where}{request}", row["value"])
    for realm, phase, part, content in surface:
        family = part.split("/")[0]
        if part == "drift":  # that it changes says something, the two values belong to the moment
            for path in content:
                add("surface/drift", f"drift {path} | {realm}", True)
        elif not part.endswith("/moment"):
            for path, value in content.items():
                for name, leaf in leaves(path, value):
                    add(f"surface/{family}", f"{family} {name} | {realm}{'' if phase == 'start' else ' ' + phase}", leaf)
    # Fields of events that never change in a session are traits as well, for example the size of the contact of a mouse.
    fixed: dict[str, set[str]] = defaultdict(set)
    values: dict[str, Any] = {}
    samples: dict[str, list[float]] = defaultdict(list)
    for table in tables:
        if table["type"].startswith("sample/"):
            for name, value in timings(table):
                samples[name].append(value)
            continue
        if table["type"] == "change/member":  # what was replaced after the page was opened: which function, by what, and the lie
            c, nothing = table["cols"], [None] * table["n"]
            for i in range(table["n"]):
                if not c["as_at_first"][i]:
                    says, original = c.get("says", nothing)[i], c.get("original_says", nothing)[i]
                    add("changed", f"changed {c['member'][i]} {c['part'][i]}", f"{c['was'][i]} to {c['is'][i]}" + ("" if says == original else ", another value"))
            continue
        if table["type"].startswith("change/"):
            continue
        for column, list_ in table["cols"].items():
            if column in ("#", "t", "of", "lag") or column.startswith(("target", "relatedTarget")):
                continue
            name = f"event {table['type']}.{column}"
            for v in {flat(x) for x in list_[:1]} if len(set(map(flat, list_))) == 1 else {"(varies)", "(varies more)"}:
                fixed[name].add(v)
            values[name] = list_[0]
        add("events/came", f"event {table['type']}", True)
    for name, answers in fixed.items():
        if len(answers) == 1:
            add("events/fixed", name, values[name])
    for name, list_ in samples.items():
        for part, value in (("median", np.median(list_)), ("spread", np.subtract(*np.percentile(list_, [75, 25]))), ("least", min(list_))):
            add("timing", f"timing {name} {part}", round(float(value), 4))
    return {name: (family, next(iter(answers.values())) if len(answers) == 1 else sorted(answers)) for name, (family, answers) in seen.items()}


def number(value: Any) -> float:
    if isinstance(value, bool):
        return float(value)
    return float(value) if isinstance(value, (int, float)) else float("nan")


@dataclass
class Vocabulary:
    """The columns of the static table and the answers known for each. Made from the open part alone."""
    columns: list[str]
    family: dict[str, str]
    answers: dict[str, list[str]]
    constant: dict[str, str]
    # version of the site -> what it asked for. A name that no session of a version has was not asked by it: that says something
    # about the site, not about the visitor, and must not look like something the browser lacks.
    asked: dict[str, set[str]]

    @classmethod
    def of(cls, sessions: list[dict[str, Any]]) -> "Vocabulary":
        answers: dict[str, dict[str, None]] = defaultdict(dict)
        family, count, asked, by_version = {}, Counter(), defaultdict(set), Counter()
        for s in sessions:
            by_version[site_of(s)] += 1
            for name, (kind, value) in s["static"].items():
                if value == LATE:
                    continue
                answers[name][flat(value)] = None
                family[name] = kind
                count[name] += 1
                asked[site_of(s)].add(name)
        late = Counter(n for s in sessions for n, (_k, value) in s["static"].items() if value == LATE)
        could = {n: sum(k for v, k in by_version.items() if n in asked[v]) - late[n] for n in answers}
        # The same wherever it was asked: nothing to learn from in this data, but it is said, and the sealed part is checked
        # against it.
        constant = {n: next(iter(a)) for n, a in answers.items() if len(a) == 1 and count[n] == could[n]}
        columns = sorted(n for n in answers if n not in constant)
        return cls(columns, family, {n: sorted(answers[n]) for n in columns}, constant, dict(asked))

    def table(self, sessions: list[dict[str, Any]]) -> tuple[np.ndarray, np.ndarray, list[dict[str, Any]]]:
        """codes [session, column]: place in the list of answers, -1 asked but not there, -2 an answer the open part does not
        know, -3 not asked by the site at that time, or not answered in time. numbers [session, column]: the value where it is a number, else NaN. And
        what was not known."""
        codes = np.full((len(sessions), len(self.columns)), -1, dtype=np.int32)
        numbers = np.full(codes.shape, np.nan, dtype=np.float64)
        place = {n: {a: i for i, a in enumerate(self.answers[n])} for n in self.columns}
        index, unknown = {n: i for i, n in enumerate(self.columns)}, []
        for i, s in enumerate(sessions):
            # A version of the site that the open part does not have: nothing is known about what it asked.
            asked = self.asked.get(site_of(s), set())
            codes[i, [index[n] for n in self.columns if n not in asked]] = -3
            for name, (_kind, value) in s["static"].items():
                if value == LATE:
                    if name in index:
                        codes[i, index[name]] = -3
                    continue
                text = flat(value)
                if name in index:
                    codes[i, index[name]] = place[name].get(text, -2)
                    numbers[i, index[name]] = number(value)
                if (name in index and text not in place[name]) or (name not in index and self.constant.get(name) != text):
                    unknown.append({"session": i, "column": name, "answer": text})
            for name in (self.constant.keys() & asked) - s["static"].keys():
                unknown.append({"session": i, "column": name, "answer": None})
        return codes, numbers, unknown


def site_of(s: dict[str, Any]) -> str:
    """The version of the site and what it was allowed to read; both decide what it asked."""
    return f"{s['row'].get('arena_version', '')}{' raw' if s['raw'] else ''}"


# ---- sequences ----
def _table(cols: dict[str, list[Any]], names: dict[str, str], n: int) -> np.ndarray:
    def column(source: str) -> list[float]:
        return [number(v) for v in cols[source]] if source in cols else [float("nan")] * n
    return np.array([column(source) for source in names.values()], dtype=np.float64).T.reshape(n, len(names))


def sequences(tables: list[dict[str, Any]], events: list[dict[str, Any]]) -> dict[str, list[dict[str, Any]]]:
    """kind -> [{page, page_load, task, t: [ms], x: [T, features]}], from the raw record where there is one, else from the
    named events of 0.3."""
    steps: dict[tuple[str, str], list[tuple[float, int, list[float]]]] = defaultdict(list)
    about: dict[str, tuple[str, Any]] = {}
    nan = float("nan")

    def put(kind: str, load: str, t: float, order: float, features: list[float]) -> None:
        steps[(kind, load)].append((t, order, features))

    held: dict[tuple[str, int], tuple[float, list[float]]] = {}

    def key(load: str, t: float, order: float, get: Any, down: bool) -> None:
        name = get("key_class")
        row = [float(KEY_CLASSES.index(name)) if name in KEY_CLASSES else nan, float(down), number(get("repeat")), number(get("ime")), nan, number(get("modifiers"))]
        press = (load, int(get("press_id") or 0))
        if down and not get("repeat"):
            held[press] = (t, row)
        elif not down and press in held:
            began, first = held.pop(press)
            first[4] = row[4] = t - began
        put("key", load, t, order, row)

    if tables:
        for table in tables:
            load, kind, cols, n = table["page_load"], table["type"], table["cols"], table["n"]
            about[load] = (table["page"], table["task_id"])
            times, order = cols.get("t", [nan] * n), cols.get("#") or cols.get("of") or [0] * n
            if kind in ("pointermove/coalesced", "pointerdown", "pointerup", "pointercancel"):
                what = KINDS["pointer"][{"pointermove/coalesced": "move", "pointerdown": "down", "pointerup": "up", "pointercancel": "cancel"}[kind]]
                x = _table(cols, dict(zip(FEATURES["pointer"], ["clientX", "clientY", "-", "buttons", "pressure", "width", "height", "tiltX", "tiltY", "-"])), n)
                x[:, 2] = what
                together = Counter(order)
                x[:, 9] = [together[o] for o in order]
                touch = [v == "touch" for v in cols.get("pointerType", [None] * n)]
                for i in range(n):
                    if not touch[i]:
                        put("pointer", load, times[i], order[i] + (0 if kind.endswith("coalesced") else .5), list(x[i]))
            elif kind in ("keydown", "keyup"):
                for i in range(n):
                    def get(name: str, i: int = i) -> Any:
                        if name == "modifiers":
                            return sum(bit for bit, k in ((1, "shiftKey"), (2, "ctrlKey"), (4, "altKey"), (8, "metaKey")) if cols.get(k, [False] * n)[i])
                        return cols.get(name, [None] * n)[i]
                    key(load, times[i], order[i], get, kind == "keydown")
            elif kind in ("touchstart", "touchmove", "touchend", "touchcancel"):
                for i in range(n):
                    about.setdefault(f"{load}/{order[i]}", (times[i], cols.get("touches.length", [nan] * n)[i]))
            elif kind in ("wheel", "scroll", "scrollend"):
                for i in range(n):
                    if kind == "wheel":
                        row = [0.0, *(number(cols.get(c, [None] * n)[i]) for c in ("deltaX", "deltaY", "deltaMode")), nan, nan]
                    else:
                        row = [float(KINDS["scroll"][kind]), nan, nan, nan, number(cols.get("scrollLeft", [None] * n)[i]), number(cols.get("scrollTop", [None] * n)[i])]
                    put("scroll", load, times[i], order[i], row)
        for table in tables:
            if re.fullmatch(r"touch(start|move|end|cancel)/touch", table["type"]):
                load, cols, n = table["page_load"], table["cols"], table["n"]
                x = _table(cols, dict(zip(FEATURES["touch"], ["identifier", "clientX", "clientY", "-", "radiusX", "radiusY", "rotationAngle", "force", "-"])), n)
                x[:, 3] = KINDS["touch"][table["type"][5:].split("/")[0]]
                for i, of in enumerate(cols["of"]):
                    at, touches = about.get(f"{load}/{of}", (nan, nan))
                    x[i, 8] = touches
                    put("touch", load, at, of, list(x[i]))
    else:
        for e in events:
            load, kind, d, t, order = e.get("page_load") or e["page"], e["type"], e.get("data", {}), e["t_ms"], e["seq"]
            about[load] = (e["page"], e.get("task_id"))
            if d.get("synthetic_touch"):
                continue  # what the browser sends after a tap for pages that only know a mouse
            if kind == "mousemove":
                points = d.get("points") or [[d.get("x"), d.get("y"), 0.0]]
                for px, py, before in points:
                    put("pointer", load, t + before, order, [number(px), number(py), 0.0, number(d.get("buttons")), nan, nan, nan, nan, nan, float(len(points))])
            elif kind in ("pointerdown", "pointerup") and d.get("pointerType") != "touch":
                put("pointer", load, t, order, [number(d.get("x")), number(d.get("y")), float(KINDS["pointer"][kind[7:]]), *(number(d.get(k)) for k in ("buttons", "pressure", "width", "height", "tiltX", "tiltY")), 1.0])
            elif kind in ("keydown", "keyup"):
                key(load, t, order, d.get, kind == "keydown")
            elif kind in ("touchstart", "touchmove", "touchend"):
                put("touch", load, t, order, [number(d.get("touch_id")), number(d.get("x")), number(d.get("y")), float(KINDS["touch"][kind[5:]]), *(number(d.get(k)) for k in ("radiusX", "radiusY", "rotationAngle", "pressure", "touches"))])
            elif kind == "wheel":
                put("scroll", load, t, order, [0.0, *(number(d.get(k)) for k in ("deltaX", "deltaY", "deltaMode")), nan, nan])
            elif kind == "scroll":
                put("scroll", load, t, order, [1.0, nan, nan, nan, number(d.get("scrollX")), number(d.get("scrollY"))])

    out: dict[str, list[dict[str, Any]]] = {kind: [] for kind in FEATURES}
    for (kind, load), list_ in sorted(steps.items(), key=lambda kv: kv[0]):
        list_ = sorted((s for s in list_ if s[0] == s[0]), key=lambda s: (s[0], s[1]))
        page, task = about[load]
        start = 0
        for i in range(1, len(list_) + 1):
            if i == len(list_) or list_[i][0] - list_[i - 1][0] > GAP_MS[kind]:
                part = list_[start:i]
                start = i
                if len(part) > 1:
                    out[kind].append({"page": page, "page_load": load, "task": task, "t": np.array([s[0] for s in part]), "x": np.array([s[2] for s in part], dtype=np.float32)})
    for list_ in out.values():
        list_.sort(key=lambda q: q["t"][0])
    return out


# ---- writing ----
def engine_of(values: dict[str, tuple[str, Any]]) -> str:
    """The browser's own word for what it is, with its full version."""
    hints = values.get("navigator.userAgentData.highEntropy | page", ("", None))[1]
    names = (hints or {}).get("fullVersionList") if isinstance(hints, dict) else None
    real = [n for n in names or [] if not re.search(r"not.?a.?brand", re.sub(r"[^a-z]+", " ", n.lower()))]
    if real:
        return max(real, key=lambda n: (n.split(" ")[0] != "Chromium", n))
    agent = values.get("navigator.userAgent | page", ("", ""))[1]
    found = re.search(r"(Firefox|Version|Chrome)/[\d.]+", str(agent))
    return found.group(0) if found else "unknown"


def read_round(folder: Path) -> list[dict[str, Any]]:
    """One entry per session: its row, static values and sequences."""
    folder = Path(folder)
    if not (folder / "sessions.jsonl").exists():
        raise ContractError(f"{folder}: no sessions.jsonl; is this an export?")
    prints, events, tasks = defaultdict(list), defaultdict(list), defaultdict(list)
    for name, into in (("fingerprints.jsonl", prints), ("events.jsonl", events), (Path("extra") / "tasks.jsonl", tasks)):
        for row in rows(folder / name):
            into[row["session_id"]].append(row)
    tables, surfaces, out = stream(folder), Surfaces(folder), []
    for row in rows(folder / "sessions.jsonl"):
        i = row["session_id"]
        mine = tables.get(i, [])
        out.append({"row": row, "visit": next((p["value"].get("visit") for p in prints[i] if p["name"] == "marks.found"), None), "static": static_values(prints[i], surfaces.of(i), mine), "sequences": sequences(mine, events[i]), "raw": bool(mine), "tasks_ok": bool(tasks[i]) and all(t["ok"] for t in tasks[i])})
    return out


def label_row(index: int, s: dict[str, Any], group: str, part: str) -> dict[str, Any]:
    row, actor = s["row"], s["row"]["actor"]
    config = actor.get("config") or {}
    human = actor["type"] == "human"
    return {"session": index, "session_id": row["session_id"], "group": group, "part": part, "who": "person" if human else "agent", "arm": config.get("arm") or ("person" if human else actor["tool"]),
            "release": actor.get("tool_version", ""), "engine": engine_of(s["static"]), "computer": config.get("machine_id", ""), "participant": row["participant_id"], "tool": actor["tool"], "device_class": row["device_class"],
            "run": row["run_id"], "visit": s.get("visit") or "", "entry": row.get("entry", ""), "consent": row.get("consent_version", ""),
            # A person's rhythm may only teach a model to move like a person when that person has ticked the second box.
            "generate_ok": int(bool(row.get("consent_generate")) if human else True), "automation_traces": " ".join(row.get("automation_traces", [])), "tasks_ok": int(s["tasks_ok"]), "started_at": row["started_at"], "arena_version": row.get("arena_version", ""), "raw_record": int(s["raw"])}


def write_part(folder: Path, sessions: list[dict[str, Any]], labels: list[dict[str, Any]], vocabulary: Vocabulary) -> dict[str, Any]:
    folder.mkdir(parents=True, exist_ok=True)
    with (folder / "sessions.csv").open("w", encoding="utf-8", newline="") as handle:
        writer = csv.DictWriter(handle, LABELS)
        writer.writeheader()
        writer.writerows(labels)
    codes, numbers, unknown = vocabulary.table(sessions)
    np.savez_compressed(folder / "static.npz", codes=codes, numbers=numbers)
    (folder / "static_unknown.json").write_text(json.dumps(unknown, ensure_ascii=False), encoding="utf-8")
    counts = {"sessions": len(sessions), "static_columns": len(vocabulary.columns), "answers_unknown_to_the_open_part": len(unknown)}
    for kind, names in FEATURES.items():
        own = [(i, q) for i, s in enumerate(sessions) for q in s["sequences"][kind]]
        lengths = [len(q["t"]) for _i, q in own]
        steps = [np.diff(q["t"], prepend=q["t"][0]) for _i, q in own]
        np.savez_compressed(folder / f"{kind}.npz", x=np.concatenate([q["x"] for _i, q in own]) if own else np.zeros((0, len(names)), np.float32),
                            dt=np.concatenate(steps).astype(np.float32) if own else np.zeros(0, np.float32), offsets=np.concatenate([[0], np.cumsum(lengths)]).astype(np.int64),
                            session=np.array([i for i, _q in own], dtype=np.int32), start_ms=np.array([q["t"][0] for _i, q in own], dtype=np.float64), page=np.array([q["page"] for _i, q in own], dtype=str), task=np.array([q["task"] or "" for _i, q in own], dtype=str))
        counts[kind] = {"sequences": len(own), "steps": int(sum(lengths))}
    return counts


def export(folders: list[Path], out: Path, share: float = .2, by: str = "strict", salt: str = "arena") -> dict[str, Any]:
    if not 0 <= share < 1:
        raise ContractError("--sealed must be from 0 to below 1")
    out = Path(out)
    sessions, known = [], set()
    for folder in folders:
        for s in read_round(folder):
            if s["row"]["session_id"] not in known:
                known.add(s["row"]["session_id"])
                sessions.append(s)
    if not sessions:
        raise ContractError("no sessions")
    before = json.loads((out / "groups.json").read_text(encoding="utf-8")) if (out / "groups.json").exists() else {}
    if before and before.get("by") != by:
        raise ContractError(f"{out} was split by {before.get('by')}, not by {by}; use another folder, or the sealed part gets into the open one")
    groups = group_sessions([s["row"] for s in sessions], by)
    members: dict[str, set[str]] = defaultdict(set)
    for s in sessions:
        members[groups[s["row"]["session_id"]]].update(links_of(s["row"], by))
    place, torn = choose_sealed(groups, members, before, share, salt)
    split: dict[str, list[dict[str, Any]]] = {"open": [], "sealed": [], "left out": []}
    for s in sessions:
        split[place[groups[s["row"]["session_id"]]]].append(s)
    if not split["open"]:
        raise ContractError(f"all {len(set(groups.values()))} group(s) fell into the sealed part; collect from more people and computers, or lower --sealed")
    out.mkdir(parents=True, exist_ok=True)
    opened = (out / "sealed" / "OPENED.jsonl").read_text(encoding="utf-8") if (out / "sealed" / "OPENED.jsonl").exists() else ""
    for name in ("open", "sealed"):  # written anew: whoever is no longer in the exports is no longer in here
        shutil.rmtree(out / name, ignore_errors=True)
    vocabulary, counts = Vocabulary.of(split["open"]), {}
    for name in ("open", "sealed"):
        labels = [label_row(i, s, groups[s["row"]["session_id"]], name) for i, s in enumerate(split[name])]
        counts[name] = {**write_part(out / name, split[name], labels, vocabulary), "groups": len({row["group"] for row in labels}), "arms": {arm: len({row["group"] for row in labels if row["arm"] == arm}) for arm in sorted({row["arm"] for row in labels})}}
    (out / "sealed" / "OPENED.jsonl").write_text(opened, encoding="utf-8")
    (out / "open" / "static_columns.json").write_text(json.dumps({"columns": [{"name": n, "family": vocabulary.family[n], "answers": vocabulary.answers[n]} for n in vocabulary.columns], "constant": vocabulary.constant}, ensure_ascii=False), encoding="utf-8")
    ledger = {"by": by, "salt": salt, "open": sorted(set(before.get("open", [])) | {m for g, links in members.items() if place[g] == "open" for m in links}), "sealed": sorted(set(before.get("sealed", [])) | {m for g, links in members.items() if place[g] == "sealed" for m in links})}
    (out / "groups.json").write_text(json.dumps(ledger, indent=1), encoding="utf-8")
    missing = sorted(set(counts["open"]["arms"]) - set(counts["sealed"]["arms"]))
    sites: dict[str, set[str]] = defaultdict(set)
    for s in split["open"]:
        sites[label_row(0, s, "", "")["arm"]].add(site_of(s))
    schema = {"schema_version": SCHEMA_VERSION, "made_at": datetime.now(timezone.utc).isoformat(timespec="seconds"), "from": [Path(f).name for f in folders], "split_by": by, "sealed_share": share,
              "groups_are_independent": by == "strict", "sites_by_arm": {arm: sorted(v) for arm, v in sorted(sites.items())}, "arms_missing_in_the_sealed_part": missing, "left_out_because_groups_grew_together": torn,
              "sequences": {k: {"features": FEATURES[k], "kind": KINDS.get(k), "key_class": KEY_CLASSES if k == "key" else None, "ends_after_ms_without_a_step": GAP_MS[k], "dt": "ms since the step before, 0 at the start", "missing": "NaN"} for k in FEATURES},
              "static": {"codes": "place in static_columns.json, -1 asked but not there, -2 an answer that the open part does not know, -3 not asked by the site at that time, or not answered in time", "numbers": "the value where it is a number, else NaN"}, "labels": LABELS, "counts": counts}
    (out / "schema.json").write_text(json.dumps(schema, indent=1, ensure_ascii=False), encoding="utf-8")
    return schema


# ---- reading ----
class Data:
    """One part. Sequences come padded, with their time steps and two masks."""

    def __init__(self, folder: Path, columns: dict[str, Any], schema: dict[str, Any]):
        self.folder, self.schema = folder, schema
        with (folder / "sessions.csv").open(encoding="utf-8", newline="") as handle:
            self.sessions = list(csv.DictReader(handle))
        self.columns, self.constant = columns["columns"], columns["constant"]

    def static(self) -> tuple[np.ndarray, np.ndarray]:
        with np.load(self.folder / "static.npz") as z:
            return z["codes"], z["numbers"]

    def sequences(self, kind: str, length: int | None = None, for_generating: bool = False) -> dict[str, np.ndarray]:
        """x [N, T, F] with 0 where nothing is; dt [N, T]; mask [N, T] true for a step; known [N, T, F] true for a value.
        session [N] is the row in `sessions`. Longer ones are cut into pieces of `length`. `for_generating` leaves out everybody
        who has not agreed to it."""
        with np.load(self.folder / f"{kind}.npz") as z:
            x, dt, offsets, session = z["x"], z["dt"], z["offsets"], z["session"]
        longest = int(np.diff(offsets).max()) if len(session) else 0
        length = length or longest
        pieces = [(a, min(a + length, offsets[i + 1]), session[i]) for i in range(len(session)) if not for_generating or self.sessions[session[i]]["generate_ok"] == "1" for a in range(offsets[i], offsets[i + 1], max(1, length))]
        out = {"x": np.zeros((len(pieces), length, x.shape[1]), np.float32), "dt": np.zeros((len(pieces), length), np.float32), "mask": np.zeros((len(pieces), length), bool), "known": np.zeros((len(pieces), length, x.shape[1]), bool), "session": np.array([p[2] for p in pieces], np.int32)}
        for i, (a, b, _s) in enumerate(pieces):
            out["known"][i, :b - a] = ~np.isnan(x[a:b])
            out["x"][i, :b - a] = np.nan_to_num(x[a:b])
            out["dt"][i, :b - a] = dt[a:b]
            out["mask"][i, :b - a] = True
        return out


def _read(out: Path, name: str) -> Data:
    schema = json.loads((out / "schema.json").read_text(encoding="utf-8"))
    if schema["schema_version"] != SCHEMA_VERSION:
        raise ContractError(f"{out}: schema {schema['schema_version']}, this program reads {SCHEMA_VERSION}")
    return Data(out / name, json.loads((out / "open" / "static_columns.json").read_text(encoding="utf-8")), schema)


def load(out: Path | str) -> Data:
    """What may be trained on."""
    return _read(Path(out), "open")


def open_sealed(out: Path | str, milestone: str, why: str) -> Data:
    """The sealed part, for one judgement per milestone. Every look is written down; a second one for the same milestone is refused."""
    out = Path(out)
    ledger = out / "sealed" / "OPENED.jsonl"
    looked = [json.loads(line) for line in ledger.read_text(encoding="utf-8").splitlines() if line]
    if not milestone or not why:
        raise ContractError("say for which milestone and why")
    if any(look["milestone"] == milestone for look in looked):
        raise ContractError(f"the sealed part was opened for {milestone} already ({len(looked)} looks so far); a second look would make it training data")
    with ledger.open("a", encoding="utf-8") as handle:
        handle.write(json.dumps({"at": datetime.now(timezone.utc).isoformat(timespec="seconds"), "milestone": milestone, "why": why}, ensure_ascii=False) + "\n")
    return _read(out, "sealed")


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(prog="range_analyzer learn", description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("folders", nargs="+", type=Path, help="exports of the range (out/r_...)")
    p.add_argument("--out", type=Path, required=True)
    p.add_argument("--sealed", type=float, default=.2, help="share of the groups that training never sees")
    p.add_argument("--split-by", choices=["strict", "machine", "participant"], default="strict", help="what keeps sessions together; anything but strict makes the sealed part easier than it should be")
    p.add_argument("--salt", default="arena", help="another word draws other groups; keep it once training has begun")
    args = p.parse_args(argv)
    try:
        schema = export(args.folders, args.out, args.sealed, args.split_by, args.salt)
    except (ContractError, OSError, json.JSONDecodeError, ValueError) as error:
        print(f"error: {error}", file=sys.stderr)
        return 2
    for name, c in schema["counts"].items():
        print(f"{name}: {c['sessions']} sessions in {c['groups']} groups, {c['static_columns']} static columns that differ, " + ", ".join(f"{c[k]['sequences']} {k} sequences" for k in FEATURES))
    if len({tuple(v) for v in schema["sites_by_arm"].values()}) > 1:
        print("the arms were not recorded by the same versions of the site: " + "; ".join(f"{arm}: {', '.join(v)}" for arm, v in schema["sites_by_arm"].items()) + ". Leave out the columns with -3, or a model learns the version.")
    if schema["arms_missing_in_the_sealed_part"]:
        print("the sealed part has nobody of: " + ", ".join(schema["arms_missing_in_the_sealed_part"]) + ". It cannot judge these; collect from more computers or people.")
    if schema["left_out_because_groups_grew_together"]:
        print(f"{len(schema['left_out_because_groups_grew_together'])} group(s) left out: they now join sessions of the open and of the sealed part")
    return 0
