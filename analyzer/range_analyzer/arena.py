"""Names and shapes of our own collector (arena/catalog/catalog.mjs), brought to the canonical signals.

The arena stores some readings as one object (window.size, permissions.states). They are split here into the rows the
checks look for; the original rows stay, so raw-value comparisons still see everything.
"""

from __future__ import annotations

from typing import Any

# The collector's word for "this realm has no such thing": a reading that says nothing, not a value.
ABSENT = "(absent)"
# Its raw object would answer to a canonical name; only the part that expand() takes out of it counts.
REPLACED = {"automation.globals"}

ALIASES: dict[str, dict[str, list[str]]] = {
    "http": {"user_agent": ["headers.user-agent"], "ch_ua": ["headers.sec-ch-ua"],
             "ch_platform": ["headers.sec-ch-ua-platform"],
             "accept_language": ["headers.accept-language"],
             "signature_agent": ["headers.signature-agent"], "header_order": ["headers.order"]},
    "tls": {"ja4": ["tls.ja4"]},
    "js": {"timezone": ["timezone.name"], "webgl_vendor": ["webgl.unmasked_vendor"],
           "webgl_renderer": ["webgl.unmasked_renderer"],
           "notification_permission": ["permissions.notification"],
           "replaced_natives": ["lies.findings"]},
}


def _pair(value: Any, index: int) -> Any:
    return value[index] if isinstance(value, list) and len(value) == 2 else None


def expand(row: dict[str, Any]) -> list[dict[str, Any]]:
    """Extra rows with one plain value each, taken from a reading that holds several."""
    value, name = row.get("value"), row.get("name")
    if row.get("source") != "js" or not isinstance(value, dict):
        return []
    parts: dict[str, Any] = {}
    if name == "window.size":
        outer, inner = value.get("outer"), value.get("inner")
        parts = {"outerWidth": _pair(outer, 0), "outerHeight": _pair(outer, 1),
                 "innerWidth": _pair(inner, 0), "innerHeight": _pair(inner, 1)}
    elif name == "permissions.states":
        parts = {"permissions.notifications": value.get("notifications")}
    elif name == "navigator.userAgentData":
        parts = {"userAgentData.platform": value.get("platform")}
    elif name == "automation.globals":
        # An object with two empty lists is a clean page.
        parts = {"automationGlobals": [*(value.get("known") or []), *(value.get("extra") or [])]}
    elif name == "automation.inspector" and "prepare_stack_trace" in value:
        # Read once in a clean Chrome, more often when a debugger has asked for Runtime events.
        parts = {"cdp.runtimeEnabled": (value["prepare_stack_trace"] or 0) > 0}
    elif name == "webgl.offscreen":
        parts = {"UNMASKED_RENDERER_WEBGL": value.get("unmasked_renderer")}
    return [{**row, "name": k, "value": v} for k, v in parts.items() if v is not None]
