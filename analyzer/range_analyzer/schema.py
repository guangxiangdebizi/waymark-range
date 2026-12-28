"""Load and validate the three JSONL streams of the data contract.

Malformed rows are never dropped silently: every rejected row is counted by
reason and shown in the report. Broken session rows and any row that seems to
carry typed characters abort the run.
"""

from __future__ import annotations

import json
import math
from collections import Counter, defaultdict
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Iterator

from .i18n import t

ACTOR_TYPES = {"human", "agent"}
TOOLS = {"plain-chrome", "waymark", "opendive", "plain-chrome-cdp", "other"}
SOURCES = {"http", "tls", "js"}
CONTEXTS = {"main", "iframe", "worker", "serviceworker"}
EVENT_PREFIXES = ("mouse", "key", "composition", "touch", "pointer")
EVENT_TYPES = {
    "click", "dblclick", "contextmenu", "beforeinput", "input", "paste", "wheel",
    "scroll", "focus", "blur", "visibilitychange", "resize",
}
# Bookkeeping keys in actor.config that are not experimental factors.
CONFIG_META_KEYS = {"machine_id", "synthetic"}
# The contract allows key classes only. These fields would leak typed text.
FORBIDDEN_DATA_FIELDS = {"key", "code", "char", "text", "value", "keyCode", "which"}


class ContractError(ValueError):
    """The input breaks the data contract in a way that must stop the run."""


@dataclass
class Session:
    session_id: str
    run_id: str
    participant_id: str | None
    started_at: str
    consent_version: str | None
    actor_type: str
    tool: str
    tool_version: str
    config: dict[str, Any]
    device_class: str
    fingerprints: list[dict[str, Any]] = field(default_factory=list)
    events: list[dict[str, Any]] = field(default_factory=list)
    lang: str | None = None
    consent_lang: str | None = None
    lang_changed: bool = False

    @property
    def is_agent(self) -> bool:
        return self.actor_type == "agent"

    @property
    def factors(self) -> dict[str, Any]:
        """Everything the experimenter controls for an agent session."""
        factors = {"tool": self.tool, "tool_version": self.tool_version}
        factors.update({f"config.{k}": v for k, v in self.config.items()
                        if k not in CONFIG_META_KEYS})
        return factors

    @property
    def arm(self) -> str:
        if not self.is_agent:
            return "human"
        rest = {k.removeprefix("config."): v for k, v in self.factors.items()
                if k.startswith("config.")}
        suffix = " " + json.dumps(rest, sort_keys=True, ensure_ascii=False) if rest else ""
        return f"{self.tool}@{self.tool_version}{suffix}"

    @property
    def is_synthetic(self) -> bool:
        return bool(self.config.get("synthetic")) or self.run_id.startswith("synthetic-")


@dataclass
class Dataset:
    sessions: list[Session]
    quality: dict[str, Any]

    @property
    def synthetic(self) -> bool:
        return any(s.is_synthetic for s in self.sessions)


def _rows(path: Path) -> Iterator[tuple[int, Any]]:
    with path.open(encoding="utf-8") as handle:
        for number, line in enumerate(handle, 1):
            if not line.strip():
                continue
            try:
                yield number, json.loads(line)
            except json.JSONDecodeError:
                yield number, None


def _number(value: Any) -> bool:
    return (isinstance(value, (int, float)) and not isinstance(value, bool)
            and math.isfinite(value))


def _config(value: Any) -> dict[str, Any]:
    """`actor.config` may be an object, a label, or absent."""
    if value is None or value == "":
        return {}
    if isinstance(value, dict):
        return value
    return {"label": value}


def _load_sessions(path: Path) -> dict[str, Session]:
    sessions: dict[str, Session] = {}
    for number, row in _rows(path):
        where = f"{path.name}:{number}"
        if not isinstance(row, dict):
            raise ContractError(t("schema.object", where=where))
        actor = row.get("actor")
        if not isinstance(actor, dict) or actor.get("type") not in ACTOR_TYPES:
            raise ContractError(t("schema.actor", where=where, choices=t("list").join(sorted(ACTOR_TYPES))))
        if actor.get("tool") not in TOOLS:
            raise ContractError(t("schema.tool", where=where, choices=t("list").join(sorted(TOOLS))))
        for name in ("session_id", "run_id"):
            if not isinstance(row.get(name), str) or not row[name]:
                raise ContractError(t("schema.string", where=where, name=name))
        if row["session_id"] in sessions:
            raise ContractError(t("schema.duplicate", where=where, session=row["session_id"]))
        if actor["type"] == "human" and not row.get("participant_id"):
            # Without it a person could land in both train and test.
            raise ContractError(t("schema.participant", where=where))
        sessions[row["session_id"]] = Session(
            session_id=row["session_id"],
            run_id=row["run_id"],
            participant_id=str(row["participant_id"]) if row.get("participant_id") else None,
            started_at=str(row.get("started_at") or ""),
            consent_version=row.get("consent_version"),
            lang=row.get("lang"), consent_lang=row.get("consent_lang"),
            lang_changed=row.get("lang_changed") is True,
            actor_type=actor["type"],
            tool=actor["tool"],
            tool_version=str(actor.get("tool_version") or "unknown"),
            config=_config(actor.get("config")),
            device_class=str(row.get("device_class") or "unknown"),
        )
    if not sessions:
        raise ContractError(t("schema.empty", file=path.name))
    return sessions


def _fingerprint_problem(row: Any) -> str | None:
    if not isinstance(row, dict):
        return "not_json_object"
    if row.get("source") not in SOURCES:
        return "bad_source"
    if not isinstance(row.get("name"), str) or not row["name"]:
        return "bad_name"
    # HTTP and TLS rows are seen by the server, so they may omit the context.
    if row.get("context", "main") not in CONTEXTS | {None}:
        return "bad_context"
    return None


def _event_problem(row: Any) -> str | None:
    if not isinstance(row, dict):
        return "not_json_object"
    kind = row.get("type")
    if not isinstance(kind, str) or not (
            kind in EVENT_TYPES or kind.startswith(EVENT_PREFIXES)):
        return "bad_type"
    if not _number(row.get("t_ms")):
        return "bad_t_ms"
    if not _number(row.get("seq")):
        return "bad_seq"
    if row.get("data") is not None and not isinstance(row["data"], dict):
        return "bad_data"
    return None


def order_events(rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Order one session's events and drop retransmitted duplicates.

    The contract does not say whether `seq` restarts per page. If it is unique
    within the session it is the order; otherwise the server's arrival order of
    pages is kept and `seq` only orders events inside one contiguous page visit.
    """
    seen: set[tuple] = set()
    unique = []
    for row in rows:
        key = (row.get("page"), row["seq"], row["t_ms"], row["type"])
        if key not in seen:
            seen.add(key)
            unique.append(row)
    if len({row["seq"] for row in unique}) == len(unique):
        return sorted(unique, key=lambda r: r["seq"])
    visits: list[list[dict[str, Any]]] = []
    for row in unique:
        if not visits or visits[-1][-1].get("page") != row.get("page"):
            visits.append([])
        visits[-1].append(row)
    ordered = []
    for visit in visits:
        restarts = len({r["seq"] for r in visit}) != len(visit)
        ordered.extend(visit if restarts else sorted(visit, key=lambda r: r["seq"]))
    return ordered


def load_dataset(sessions_path: str | Path, fingerprints_path: str | Path,
                 events_path: str | Path) -> Dataset:
    sessions = _load_sessions(Path(sessions_path))
    rejected: dict[str, Counter] = defaultdict(Counter)

    for number, row in _rows(Path(fingerprints_path)):
        problem = _fingerprint_problem(row)
        if problem is None and row.get("session_id") not in sessions:
            problem = "unknown_session"
        if problem:
            rejected["fingerprints"][problem] += 1
            continue
        sessions[row["session_id"]].fingerprints.append(row)

    raw_events: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for number, row in _rows(Path(events_path)):
        problem = _event_problem(row)
        if problem is None:
            leaked = FORBIDDEN_DATA_FIELDS & set(row.get("data") or {})
            if leaked:
                # Do not echo the value: it may be something a person typed.
                raise ContractError(t("schema.forbidden", file=Path(events_path).name, line=number,
                                      fields=t("list").join(sorted(leaked))))
            if row.get("session_id") not in sessions:
                problem = "unknown_session"
        if problem:
            rejected["events"][problem] += 1
            continue
        raw_events[row["session_id"]].append(row)

    duplicates = 0
    for sid, rows in raw_events.items():
        ordered = order_events(rows)
        duplicates += len(rows) - len(ordered)
        sessions[sid].events = ordered

    items = list(sessions.values())
    quality = {
        "sessions": len(items),
        "rejected_rows": {k: dict(v) for k, v in rejected.items()},
        "duplicate_events_dropped": duplicates,
        "sessions_without_events": sum(not s.events for s in items),
        "sessions_without_fingerprints": sum(not s.fingerprints for s in items),
    }
    languages = sorted({lang for s in items for lang in (s.lang, s.consent_lang) if lang in ("en", "zh")})
    if languages:
        quality["visit_languages"] = languages
        if any(s.lang_changed for s in items):
            quality["visit_lang_changed"] = True
    return Dataset(items, quality)
