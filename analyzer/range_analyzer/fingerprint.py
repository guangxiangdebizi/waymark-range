"""Fingerprint consistency checks.

Each check has three outcomes: 1.0 (inconsistent), 0.0 (consistent) and None
(not evaluated because a signal is missing). A missing signal must never read
as a pass. Raw values (canvas hash, core count, resolution, ...) are kept out of
the learned features on purpose: with a few lab machines a model would learn
which machine it is looking at instead of what an agent looks like.
"""

from __future__ import annotations

import json
import re
from typing import Any, Callable

from .schema import Session
from .signals import SignalMap, SignalView

Check = Callable[[SignalView, Session, dict[str, Any]], "bool | None"]
CHECKS: dict[str, tuple[Check, str]] = {}


def check(name: str, description: str):
    def register(func: Check) -> Check:
        CHECKS[name] = (func, description)
        return func
    return register


def truthy(value: Any) -> bool | None:
    if value is None:
        return None
    if isinstance(value, str):
        return value.strip().lower() not in {"", "false", "0", "undefined", "null", "[]", "{}"}
    return bool(value)


def as_number(value: Any) -> float | None:
    if isinstance(value, bool) or value is None:
        return None
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


def canonical(value: Any) -> str:
    return json.dumps(value, sort_keys=True, ensure_ascii=False)


def chrome_major(user_agent: Any) -> int | None:
    match = re.search(r"(?:Headless)?Chrome/(\d+)", str(user_agent or ""))
    return int(match.group(1)) if match else None


def os_family(text: Any) -> str | None:
    """OS family from a user agent, a client hint or navigator.platform."""
    value = str(text or "").strip().strip('"').lower()
    if not value:
        return None
    # Order matters: Android user agents also say Linux, iPhones say Mac OS X.
    for family, needles in (
        ("android", ("android",)),
        ("ios", ("iphone", "ipad", "ipod", "ios")),
        ("chromeos", ("cros ", "chrome os", "chromium os")),
        ("windows", ("windows", "win32", "win64")),
        ("macos", ("macintosh", "macintel", "mac os", "macos")),
        ("linux", ("linux", "x11")),
    ):
        if any(needle in value for needle in needles):
            return family
    return None


@check("webdriver_true", "navigator.webdriver 在任一上下文为真")
def _webdriver(view, session, refs):
    seen = [truthy(v) for v in view.across_contexts("js", "webdriver").values()]
    seen = [v for v in seen if v is not None]
    return any(seen) if seen else None


@check("headless_token", "UA 或 Client Hints 出现 Headless 字样")
def _headless(view, session, refs):
    values = [view.get("http", "user_agent"), view.get("http", "ch_ua"),
              view.get("js", "user_agent")]
    values = [str(v) for v in values if v is not None]
    return any("headless" in v.lower() for v in values) if values else None


@check("ua_http_js_mismatch", "HTTP 的 User-Agent 与主页面 navigator.userAgent 不同")
def _ua_http_js(view, session, refs):
    http, js = view.get("http", "user_agent"), view.get("js", "user_agent")
    return None if http is None or js is None else str(http) != str(js)


@check("ua_brand_version_mismatch", "sec-ch-ua 的 Chromium 主版本与 UA 主版本不同")
def _brand_version(view, session, refs):
    major = chrome_major(view.get("http", "user_agent") or view.get("js", "user_agent"))
    match = re.search(r'"Chromium";\s*v="(\d+)', str(view.get("http", "ch_ua") or ""))
    return None if major is None or match is None else int(match.group(1)) != major


@check("os_mismatch", "UA、Client Hints、navigator.platform 指向不同操作系统")
def _os(view, session, refs):
    families = {os_family(v) for v in (
        view.get("http", "user_agent"), view.get("js", "user_agent"),
        view.get("http", "ch_platform"), view.get("js", "uad_platform"))}
    platform = os_family(view.get("js", "platform"))
    families.discard(None)
    # Android and ChromeOS really report a Linux navigator.platform.
    if platform == "linux" and families & {"android", "chromeos"}:
        platform = None
    # iPadOS in desktop mode reports a Mac everywhere, so it stays consistent.
    if platform:
        families.add(platform)
    return None if not families else len(families) > 1


def _cross_context(signal: str) -> Check:
    def run(view, session, refs):
        seen = view.across_contexts("js", signal)
        return None if len(seen) < 2 else len({canonical(v) for v in seen.values()}) > 1
    return run


for _signal in ("user_agent", "platform", "languages", "timezone",
                "hardware_concurrency", "device_memory", "webgl_renderer"):
    CHECKS[f"ctx_{_signal}_mismatch"] = (
        _cross_context(_signal), f"{_signal} 在主页面、iframe、worker 之间不一致")


@check("language_mismatch", "Accept-Language 首选语言与 navigator.language 不同")
def _language(view, session, refs):
    header, js = view.get("http", "accept_language"), view.get("js", "language")
    if not header or not js:
        return None
    first = str(header).split(",")[0].split(";")[0].strip().lower()
    # Compare the primary tag: regions are legitimately expanded or dropped.
    return first.split("-")[0] != str(js).lower().split("-")[0]


@check("software_renderer", "WebGL 渲染器是软件实现")
def _software(view, session, refs):
    value = view.get("js", "webgl_renderer")
    if value is None:
        return None
    return bool(re.search(r"swiftshader|llvmpipe|softpipe|software|basic render",
                          str(value).lower()))


@check("window_geometry_impossible", "外窗口为 0 或小于内窗口")
def _geometry(view, session, refs):
    # Pinch zoom and overlay toolbars make this meaningless on touch devices.
    if session.device_class != "desktop":
        return None
    outer = [as_number(view.get("js", s)) for s in ("outer_width", "outer_height")]
    inner = [as_number(view.get("js", s)) for s in ("inner_width", "inner_height")]
    if None in outer or None in inner:
        return None
    if min(outer) <= 0:
        return True
    # Page zoom below 100% enlarges inner sizes, so allow a wide margin.
    return any(i > o * 2.1 for i, o in zip(inner, outer))


@check("notification_permission_conflict", "Notification.permission 与 Permissions API 冲突")
def _notification(view, session, refs):
    direct = view.get("js", "notification_permission")
    query = view.get("js", "permissions_notifications")
    if direct is None or query is None:
        return None
    return str(direct) == "denied" and str(query) == "prompt"


@check("touch_support_conflict", "移动设备 UA 但没有触摸点")
def _touch(view, session, refs):
    points = as_number(view.get("js", "max_touch_points"))
    family = os_family(view.get("js", "user_agent") or view.get("http", "user_agent"))
    if points is None or family is None:
        return None
    return family in {"android", "ios"} and points == 0


@check("automation_globals", "页面里发现自动化框架留下的全局变量")
def _globals(view, session, refs):
    return truthy(view.get("js", "automation_globals"))


@check("devtools_side_effect", "采集端的调试协议副作用探针触发")
def _devtools(view, session, refs):
    return truthy(view.get("js", "devtools_side_effect"))


@check("replaced_natives", "浏览器自带函数被脚本换过（toString、调用错对象、原型循环等检查露馅）")
def _replaced(view, session, refs):
    seen = view.all("js", "replaced_natives")
    return any(bool(v) for v in seen) if seen else None


@check("language_header_early", "Chromium 的 Accept-Language 排在 Accept-Encoding 前面，说明请求头被覆盖过")
def _language_header(view, session, refs):
    if not chrome_major(view.get("http", "user_agent")):
        return None
    seen = []
    for order in view.all("http", "header_order"):
        names = [str(n).lower() for n in order] if isinstance(order, list) else []
        if "accept-language" in names and "accept-encoding" in names:
            seen.append(names.index("accept-language") < names.index("accept-encoding"))
    return any(seen) if seen else None


@check("tls_engine_mismatch", "JA4 对应的引擎与 UA 声称的不符（需提供对照表）")
def _tls(view, session, refs):
    ja4, ua = view.get("tls", "ja4"), view.get("http", "user_agent")
    expected = (refs.get("ja4_engine") or {}).get(str(ja4))
    if expected is None or ua is None:
        return None
    text = str(ua)
    claimed = ("firefox" if "Firefox/" in text else
               "chromium" if chrome_major(text) else
               "webkit" if "AppleWebKit/" in text else None)
    return None if claimed is None else claimed != expected


def declared_agent(view: SignalView) -> bool:
    """The client says it is an agent. This is honesty, not a detection."""
    return bool(view.get("http", "signature_agent"))


def extract(session: Session, signal_map: SignalMap,
            refs: dict[str, Any] | None = None) -> dict[str, float | None]:
    view = SignalView(session.fingerprints, signal_map)
    out: dict[str, float | None] = {}
    for name, (func, _) in CHECKS.items():
        result = func(view, session, refs or {})
        out[f"fp_{name}"] = None if result is None else float(result)
    return out
