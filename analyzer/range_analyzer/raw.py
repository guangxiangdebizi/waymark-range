"""Reads the raw record of arena 0.4: events in columns, the surface in parts, the requests.

The forms are described in arena/CONTRACT.md. Columns are written by arena/public/fp/columns.js; this is the same decoding.
"""

from __future__ import annotations

import gzip
import json
from collections import defaultdict
from functools import lru_cache
from pathlib import Path
from typing import Any, Iterator

from .i18n import t

SCALES = (1, 10, 100, 1000, 10000)


def decode_columns(coded: dict[str, Any], n: int) -> dict[str, list[Any]]:
    """The columns as lists of n values. Raises ValueError when the forms do not fit together."""
    out: dict[str, list[Any]] = {}
    for name, form in coded.items():
        if name == "=":
            for value, names in form:
                for column in names.split(" "):
                    out[column] = [value] * n
            continue
        if "s" in form:
            values = [round(v + form["o"], 4) for v in out[form["s"]]]
        elif "r" in form:
            values = [v for v, times in form["r"] for _ in range(times)]
        elif "d" in form:
            scale, total, values = form.get("x", 1), 0, []
            if scale not in SCALES:
                raise ValueError(t("raw.scale", name=name, scale=scale))
            for step in form["d"]:
                total += step
                values.append(total / scale if scale > 1 else total)
        elif "v" in form:
            values = form["v"]
        else:
            raise ValueError(t("raw.form", name=name))
        if len(values) != n:
            raise ValueError(t("raw.rows", name=name, count=len(values), rows=n))
        out[name] = values
    return out


def rows(path: Path) -> Iterator[dict[str, Any]]:
    """The rows of a JSONL file; none when there is no such file (exports of 0.3 and older)."""
    if not path.exists():
        return
    with path.open(encoding="utf-8") as handle:
        for line in handle:
            if line.strip():
                yield json.loads(line)


def stream(folder: Path) -> dict[str, list[dict[str, Any]]]:
    """session_id -> tables {type, interface, on, page, page_load, task_id, n, cols: {name: [values]}}."""
    out: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for row in rows(Path(folder) / "extra" / "stream.jsonl"):
        out[row["session_id"]].append({**row, "cols": decode_columns(row["cols"], row["n"])})
    return out


class Surfaces:
    """The surface of every session. A part that many sessions share is read once."""

    def __init__(self, folder: Path):
        self.folder = Path(folder) / "extra"
        self.by_session: dict[str, list[dict[str, Any]]] = defaultdict(list)
        for row in rows(self.folder / "surface.jsonl"):
            self.by_session[row["session_id"]].append(row)

    @lru_cache(maxsize=512)  # noqa: B019 - the object lives as long as the run
    def part(self, digest: str) -> dict[str, Any]:
        with gzip.open(self.folder / "parts" / f"{digest}.gz", "rt", encoding="utf-8") as handle:
            return json.load(handle)

    def of(self, session_id: str) -> Iterator[tuple[str, str, str, dict[str, Any]]]:
        """(realm, phase, name of the part, content) of one session."""
        for row in self.by_session.get(session_id, []):
            for name, digest in row["parts"].items():
                yield row["realm"], row["phase"], name, self.part(digest)
