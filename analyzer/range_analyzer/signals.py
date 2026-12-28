"""Map collector-specific fingerprint names to canonical signals.

The contract fixes the columns but not the vocabulary of `name`, so aliases are
data, not code: pass `--signal-map extra.json` to add the collector's own names.
"""

from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any

from .arena import ABSENT, ALIASES as ARENA_ALIASES, REPLACED, expand

DEFAULT_ALIASES: dict[str, dict[str, list[str]]] = {
    "http": {
        "user_agent": ["user-agent"],
        "ch_ua": ["sec-ch-ua"],
        "ch_platform": ["sec-ch-ua-platform"],
        "accept_language": ["accept-language"],
        "signature_agent": ["signature-agent"],
    },
    "tls": {"ja4": ["ja4"]},
    "js": {
        "user_agent": ["navigator.userAgent", "userAgent"],
        "webdriver": ["navigator.webdriver", "webdriver"],
        "platform": ["navigator.platform", "platform"],
        "language": ["navigator.language", "language"],
        "languages": ["navigator.languages", "languages"],
        "timezone": ["timezone", "Intl.timeZone",
                     "Intl.DateTimeFormat().resolvedOptions().timeZone"],
        "hardware_concurrency": ["navigator.hardwareConcurrency", "hardwareConcurrency"],
        "device_memory": ["navigator.deviceMemory", "deviceMemory"],
        "max_touch_points": ["navigator.maxTouchPoints", "maxTouchPoints"],
        "uad_platform": ["navigator.userAgentData.platform", "userAgentData.platform"],
        "webgl_vendor": ["webgl.vendor", "webgl.unmaskedVendor", "UNMASKED_VENDOR_WEBGL"],
        "webgl_renderer": ["webgl.renderer", "webgl.unmaskedRenderer",
                           "UNMASKED_RENDERER_WEBGL"],
        "notification_permission": ["Notification.permission"],
        "permissions_notifications": ["permissions.query.notifications",
                                      "permissions.notifications"],
        "outer_width": ["window.outerWidth", "outerWidth"],
        "outer_height": ["window.outerHeight", "outerHeight"],
        "inner_width": ["window.innerWidth", "innerWidth"],
        "inner_height": ["window.innerHeight", "innerHeight"],
        "automation_globals": ["automationGlobals"],
        "devtools_side_effect": ["cdp.sideEffect", "devtools.sideEffect",
                                 "cdp.runtimeEnabled"],
    },
}


def normalise(name: str) -> str:
    return re.sub(r"[^a-z0-9]", "", name.lower())


class SignalMap:
    def __init__(self, extra: dict[str, dict[str, list[str]]] | None = None):
        self._lookup: dict[tuple[str, str], str] = {}
        self.canonical: set[tuple[str, str]] = set()
        for table in (DEFAULT_ALIASES, ARENA_ALIASES, extra or {}):
            for source, signals in table.items():
                for signal, names in signals.items():
                    self.canonical.add((source, signal))
                    for name in names:
                        self._lookup[(source, normalise(name))] = signal

    @classmethod
    def from_file(cls, path: str | Path | None) -> "SignalMap":
        if path is None:
            return cls()
        return cls(json.loads(Path(path).read_text(encoding="utf-8")))

    def resolve(self, source: str, name: str) -> str | None:
        return self._lookup.get((source, normalise(name)))


class SignalView:
    """Canonical signals of one session, indexed by source and context."""

    def __init__(self, rows: list[dict[str, Any]], signal_map: SignalMap):
        self.values: dict[tuple[str, str, str], list[Any]] = {}
        rows = [part for row in rows if row.get("value") != ABSENT
                for part in (*(() if row["name"] in REPLACED else (row,)), *expand(row))]
        for row in sorted(rows, key=lambda r: r.get("t_ms") or 0):
            signal = signal_map.resolve(row["source"], row["name"])
            if signal is None:
                continue
            key = (row["source"], signal, row.get("context") or "main")
            self.values.setdefault(key, []).append(row.get("value"))

    def get(self, source: str, signal: str, context: str = "main") -> Any:
        """First observation, i.e. what the site saw on arrival."""
        found = self.values.get((source, signal, context))
        return found[0] if found else None

    def all(self, source: str, signal: str) -> list[Any]:
        """Every observation in every context."""
        return [v for (src, sig, _), seen in self.values.items()
                if src == source and sig == signal for v in seen]

    def across_contexts(self, source: str, signal: str) -> dict[str, Any]:
        return {ctx: seen[0] for (src, sig, ctx), seen in self.values.items()
                if src == source and sig == signal}
