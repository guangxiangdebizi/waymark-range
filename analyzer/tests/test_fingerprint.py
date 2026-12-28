import pytest

from range_analyzer.fingerprint import extract, os_family
from range_analyzer.signals import SignalMap
from helpers import fp, make_session

WIN = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36"
ANDROID = "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36"


def run(*rows, device="desktop", refs=None):
    return extract(make_session(fingerprints=rows, device=device), SignalMap(), refs)


def test_missing_signals_are_not_evaluated_rather_than_passed():
    assert set(run().values()) == {None}


def test_consistent_windows_chrome_is_clean():
    result = run(fp("http", "User-Agent", WIN), fp("js", "navigator.userAgent", WIN),
                 fp("js", "navigator.userAgent", WIN, "worker"),
                 fp("http", "sec-ch-ua", '"Chromium";v="140", "Not_A Brand";v="99"'),
                 fp("http", "sec-ch-ua-platform", '"Windows"'),
                 fp("js", "navigator.platform", "Win32"),
                 fp("js", "navigator.webdriver", False),
                 fp("http", "accept-language", "en-US,en;q=0.9"),
                 fp("js", "navigator.language", "en-US"))
    assert {v for v in result.values() if v is not None} == {0.0}


@pytest.mark.parametrize("rows,name", [
    ([fp("js", "navigator.webdriver", False), fp("js", "webdriver", True, "iframe")],
     "fp_webdriver_true"),
    ([fp("js", "navigator.webdriver", "true")], "fp_webdriver_true"),
    ([fp("http", "user-agent", WIN), fp("js", "navigator.platform", "MacIntel")],
     "fp_os_mismatch"),
    ([fp("http", "user-agent", WIN), fp("http", "sec-ch-ua", '"Chromium";v="139"')],
     "fp_ua_brand_version_mismatch"),
    ([fp("js", "hardwareConcurrency", 8), fp("js", "hardwareConcurrency", 4, "worker")],
     "fp_ctx_hardware_concurrency_mismatch"),
    ([fp("js", "webgl.renderer", "ANGLE (Google, Vulkan (SwiftShader))")],
     "fp_software_renderer"),
    ([fp("http", "user-agent", WIN.replace("Chrome/", "HeadlessChrome/"))],
     "fp_headless_token"),
])
def test_inconsistencies_fire(rows, name):
    assert run(*rows)[name] == 1.0


def test_android_linux_platform_is_legitimate():
    result = run(fp("http", "user-agent", ANDROID), fp("js", "navigator.platform", "Linux armv81"),
                 fp("js", "maxTouchPoints", 5), device="phone")
    assert result["fp_os_mismatch"] == 0.0
    assert result["fp_touch_support_conflict"] == 0.0


def test_language_region_difference_is_not_a_mismatch():
    result = run(fp("http", "accept-language", "zh"), fp("js", "navigator.language", "zh-CN"))
    assert result["fp_language_mismatch"] == 0.0


def test_ja4_needs_a_reference_table():
    rows = [fp("http", "user-agent", WIN), fp("tls", "ja4", "abc")]
    assert run(*rows)["fp_tls_engine_mismatch"] is None
    assert run(*rows, refs={"ja4_engine": {"abc": "firefox"}})["fp_tls_engine_mismatch"] == 1.0


@pytest.mark.parametrize("text,family", [
    ("Mozilla/5.0 (X11; CrOS x86_64 14541.0.0)", "chromeos"), ("Microsoft Windows", "windows"),
    ("iPhone; CPU iPhone OS 18_0 like Mac OS X", "ios"), ("macOS", "macos"), ("", None)])
def test_os_family(text, family):
    assert os_family(text) == family


def test_custom_signal_names():
    extra = SignalMap({"js": {"webdriver": ["wd_flag"]}})
    session = make_session(fingerprints=[fp("js", "wd_flag", 1)])
    assert extract(session, extra)["fp_webdriver_true"] == 1.0
