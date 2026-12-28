"""Plain language for findings: what it is, and what to do about it.

This file only words things. What counts as a difference is decided in contrast.py, so a reading without an entry here
is still reported, with a general sentence.
"""

from __future__ import annotations

import re
from typing import NamedTuple

from .contrast import OVERALL_ORDER
from .i18n import labels, t


class Topic(NamedTuple):
    id: str
    title: str
    meaning: str
    advice: str


def _topic(key: str) -> Topic:
    prefix = f"topic.{key}."
    return Topic(key, t(prefix + "title"), t(prefix + "meaning"), t(prefix + "advice"))


# First match wins. Match the arena reading name and its path.
READINGS = [
    (re.compile(r"^(navigator\.webdriver|automation\.webdriver)"), "webdriver"),
    (re.compile(r"^automation\.inspector"), "inspector"),
    (re.compile(r"^automation\.(globals|document_marks)"), "leftovers"),
    (re.compile(r"^(lies\.(findings|own_properties|other_realm_reads|frame_window))"), "replaced"),
    (re.compile(r"^automation\.focus"), "focus"),
    (re.compile(r"^automation\.page_uncovered"), "covered"),
    (re.compile(r"^automation\.window_shape"), "window_shape"),
    (re.compile(r"^automation\."), "shell"),
    (re.compile(r"^(headers\.user-agent|navigator\.(userAgent|appVersion))$"), "ua"),
    (re.compile(r"^(headers\.sec-ch-ua|navigator\.userAgentData)"), "hints"),
    (re.compile(r"^(headers\.accept-language|navigator\.languages?|intl\.)"), "language"),
    (re.compile(r"^headers\.(sec-fetch|origin|referer|x-|purpose|sec-purpose)"), "request_origin"),
    (re.compile(r"^headers\."), "header_value"),
    (re.compile(r"^http\.version"), "http_version"),
    (re.compile(r"^http2\."), "http2"),
    (re.compile(r"^tls\."), "tls"),
    (re.compile(r"^(navigator\.platform|navigator\.oscpu|navigator\.cpuClass|platform\.)"), "os"),
    (re.compile(r"^timezone\."), "timezone"),
    (re.compile(r"^canvas\."), "canvas"),
    (re.compile(r"^audio\."), "audio"),
    (re.compile(r"^(fonts\.|layout\.emoji)"), "fonts"),
    (re.compile(r"^(webgl|webgpu)"), "gpu"),
    (re.compile(r"^(screen\.|window\.|media\.(queries|screen_agrees)|touch\.support)"), "screen"),
    (re.compile(r"^media\."), "media"),
    (re.compile(r"^permissions\."), "permissions"),
    (re.compile(r"^marks\."), "marks"),
    (re.compile(r"^storage\."), "storage"),
    (re.compile(r"^webrtc\."), "webrtc"),
    (re.compile(r"^navigator\.(hardwareConcurrency|deviceMemory)"), "hardware"),
    (re.compile(r"^(navigator\.(plugins|mimeTypes|pdfViewer))"), "plugins"),
    (re.compile(r"^navigator\."), "navigator"),
    (re.compile(r"^(js\.|css\.|layout\.|performance\.|lies\.|html\.|svg\.)"), "engine"),
    (re.compile(r"^context\.failed"), "realm_failed"),
    (re.compile(r"^tcp\."), "tcp"),
    (re.compile(r"^quic\."), "quic"),
    (re.compile(r"^page\.hidden_by_filters"), "filters"),
    (re.compile(r"^ip\."), "network"),
    (re.compile(r"^event\.types"), "event_kinds"),
    (re.compile(r"^event\."), "event_detail"),
]

BEHAVIOUR = [
    (re.compile(r"^pointer_drag"), "drag"),
    (re.compile(r"^pointer_(click|preclick)"), "click"),
    (re.compile(r"^pointer_teleport"), "teleport"),
    (re.compile(r"^pointer_"), "path"),
    (re.compile(r"^key_text_without"), "typed_without_keys"),
    (re.compile(r"^key_"), "typing"),
    (re.compile(r"^touch_"), "touch"),
    (re.compile(r"^scroll_"), "scroll"),
    (re.compile(r"^timing_"), "pace"),
    (re.compile(r"^trust_"), "untrusted"),
]

# Which topics a rule already speaks about, so that the same thing is not counted twice.
RULE_TOPICS = {
    "fp_webdriver_true": {"webdriver"}, "fp_headless_token": {"ua", "hints"},
    "fp_ua_http_js_mismatch": {"ua"}, "fp_ua_brand_version_mismatch": {"ua", "hints"}, "fp_os_mismatch": {"os", "ua", "hints"},
    "fp_ctx_user_agent_mismatch": {"ua"}, "fp_ctx_platform_mismatch": {"os"}, "fp_ctx_languages_mismatch": {"language"},
    "fp_ctx_timezone_mismatch": {"timezone"}, "fp_ctx_hardware_concurrency_mismatch": {"hardware"},
    "fp_ctx_device_memory_mismatch": {"hardware"}, "fp_ctx_webgl_renderer_mismatch": {"gpu"},
    "fp_language_mismatch": {"language"}, "fp_language_header_early": {"header_order:accept-language"},
    "fp_software_renderer": {"gpu"}, "fp_window_geometry_impossible": {"window_shape"},
    "fp_notification_permission_conflict": {"permissions", "shell"}, "fp_touch_support_conflict": {"screen"},
    "fp_automation_globals": {"leftovers"}, "fp_devtools_side_effect": {"inspector"}, "fp_replaced_natives": {"replaced"},
    "fp_tls_engine_mismatch": {"tls"}, "trust_untrusted_share": {"untrusted"},
    "pointer_teleport_click_share": {"teleport"}, "pointer_click_hold_ms_median": {"click"}, "pointer_dt_cv": {"path"},
    "pointer_straightness_median": {"path"}, "key_dwell_ms_median": {"typing"}, "key_interval_ms_median": {"typing"},
    "key_interval_cv": {"typing"}, "key_text_without_key_share": {"typed_without_keys"}, "scroll_uncaused_share": {"scroll"},
}
# A rule in plain words. Without an entry the rule's own text is used.
RULE_PLAIN = {
    "fp_automation_globals", "fp_software_renderer", "fp_webdriver_true", "fp_devtools_side_effect",
    "fp_os_mismatch", "fp_headless_token", "fp_language_header_early", "fp_replaced_natives",
}
_SECONDS = re.compile(r"_ms(_|$)")


def place(context: str, where: str) -> str:
    """Where a reading was taken, in words."""
    base = labels("place").get(context, context)
    if not where:
        return base
    realms = labels("realm")
    if where in realms:
        return t("realm_label", base=base, realm=realms[where]) if realms[where] else base
    method, _, kind = where.partition(" ")
    words = labels("request").get(kind)
    text = t("request.known", words=words) if words else t("request.other", where=where)
    if method == "POST":
        text = t("request.post")
    return text if context == "main" else t("request.context", base=base, text=text)


def topic_of(name: str, path: str = "", kind: str = "value", subject: str = "") -> Topic:
    full = f"{name}.{path}" if path else name
    if name == "headers.order" and not path:
        if subject == OVERALL_ORDER:
            return Topic("header_order:overall", t("header.overall"), t("header.meaning"), t("header.advice"))
        header = subject.split("#")[0]
        if header.startswith(":"):  # a pseudo header: the HTTP/2 code of the client writes it, not the page
            return _topic("http2")
        if kind == "order":
            return Topic(f"header_order:{header.lower()}", t("header.order", header=header),
                         t("header.meaning"),
                         t("header.advice"))
        if kind == "member":
            return Topic(f"header_set:{header.lower()}", t("header.set", header=header), t("header.set_meaning"),
                         t("header.set_advice"))
    if name == "event.types" and kind == "member":
        label = labels("event").get(subject, subject)
        event = _topic("event_kinds")
        return Topic(f"event_kinds:{subject}", t("event.title", label=label), event.meaning, event.advice)
    for pattern, key in READINGS:
        if pattern.search(full):
            topic = _topic(key)
            if topic.id == "header_value":
                return Topic(f"header_value:{name}", t("header.value", header=name.removeprefix('headers.')), topic.meaning, topic.advice)
            return topic
    return Topic(f"other:{name}", t("other.title", name=name), t("other.meaning"), t("native"))


def behaviour_topic(feature: str) -> Topic:
    for pattern, key in BEHAVIOUR:
        if pattern.search(feature):
            return _topic(key)
    return Topic(f"other:{feature}", t("behavior.title", feature=feature), t("behavior.meaning"), t("behavior.advice"))


def rule_topic(rule_name: str, text: str) -> Topic:
    if rule_name in RULE_PLAIN:
        return _topic(rule_name)._replace(id="rule")
    if rule_name.startswith("fp_ctx_"):
        return Topic("rule", text, t("context.meaning"), t("context.advice"))
    if not rule_name.startswith("fp_"):
        event = behaviour_topic(rule_name)
        return Topic("rule", text, event.meaning, event.advice)
    return Topic("rule", text, t("rule.meaning"), t("native"))


def amount(feature: str, value: float) -> str:
    """A number as a person would say it."""
    if _SECONDS.search(feature):
        if value >= 1000:
            return t("seconds", value=value / 1000)
        return t("millis" if value >= 10 else "millis_short", value=value)
    if feature.endswith("_share"):
        return f"{value * 100:.0f}%"
    return f"{value:.3g}"
