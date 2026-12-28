"""The collector's own names and shapes reach the checks."""

from range_analyzer.arena import expand
from range_analyzer.fingerprint import extract
from range_analyzer.schema import Session
from range_analyzer.signals import SignalMap

UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36"


def row(source, name, value, context="main"):
    return {"source": source, "name": name, "value": value, "context": context, "t_ms": 1}


def session(*rows):
    return Session("s_1", "r_1", "p_1", "", "1", "agent", "waymark", "1", {}, "desktop", list(rows))


CLEAN = [
    row("http", "headers.user-agent", UA), row("js", "navigator.userAgent", UA),
    row("http", "headers.sec-ch-ua", '"Chromium";v="159"'),
    row("http", "headers.order", ["accept", "user-agent", "accept-encoding", "accept-language"], "worker"),
    row("js", "window.size", {"outer": [1004, 748], "inner": [988, 653]}),
    row("js", "permissions.notification", "default"),
    row("js", "permissions.states", {"notifications": "prompt"}),
    row("js", "automation.globals", {"known": [], "extra": []}),
    row("js", "automation.inspector", {"name_getter": 1, "prepare_stack_trace": 0, "stack_getter": 0}),
    row("js", "lies.findings", {}),
]


def features(*extra):
    return extract(session(*CLEAN, *extra), SignalMap())


def test_a_clean_visit_is_evaluated_and_passes():
    out = features()
    for name in ("ua_http_js_mismatch", "ua_brand_version_mismatch", "window_geometry_impossible",
                 "notification_permission_conflict", "automation_globals", "devtools_side_effect",
                 "replaced_natives", "language_header_early"):
        assert out[f"fp_{name}"] == 0.0, name


def test_each_finding_shows():
    assert features(row("js", "lies.findings", {"WebGLRenderingContext.getParameter": ["x"]}, "iframe"))["fp_replaced_natives"] == 1.0
    early = row("http", "headers.order", ["accept", "user-agent", "accept-language", "accept-encoding"], "worker")
    assert features(early)["fp_language_header_early"] == 1.0
    dirty = [r for r in CLEAN if not r["name"].startswith("automation.")]
    out = extract(session(*dirty, row("js", "automation.globals", {"known": [], "extra": ["__agent"]}),
                          row("js", "automation.inspector", {"prepare_stack_trace": 1})), SignalMap())
    assert out["fp_automation_globals"] == 1.0 and out["fp_devtools_side_effect"] == 1.0


def test_a_missing_reading_is_not_a_pass():
    out = extract(session(CLEAN[0]), SignalMap())
    assert out["fp_replaced_natives"] is None and out["fp_language_header_early"] is None
    assert expand(row("js", "window.size", {"outer": None})) == []


def test_absent_in_a_worker_is_no_reading():
    out = features(row("js", "navigator.webdriver", False), row("js", "navigator.webdriver", "(absent)", "worker"))
    assert out["fp_webdriver_true"] == 0.0


def test_the_page_and_the_worker_name_the_same_card():
    page = row("js", "webgl.unmasked_renderer", "ANGLE (NVIDIA A)")
    assert features(page, row("js", "webgl.offscreen", {"unmasked_renderer": "ANGLE (NVIDIA A)"}, "worker"))["fp_ctx_webgl_renderer_mismatch"] == 0.0
    assert features(page, row("js", "webgl.offscreen", {"unmasked_renderer": "ANGLE (NVIDIA B)"}, "worker"))["fp_ctx_webgl_renderer_mismatch"] == 1.0


def test_every_event_type_of_the_contract_is_accepted():
    from range_analyzer.schema import _event_problem
    for kind in ("mousemove mousedown mouseup click dblclick contextmenu keydown keyup beforeinput input compositionstart "
                 "compositionend paste wheel scroll touchstart touchmove touchend pointerdown pointerup focus blur "
                 "visibilitychange resize").split():
        assert _event_problem({"type": kind, "t_ms": 1, "seq": 1, "data": {}}) is None, kind


def test_a_screen_keyboard_has_no_dwell():
    from range_analyzer import behavior
    events = [e for i in range(20) for e in (
        {"type": "keydown", "t_ms": i * 200, "seq": 2 * i, "page": "/f", "trusted": True, "data": {"key_class": "letter"}},
        {"type": "keyup", "t_ms": i * 200, "seq": 2 * i + 1, "page": "/f", "trusted": True, "data": {"key_class": "letter"}})]
    seen = {}
    for device in ("desktop", "phone"):
        one = Session("s_1", "r_1", "p_1", "", "1", "human", "plain-chrome", "1", {}, device, [], list(events))
        seen[device] = behavior.extract(one)["key_dwell_ms_median"]
    assert seen == {"desktop": 0, "phone": None}
