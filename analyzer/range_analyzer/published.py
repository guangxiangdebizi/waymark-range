"""Can what published detectors use be computed from the record alone?

    python -m range_analyzer published <export> [--theirs theirs.json] [--code <folder of FP-Agent>] [--markdown]

arena/tools/published.mjs makes both: one visit in which the published code ran in the page next to our recorder. Here the same
values are built from the export only and compared with what the published code said itself. The published code is not part of
this project; what stands here was written from what it reads, not copied.
"""

from __future__ import annotations

import argparse
import json
import math
import re
import sys
from collections import defaultdict
from pathlib import Path
from typing import Any, Callable, Iterable

from .raw import Surfaces, rows, stream

# The names FingerprintJS 4.6.2 asks for (source "fonts").
FPJS_FONTS = ["sans-serif-thin", "ARNO PRO", "Agency FB", "Arabic Typesetting", "Arial Unicode MS", "AvantGarde Bk BT", "BankGothic Md BT", "Batang", "Bitstream Vera Sans Mono", "Calibri", "Century", "Century Gothic", "Clarendon",
              "EUROSTILE", "Franklin Gothic", "Futura Bk BT", "Futura Md BT", "GOTHAM", "Gill Sans", "HELV", "Haettenschweiler", "Helvetica Neue", "Humanst521 BT", "Leelawadee", "Letter Gothic", "Levenim MT", "Lucida Bright", "Lucida Sans",
              "Menlo", "MS Mincho", "MS Outlook", "MS Reference Specialty", "MS UI Gothic", "MT Extra", "MYRIAD PRO", "Marlett", "Meiryo UI", "Microsoft Uighur", "Minion Pro", "Monotype Corsiva", "PMingLiU", "Pristina", "SCRIPTINA",
              "Segoe UI Light", "Serifa", "SimHei", "Small Fonts", "Staccato222 BT", "TRAJAN PRO", "Univers CE 55 Medium", "Vrinda", "ZWAdobeF"]
ABSENT = "(undefined)"


class Record:
    """One session, as the export holds it."""

    def __init__(self, folder: Path, session_id: str):
        self.named: dict[str, dict[str, Any]] = defaultdict(dict)  # realm -> name -> first value
        for row in rows(folder / "fingerprints.jsonl"):
            if row["session_id"] == session_id:
                self.named[row.get("realm") or row["context"]].setdefault(row["name"], row["value"])
        self.surface: dict[str, dict[str, Any]] = defaultdict(dict)  # realm -> path -> value
        for realm, phase, part, content in Surfaces(folder).of(session_id):
            if phase == "start":
                self.surface[realm].update({k: v[0] for k, v in content.items()} if part == "drift" else {f"shape {k}" if part.startswith("shape/") else k: v for k, v in content.items()})
        self.tables = stream(folder)[session_id]

    def __getitem__(self, name: str) -> Any:
        for realm in ("page", "main"):
            if name in self.named[realm]:
                return self.named[realm][name]
        return self.surface["page"][name]

    def math(self, function: str, argument: str | tuple[float, float]) -> float:
        table = self["Math(values)"]
        at = table["pairs"].index(list(argument)) if isinstance(argument, tuple) else table["args"].index(argument)
        return float(table[function][at])

    def global_name(self, name: str) -> bool:
        return any(entry.split(" ")[1] == name for entry in self.surface["page"]["shape window"]["k"])


def media(record: Record, feature: str, true: Iterable[str], false: Iterable[str]) -> Any:
    now = record["media.queries"].get(feature, [])
    return True if set(true) & set(now) else False if set(false) & set(now) else ABSENT


def absent(value: Any) -> Any:
    return ABSENT if value in ("(absent)", None) else value


def fpjs_math(r: Record) -> dict[str, float]:
    def m(f: str, a: Any) -> float:
        return r.math(f, a)
    x = "0.12312423423423424"
    log1, sqrt, exp1, exp2 = math.log, math.sqrt, m("exp", "1"), m("exp", "2")
    return {"acos": m("acos", x), "acosh": m("acosh", "1e+308"), "acoshPf": log1(1e154 + sqrt(1e154 * 1e154 - 1)), "asin": m("asin", x), "asinh": m("asinh", "1"), "asinhPf": log1(1 + sqrt(2)), "atanh": m("atanh", "0.5"), "atanhPf": log1(1.5 / .5) / 2,
            "atan": m("atan", "0.5"), "sin": m("sin", "-1e+300"), "sinh": m("sinh", "1"), "sinhPf": exp1 - 1 / exp1 / 2, "cos": m("cos", "10.000000000123"), "cosh": m("cosh", "1"), "coshPf": (exp1 + 1 / exp1) / 2, "tan": m("tan", "-1e+300"), "tanh": m("tanh", "1"),
            "tanhPf": (exp2 - 1) / (exp2 + 1), "exp": exp1, "expm1": m("expm1", "1"), "expm1Pf": exp1 - 1, "log1p": m("log1p", "10"), "log1pPf": log1(11), "powPI": m("pow", (math.pi, -100))}


def fpjs_font_widths(r: Record) -> dict[str, float]:
    widths = r["document.body(widths)"]
    w = widths.get("zoom 1/scale", widths["zoom 1"])
    return {"default": w["default"], "apple": w["body of Apple"], "serif": w["serif"], "sans": w["sans-serif"], "mono": w["monospace"], "min": w["one pixel"], "system": w["system-ui"]}


def fpjs_time_zone(r: Record) -> Any:
    return r["timezone.name"]


def fpjs_languages(r: Record) -> list[Any]:
    # In a Chromium of the last years it leaves out the list, because private windows shorten it.
    new_chromium = r["navigator.vendor"] == "Google Inc." and r.global_name("RTCEncodedAudioFrame")
    return [[r["navigator.language"]]] + ([] if new_chromium else [r["navigator.languages"]])


def fpjs_contrast(r: Record) -> Any:
    now = r["media.queries"].get("prefers-contrast", [])
    return next((v for name, v in (("no-preference", 0), ("more", 1), ("less", -1), ("custom", 10)) if name in now), ABSENT)


# source -> (how it is built from the record, what it is built from). FP-Agent's 418 browser features are made of 29 of these.
FPJS: dict[str, tuple[Callable[[Record], Any], str]] = {
    "fonts": (lambda r: [f for f in FPJS_FONTS if f in r["document.fonts(widths)"]["found"]], "surface document.fonts(widths)"),
    "fontPreferences": (fpjs_font_widths, "surface document.body(widths)"),
    "audio": (lambda r: float(r["audio.fingerprint"]["sum"]), "audio.fingerprint"),
    "screenFrame": (lambda r: [round(v / 10) * 10 for v in r["screen.frame"]], "screen.frame"),
    "osCpu": (lambda r: absent(r["navigator.oscpu"]), "navigator.oscpu"),
    "languages": (fpjs_languages, "navigator.language, navigator.languages"),
    "colorDepth": (lambda r: r["screen.colorDepth"], "screen.colorDepth"),
    "deviceMemory": (lambda r: absent(r["navigator.deviceMemory"]), "navigator.deviceMemory"),
    "screenResolution": (lambda r: sorted([r["screen.width"], r["screen.height"]], key=str, reverse=True), "screen.width, screen.height"),
    "hardwareConcurrency": (lambda r: r["navigator.hardwareConcurrency"], "navigator.hardwareConcurrency"),
    "timezone": (fpjs_time_zone, "timezone.name"),
    "sessionStorage": (lambda r: "sessionStorage" in r.surface["page"], "surface sessionStorage"),
    "localStorage": (lambda r: "localStorage" in r.surface["page"], "surface localStorage"),
    "indexedDB": (lambda r: "indexedDB" in r.surface["page"], "surface indexedDB"),
    "openDatabase": (lambda r: r.global_name("openDatabase"), "surface, names of window"),
    "cpuClass": (lambda r: absent(r["navigator.cpuClass"]), "navigator.cpuClass"),
    "platform": (lambda r: r["navigator.platform"], "navigator.platform"),
    "plugins": (lambda r: [{"name": p["name"]} for p in r["navigator.plugins"]["list"]], "navigator.plugins"),
    "touchSupport": (lambda r: {"maxTouchPoints": r["touch.support"]["maxTouchPoints"], "touchEvent": isinstance(r["document.createEvent(kinds)"].get("document.createEvent(kinds).TouchEvent"), str), "touchStart": r["touch.support"]["ontouchstart"]}, "touch.support, surface document.createEvent(kinds)"),
    "vendor": (lambda r: r["navigator.vendor"], "navigator.vendor"),
    "vendorFlavors": (lambda r: sorted(r["window.vendor_flavors"]), "window.vendor_flavors"),
    "cookiesEnabled": (lambda r: r["storage.cookie_write"], "storage.cookie_write"),
    "colorGamut": (lambda r: next((g for g in ("rec2020", "p3", "srgb") if g in r["media.queries"].get("color-gamut", [])), ABSENT), "media.queries"),
    "invertedColors": (lambda r: media(r, "inverted-colors", ["inverted"], ["none"]), "media.queries"),
    "forcedColors": (lambda r: media(r, "forced-colors", ["active"], ["none"]), "media.queries"),
    "monochrome": (lambda r: r["media.queries_more"]["monochrome"], "media.queries_more"),
    "contrast": (fpjs_contrast, "media.queries"),
    "reducedMotion": (lambda r: media(r, "prefers-reduced-motion", ["reduce"], ["no-preference"]), "media.queries"),
    "reducedTransparency": (lambda r: media(r, "prefers-reduced-transparency", ["reduce"], ["no-preference"]), "media.queries"),
    "hdr": (lambda r: media(r, "dynamic-range", ["high"], ["standard"]), "media.queries"),
    "math": (fpjs_math, "surface Math(values)"),
    "pdfViewerEnabled": (lambda r: r["navigator.pdfViewerEnabled"], "navigator.pdfViewerEnabled"),
    "architecture": (lambda r: r["js.nan_sign"], "js.nan_sign"),
    "dateTimeLocale": (lambda r: r["intl.locales"]["DateTimeFormat"], "intl.locales"),
    "webGlBasics": (lambda r: {"version": r["webgl.parameters"]["VERSION"], "vendor": r["webgl.parameters"]["VENDOR"], "vendorUnmasked": r["webgl.unmasked_vendor"], "renderer": r["webgl.parameters"]["RENDERER"], "rendererUnmasked": r["webgl.unmasked_renderer"],
                               "shadingLanguageVersion": r["webgl.parameters"]["SHADING_LANGUAGE_VERSION"]}, "webgl.parameters, webgl.unmasked_*"),
}
# What stands for a source without being the same number: the verdict and the reason.
FPJS_OTHER = {
    "canvas": ("own", "canvas.image, canvas.pixels, canvas.winding", "another picture is drawn: the same trait, but not the same picture"),
    "webGlExtensions": ("own", "webgl.parameters, webgl.extensions, webgl.shader_precision, webgl.context_attributes, surface webgl(limits)", "the same readings with other names; its list of unsupported extensions is not kept"),
    "domBlockers": ("partly", "page.hidden_by_filters", "9 class names instead of about 200 selectors of 45 filter lists; it asks for them only on phones and in Safari"),
    "applePay": ("own", "platform.apple, surface", "the answer is kept, not its codes for the reasons"),
    "privateClickMeasurement": ("own", "platform.apple, surface", "the same reading"),
    "audioBaseLatency": ("own", "audio.context", "the number is kept always; it gives codes of its own except on Android and in Safari"),
}


# ---- CreepJS: section.key -> how it is built from the record, or a verdict with the reason ----
def names_of(record: Record, owner: str, enumerable: bool = True) -> list[str]:
    """The keys of an object in their order; the first figure of an entry tells whether a key is enumerable."""
    return [e.split(" ")[1] for e in record.surface["page"][f"shape {owner}"]["k"] if not e.split(" ")[1].startswith("Symbol(") and (not enumerable or int(e[0]) & 2)]


def for_in(record: Record, owner: str) -> list[str]:
    out: dict[str, None] = {}
    while owner and f"shape {owner}" in record.surface["page"]:
        out.update(dict.fromkeys(names_of(record, owner)))
        owner = record.surface["page"][f"shape {owner}"].get("p")
    return list(out)


def table(record: Record, path: str) -> dict[str, Any]:
    return {k[len(path):].lstrip("."): v for k, v in record[path].items()}


def creep_maths(r: Record) -> dict[str, float]:
    """The ones of its list that the argument table holds, by its own names."""
    out = {}
    t = r["Math(values)"]
    for function, args in CREEP_MATHS.items():
        for name in args:
            key = re.sub(r"Math\.", "", name).replace(" ", "").replace("bigN", "5.860847362277284e+38").replace("-1e308", "-1e+308").replace("1e308", "1e+308").replace("1e300", "1e+300")
            key = "0.123" if key == "n" else f"{key.split('*')[1]}*{key.split('*')[0]}" if "*" in key and not key[0].isdigit() else key
            if key in t["args"]:
                out[f"{function}({name})"] = float(t[function][t["args"].index(key)])
    return out


CREEP_MATHS = {"acos": ["0.123", "Math.SQRT1_2"], "acosh": ["1e308", "Math.PI", "Math.SQRT2"], "asin": ["0.123"], "asinh": ["1e300", "Math.PI"], "atan": ["2", "Math.PI"], "atanh": ["0.5"], "cbrt": ["100", "Math.PI"],
               "cos": ["0.123", "Math.PI", "-1e308", "13*Math.E", "57*Math.E", "21*Math.LN2", "51*Math.LN2", "21*Math.LOG2E", "25*Math.SQRT2", "50*Math.SQRT1_2", "21*Math.SQRT1_2", "17*Math.LOG10E", "2*Math.LOG10E"], "cosh": ["1", "Math.PI", "492*Math.LOG2E", "502*Math.SQRT2"],
               "exp": ["0.123", "Math.PI"], "expm1": ["1", "Math.PI"], "log": ["0.123", "Math.PI"], "log1p": ["0.123", "Math.PI"], "log10": ["0.123", "Math.PI", "Math.E", "34*Math.E", "Math.LN2", "11*Math.LN2", "Math.LOG2E", "43*Math.LOG2E", "Math.LOG10E", "7*Math.LOG10E", "Math.SQRT1_2", "2*Math.SQRT1_2", "Math.SQRT2"],
               "sin": ["Math.PI", "39*Math.E", "35*Math.LN2", "110*Math.LOG2E", "7*Math.LOG10E", "35*Math.SQRT1_2", "21*Math.SQRT2"], "sinh": ["1", "Math.PI", "Math.E", "Math.LN2", "Math.LOG2E", "492*Math.LOG2E", "Math.LOG10E", "Math.SQRT1_2", "Math.SQRT2", "502*Math.SQRT2"], "sqrt": ["0.123", "Math.PI"],
               "tan": ["-1e308", "Math.PI", "6*Math.E", "6*Math.LN2", "10*Math.LOG2E", "17*Math.SQRT2", "34*Math.SQRT1_2", "10*Math.LOG10E"], "tanh": ["0.123", "Math.PI"]}


def intl(key: str) -> Callable[[Record], Any]:
    return lambda r: r["Intl(values)"][key]


def named(name: str) -> Callable[[Record], Any]:
    return lambda r: absent(r[name])


def creep_style(r: Record) -> list[str]:
    names = {k for k in r["getComputedStyle(names)"]["names"] if not k.isdigit()}
    dashed = {re.sub("[A-Z]", lambda m: f"-{m.group(0).lower()}", k) for k in names - {"cssText", "parentRule", "cssFloat", "getPropertyPriority", "getPropertyValue", "removeProperty", "setProperty"}}
    return sorted(names | dashed)


def creep_webgl(r: Record) -> dict[str, Any]:
    out: dict[str, Any] = {}
    for kind in ("webgl", "webgl2"):
        out.update({k.split(".")[-1]: v for k, v in r["webgl(limits)"][kind].items()})
        out.update(antialias=r[f"{kind}.context_attributes"]["antialias"], MAX_TEXTURE_MAX_ANISOTROPY_EXT=r[f"{kind}.anisotropy"])
        for line in r[f"{kind}.shader_precision"]:
            name, numbers = line.split("=")
            for key, value in zip(("rangeMin", "rangeMax", "precision"), numbers.split(",")):
                out[f"{'VERTEX' if name[0] == 'V' else 'FRAGMENT'}_SHADER.{name[2:]}.{key}"] = int(value)
    return out


def creep_voices(r: Record, local: bool) -> list[str]:
    t, out, i = table(r, "speechSynthesis.getVoices()"), [], 0
    while f"{i}.name" in t:
        if t[f"{i}.localService"] is local:
            out.append(t[f"{i}.name"])
        i += 1
    return sorted(set(out))


NOT_OURS = re.compile(r"^(Arena\w+|theirFrames|__playwright\w*|__pw\w*)$")
CREEP: dict[str, tuple[Callable[[Record], Any], str]] = {
    "navigator.appVersion": (named("navigator.appVersion"), "navigator.appVersion"), "navigator.doNotTrack": (lambda r: r["navigator.doNotTrack"], "navigator.doNotTrack"), "navigator.globalPrivacyControl": (named("navigator.globalPrivacyControl"), "navigator.globalPrivacyControl"),
    "navigator.maxTouchPoints": (named("navigator.maxTouchPoints"), "navigator.maxTouchPoints"), "navigator.vendor": (named("navigator.vendor"), "navigator.vendor"), "navigator.oscpu": (named("navigator.oscpu"), "navigator.oscpu"),
    "navigator.mimeTypes": (lambda r: r["navigator.mimeTypes"]["list"], "navigator.mimeTypes"), "navigator.plugins": (lambda r: [p["name"] for p in r["navigator.plugins"]["list"]], "navigator.plugins"),
    "navigator.properties": (lambda r: names_of(r, "Navigator.prototype"), "surface, shape of Navigator.prototype"), "navigator.bluetoothAvailability": (lambda r: r["navigator.bluetooth.getAvailability()"].get("navigator.bluetooth.getAvailability()"), "surface navigator.bluetooth.getAvailability()"),
    "windowFeatures.keys": (lambda r: [k for k in names_of(r, "window", False) if not NOT_OURS.match(k)], "surface, names of window"), "htmlElementVersion.keys": (lambda r: for_in(r, "HTMLHtmlElement.prototype"), "surface, shape of HTMLHtmlElement"),
    "css.computedStyle": (creep_style, "surface getComputedStyle(names)"),
    **{f"screen.{k}": (named(f"screen.{k}"), f"screen.{k}") for k in ("width", "height", "availWidth", "availHeight", "colorDepth", "pixelDepth")},
    "voices.local": (lambda r: creep_voices(r, True), "surface speechSynthesis.getVoices()"), "voices.remote": (lambda r: creep_voices(r, False), "surface speechSynthesis.getVoices()"),
    "canvasWebgl.parameters": (creep_webgl, "surface webgl(limits), webgl*.shader_precision, webgl*.context_attributes, webgl*.anisotropy"),
    "canvasWebgl.extensions": (lambda r: r["webgl.extensions"] + r["webgl2.extensions"], "webgl.extensions, webgl2.extensions"),
    "maths.data": (creep_maths, "surface Math(values)"),
    "timezone.location": (lambda r: r["timezone.name"].replace("_", " ").replace("/", ", "), "timezone.name"), "timezone.locationEpoch": (lambda r: r["Date(values)"]["1113"][3], "surface Date(values)"), "timezone.offset": (named("timezone.offset_minutes"), "timezone.offset_minutes"),
    "offlineAudioContext.compressorGainReduction": (lambda r: r["audio.fingerprint"]["reduction"], "audio.fingerprint"), "offlineAudioContext.sampleSum": (lambda r: float(r["audio.fingerprint"]["sum"]), "audio.fingerprint"),
    "fonts.fontFaceLoadFonts": (lambda r: sorted(r["document.fonts(widths)"]["loaded"]), "surface document.fonts(widths)"),
    "intl.dateTimeFormat": (intl("month"), "surface Intl(values)"), "intl.displayNames": (intl("language"), "surface Intl(values)"), "intl.listFormat": (intl("list"), "surface Intl(values)"), "intl.numberFormat": (intl("number"), "surface Intl(values)"),
    "intl.pluralRules": (intl("plural"), "surface Intl(values)"), "intl.relativeTimeFormat": (intl("relative"), "surface Intl(values)"), "intl.locale": (lambda r: ",".join(dict.fromkeys(r["intl.locales"].values())), "intl.locales"),
    "headless.headless": (lambda r: {"webDriverIsOn": bool(r["navigator.webdriver"]), "noChrome": not r.global_name("chrome"), "hasPermissionsBug": r["automation.notification_conflict"]["query"] == "prompt" and r["automation.notification_conflict"]["api"] == "denied",
                                     "hasHeadlessUA": "HeadlessChrome" in r["navigator.userAgent"]}, "navigator.webdriver, navigator.userAgent, automation.notification_conflict, surface"),
}
# How their answer is brought into the form compared, where it has one of its own; and what stands for a part without being it.
CREEP_FORM: dict[str, Callable[[Any, Any], Any]] = {
    "navigator.plugins": lambda t, o: [p["name"] for p in t], "windowFeatures.keys": lambda t, o: [k for k in t if not NOT_OURS.match(k)], "css.computedStyle": lambda t, o: sorted({k.lstrip("-") for k in t["keys"]} - {"constructor"}),
    "voices.local": lambda t, o: sorted(t), "maths.data": lambda t, o: {k: v for k, v in {("asinh(1e300)" if k == "asinh(1e308)" else k.replace(" ", "")): v["result"] for k, v in t.items()}.items() if k in o},  # it asks for asinh(1e300) and writes 1e308
    "fonts.fontFaceLoadFonts": lambda t, o: sorted(f.strip('"') for f in t), "headless.headless": lambda t, o: {k: t[k] for k in o},
}
# It asks for less than we do: compared where it has an answer.
CREEP_LESS = {"canvasWebgl.parameters": lambda o, t: {k: v for k, v in o.items() if k in t}, "fonts.fontFaceLoadFonts": lambda o, t: [f for f in o if f in t or f in CREEP_WINDOWS_FONTS]}
CREEP_WINDOWS_FONTS = {"Cambria Math", "Lucida Console", "Aldhabi", "Gadugi", "Myanmar Text", "Nirmala UI", "Leelawadee UI", "Javanese Text", "Segoe UI Emoji", "HoloLens MDL2 Assets", "Segoe MDL2 Assets", "Bahnschrift", "Ink Free", "Segoe Fluent Icons"}
CREEP_OTHER = {
    "navigator.userAgent, system, device, userAgentParsed, userAgentData, language": ("inputs", "navigator.*, navigator.userAgentData.highEntropy", "words it makes of values that are all there; not rebuilt one by one"),
    "navigator.permissions, webgpu": ("inputs", "surface navigator.permissions.query(), navigator.gpu.requestAdapter()", "our list of permissions is longer; not rebuilt one by one"),
    "headless.likeHeadless, stealth, platformEstimate": ("inputs", "surface, screen.*, css.system_colors, lies.frame_window, automation.chrome_object", "rules over values that are all there; not rebuilt one by one"),
    "cssMedia": ("inputs", "media.queries, media.queries_more, media.stylesheet_agrees", "the same questions; its own style sheet was refused by this site"),
    "css.system": ("own", "css.system_colors, fonts.system", "a shorter list of colours"),
    "canvas2d": ("own", "canvas.image, canvas.pixels, canvas.text_metrics, canvas.flat_fill_errors", "other pictures"),
    "canvasWebgl.pixels, dataURI": ("own", "webgl.render_hash", "another picture"), "canvasWebgl.gpu": ("inputs", "webgl.unmasked_renderer", "words made of the name of the card"),
    "media.mimeTypes": ("own", "media.can_play, media.source_types, media.recorder, surface", "another list of formats"),
    "consoleErrors, capturedErrors": ("own", "js.error_messages, js.error_stack", "other mistakes are provoked; this site forbids code from text, which its list needs"),
    "clientRects, svg, fonts.pixelSizeSystemSum": ("own", "layout.rects, layout.emoji_rects, svg.text_rects", "other shapes are measured"),
    "offlineAudioContext.binsSample, floatFrequencyDataSum, totalUniqueSamples": ("own", "audio.fingerprint, audio.silence_errors", "only the sum and the reduction are kept, not the samples"),
    "lies, trash": ("own", "lies.*, surface, shape", "our own checks of the same idea; and every descriptor is there for new ones"),
    "resistance": ("partly", "js.clock_step_ms, surface", "it guesses privacy browsers from timers, names and extensions it knows; no rule for that here"),
    "features": ("inputs", "surface, shape; css.features", "a table of versions over names that are all there; not rebuilt"),
    "workerScope": ("not checked", "the same names in the three workers", "its worker did not start on this site"),
}


def same(ours: Any, theirs: Any) -> bool:
    if isinstance(ours, bool) or isinstance(theirs, bool):
        return ours is theirs
    if isinstance(ours, (int, float)) and isinstance(theirs, (int, float)):
        return math.isclose(ours, theirs, rel_tol=1e-12, abs_tol=1e-12)
    if isinstance(ours, dict) and isinstance(theirs, dict):
        return ours.keys() == theirs.keys() and all(same(ours[k], theirs[k]) for k in ours)
    if isinstance(ours, list) and isinstance(theirs, list):
        return len(ours) == len(theirs) and all(map(same, ours, theirs))
    return ours == theirs


def difference(ours: Any, theirs: Any) -> str:
    if isinstance(ours, dict) and isinstance(theirs, dict):
        ours, theirs = ({k: d.get(k) for k in {**ours, **theirs} if not same(ours.get(k), theirs.get(k))} for d in (ours, theirs))
    elif isinstance(ours, list) and isinstance(theirs, list) and ours != theirs:
        a, b = [json.dumps(x) for x in ours], [json.dumps(x) for x in theirs]
        ours, theirs = [x for x in a if x not in b] or "same entries, other order", [x for x in b if x not in a] or "same entries, other order"
    return f"\tours {json.dumps(ours)[:300]}\ttheirs {json.dumps(theirs)[:300]}"


def their_component(name: str, theirs: dict[str, Any]) -> Any:
    value = theirs[name].get("value", theirs[name].get("error", ABSENT))
    if name == "plugins" and isinstance(value, list):
        return [{"name": p["name"]} for p in value]
    return value


# ---- FP-Agent, behaviour: its 50 features are all made of one list of events ----
def fp_agent_events(tables: list[dict[str, Any]]) -> dict[str, list[list[Any]]]:
    """page_load -> [[kind, element, ..., time]], in the form its feature code reads: mm md mu kd ku p i c sc se."""
    out: dict[str, list[tuple[float, int, list[Any]]]] = defaultdict(list)
    kinds = {"mousemove": "mm", "mousedown": "md", "mouseup": "mu", "keydown": "kd", "keyup": "ku", "paste": "p", "input": "i", "change": "c", "scroll": "sc", "scrollend": "se"}
    for t in tables:
        if t["type"] not in kinds:
            continue
        kind, cols, n = kinds[t["type"]], t["cols"], t["n"]
        nothing: list[Any] = [None] * n
        for i in range(n):
            def get(name: str, i: int = i) -> Any:
                return cols.get(name, nothing)[i]
            element = get("target@")
            if kind == "mm":
                fields = [get("x"), get("y")]
            elif kind in ("md", "mu"):
                fields = [get("button"), get("x"), get("y")]
            elif kind in ("kd", "ku"):
                # The key itself is not in the record. Its features need two things of it: which keyup belongs to which keydown,
                # and whether it takes something away.
                fields = [f"Backspace {get('press_id')}" if get("key_class") == "backspace" else str(get("press_id")), bool(get("repeat"))]
            elif kind in ("sc", "se"):
                fields = [get("scrollLeft"), get("scrollTop")]
            else:
                fields = [""]
            out[t["page_load"]].append((get("#") or 0, round(get("t") + (get("lag") or 0), 3), [kind, element, *fields]))
    return {load: [[*event, t] for _o, t, event in sorted(list_, key=lambda e: e[0])] for load, list_ in out.items()}


def fp_agent_browser(code: Path, components: dict[str, Any]) -> tuple[list[float], dict[str, dict[str, int]]]:
    """The 418 numbers, by FP-Agent's own code, and which of them belong to what."""
    import contextlib
    import io
    _their_code(code)
    from classifier_training.feature_index import BROWSER_FEATURE_INDICES  # type: ignore[import-not-found]
    from classifier_training.featurizer import FingerprintFV  # type: ignore[import-not-found]
    with contextlib.redirect_stdout(io.StringIO()):
        fv = FingerprintFV()
        # It drops what is undefined, as JSON does.
        fv.parse_traffic_data({}, {"sourcePage": "", "result": {"components": {k: {} if v == ABSENT else {"value": v} for k, v in components.items()}}})
        return [float(x) for x in fv.extract_feature_vector()], BROWSER_FEATURE_INDICES


def without_clock_steps(frames: list[list[Any]], step: float = 1.0) -> list[list[Any]]:
    """Two listeners read the clock at slightly different moments, and it goes in steps of 0.1 ms. FP-Agent leaves out what took
    no time at all, so one step decides about a value; for the comparison less than a millisecond counts as none on both sides."""
    out, last = [], None
    for f in frames:
        last = last if last is not None and f[-1] - last <= step else f[-1]
        out.append([*f[:-1], last])
    return out


def _their_code(code: Path) -> None:
    import os
    root = code / "classifier_training"
    os.environ.setdefault("PROJECT_ROOT", str(root))
    if str(root / "src") not in sys.path:
        sys.path.insert(0, str(root / "src"))


def fp_agent_vectors(code: Path, frames: list[list[Any]]) -> list[float]:
    """The 50 numbers, by FP-Agent's own code from a local copy."""
    _their_code(code)
    from classifier_training.featurizer import BehavioralFV  # type: ignore[import-not-found]
    import numpy as np
    cross = np.cross
    np.cross = lambda a, b: a[0] * b[1] - a[1] * b[0] if len(a) == 2 else cross(a, b)  # its code needs what numpy 2.5 took out
    fv = BehavioralFV()
    fv.parse_events([list(f) for f in frames])
    # Counted by key there; two presses of Backspace have two names here.
    for held in (fv.key_down_counts, fv.key_up_counts):
        for name in [k for k in held if str(k).startswith("Backspace ")]:
            held["Backspace"].extend(held.pop(name))
    return fv.extract_feature_vector()


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(prog="range_analyzer published", description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("export", type=Path)
    p.add_argument("--theirs", type=Path, help="theirs.json of arena/tools/published.mjs")
    p.add_argument("--code", type=Path, help="local copy of the FP-Agent repository, for its feature code")
    args = p.parse_args(argv)
    sessions = [r["session_id"] for r in rows(args.export / "sessions.jsonl")]
    record, theirs = Record(args.export, sessions[-1]), json.loads(args.theirs.read_text(encoding="utf-8")) if args.theirs else None
    bad = 0
    for name, (build, source) in FPJS.items():
        try:
            ours = build(record)
        except (KeyError, ValueError, TypeError) as error:
            ours = f"not in the record: {error!r}"
        said = their_component(name, theirs["fingerprintjs"]) if theirs else None
        ok = same(ours, said) if theirs else not str(ours).startswith("not in the record")
        bad += not ok
        print(f"{'same' if ok and theirs else 'there' if ok else 'DIFFERENT'}\tFingerprintJS {name}\t{source}" + ("" if ok else difference(ours, said)))
    for name, (verdict, source, why) in FPJS_OTHER.items():
        print(f"{verdict}\tFingerprintJS {name}\t{source}\t{why}")
    for name, (build, source) in CREEP.items():
        try:
            ours = build(record)
        except (KeyError, ValueError, TypeError) as error:
            ours = f"not in the record: {error!r}"
        section, key = name.split(".", 1)
        said = theirs["creepjs"][section][key] if theirs else None
        if theirs and name in CREEP_FORM and not isinstance(ours, str):
            said = CREEP_FORM[name](said, ours)
        if theirs and name in CREEP_LESS and not isinstance(ours, str):
            ours = CREEP_LESS[name](ours, said)
        ok = same(ours, said) if theirs else not str(ours).startswith("not in the record")
        bad += not ok
        print(f"{'same' if ok and theirs else 'there' if ok else 'DIFFERENT'}\tCreepJS {name}\t{source}" + ("" if ok else difference(ours, said)))
    for name, (verdict, source, why) in CREEP_OTHER.items():
        print(f"{verdict}\tCreepJS {name}\t{source}\t{why}")
    if theirs and args.code:
        ours_by_load, checked = fp_agent_events(record.tables), 0
        used = [n for n in FPJS if n in theirs["fingerprintjs"]]
        a, index = fp_agent_browser(args.code, {n: FPJS[n][0](record) for n in used})
        b, _ = fp_agent_browser(args.code, {n: their_component(n, theirs["fingerprintjs"]) for n in used})
        differ = [i for i in range(len(b)) if not math.isclose(a[i], b[i], rel_tol=1e-12, abs_tol=1e-12)]
        bad += bool(differ)
        print(f"{'same' if not differ else 'DIFFERENT'}\tFP-Agent browser: {len(b) - len(differ)} of {len(b)}\t" + ", ".join(sorted({n for n, at in index.items() for i in differ if at['start'] <= i < at['end']})))
        for page in theirs["frames"]:
            mine = ours_by_load.get(page["page_load"])
            a, b = fp_agent_vectors(args.code, without_clock_steps(mine)) if mine else None, fp_agent_vectors(args.code, without_clock_steps(page["frames"]))
            # Durations (30 to 42) may differ by what one listener has to wait for the other; everything else may not.
            differ = [i for i in range(50) if a is None or not math.isclose(a[i], b[i], rel_tol=1e-6, abs_tol=3 if 30 <= i <= 42 and a[i] != -1 != b[i] else 1e-6)]
            checked += 1
            bad += bool(differ)
            print(f"{'same' if not differ else 'DIFFERENT'}\tFP-Agent behaviour, {page['page']}: {50 - len(differ)} of 50" + "".join(f"\t#{i} ours {a and a[i]} theirs {b[i]}" for i in differ[:12]))
        print(f"{checked} pages")
    return 1 if bad else 0


if __name__ == "__main__":  # the feature code of FP-Agent may live in a Python that lacks what the rest here needs
    sys.exit(main())
