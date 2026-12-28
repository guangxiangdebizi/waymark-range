"""One round of the range: every arm against the ordinary Chrome of the same round, written for the owner.

    python -m range_analyzer round out/r_name [--control chrome]

reads sessions.jsonl, fingerprints.jsonl and events.jsonl in the folder and writes leaks.md and leaks.json beside them.
`compare(folder, control)` returns the same two things that loop.py's own compare() returns, so it can take its place.

Findings come in three layers:
  1. a rule says it is wrong, the arm breaks the rule and the control never does;
  2. no rule knows it, but the control always shows one thing and the arm always another (contrast.py);
  3. nothing can be concluded yet, and why: too few visits, a control that shows it too, a reading only one side has.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from collections import defaultdict
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import numpy as np

from . import behavior, fingerprint, rules
from .polarity import control_tells
from .contrast import (DEVICE, MIN_VISITS, MISSING, Comparison, Difference, apart, beyond, but_for_a_few,
                       classify, read_visit, separation, wilson)
from .report import FEATURE_TEXT, cell
from .schema import ContractError, Dataset, Session, load_dataset
from .signals import SignalMap, SignalView
from .wording import Topic, amount, behaviour_topic, place, rule_topic, topic_of, RULE_TOPICS

# Names as in arena/catalog/catalog.mjs.
NETWORK = [
    ("tls.ja4", "JA4（加密握手的总指纹）"), ("tls.ciphers", "加密套件清单"), ("tls.extensions", "握手扩展清单与顺序"),
    ("tls.groups", "密钥交换曲线"), ("tls.signature_algorithms", "签名算法"), ("tls.alpn", "协议协商"),
    ("http2.fingerprint", "HTTP/2 总指纹"), ("http2.settings", "HTTP/2 开场设置（SETTINGS）"),
    ("http2.window_update", "HTTP/2 窗口大小"), ("http2.priority_frames", "HTTP/2 优先级"),
    ("http2.pseudo_header_order", "HTTP/2 伪头顺序"), ("headers.order", "请求头顺序"),
]
EDGE = [("tls.edge.ciphers", "加密套件清单（nginx 转述）"), ("tls.edge.curves", "密钥交换曲线（nginx 转述）")]
LEADING = {"tls.ja4", "http2.fingerprint", "headers.user-agent"}
# One per connection, whatever the page or thread that made it.
PLACELESS = re.compile(r"http2\.|http\.version|ip\.")
RAW_NETWORK = ("tls.ja4", "http2.settings", "http2.pseudo_header_order")
REASONS = {
    "few": "次数太少", "dirty": "两组条件不一样，对照不干净", "control": "对照自己也这样", "unstable": "有时出现、有时不出现",
    "control_tell": "露馅的是对照组（脚本操作的 Chrome），不是本组",
    "one_sided": "只有一组采到", "close": "两组靠得太近，可能只是波动", "engine": "两组浏览器版本不同，可能只是版本差别",
}
PART_TEXT = {"gpu": "显卡", "screen": "屏幕", "hardware": "处理器、内存和系统版本"}


def arm_of(session: Session) -> str:
    return str(session.config.get("arm") or ("human" if not session.is_agent else session.tool))


def ratio(k: int, n: int) -> str:
    """k/n with its interval; never without it."""
    if n == 0:
        return "没有数据"
    low, high = wilson(k, n)
    return f"{k}/{n}（{low * 100:.0f}% 至 {high * 100:.0f}%）"


def times(k: int, n: int) -> str:
    return f"{n} 次里 {k} 次"


@dataclass
class Item:
    """One thing the owner should know about, with everything measured that belongs to it."""

    id: str
    layer: int
    topic: Topic
    k: int
    n: int
    control_k: int
    control_n: int
    reason: str = ""
    behaviour: bool = False
    detail: str = ""
    evidence: list[dict[str, Any]] = field(default_factory=list)
    places: list[str] = field(default_factory=list)

    def as_dict(self) -> dict[str, Any]:
        return {"id": self.id, "layer": self.layer, "title": self.topic.title, "meaning": self.topic.meaning,
                "advice": self.topic.advice, "k": self.k, "n": self.n, "interval": wilson(self.k, self.n),
                "control_k": self.control_k, "control_n": self.control_n,
                "control_interval": wilson(self.control_k, self.control_n), "reason": self.reason,
                "behaviour": self.behaviour, "detail": self.detail, "places": self.places, "evidence": self.evidence}


def expected_parts(session: Session) -> set[str]:
    """Parts of the device this arm is configured to change. An arm that says it leaves a part alone must match there."""
    if session.tool != "waymark" or session.config.get("persona", True) is False:
        return set()
    return set(DEVICE) - ({"gpu"} if session.config.get("gpu") == "host" else set())


def major(session: Session, names: SignalMap) -> int | None:
    view = SignalView(session.fingerprints, names)
    return fingerprint.chrome_major(view.get("http", "user_agent") or view.get("js", "user_agent"))


def conditions(control: list[Session], arm: list[Session]) -> list[str]:
    """What makes the two groups incomparable, apart from the thing under test."""
    problems = []

    def differs(text, get):
        a, b = {get(s) for s in control}, {get(s) for s in arm}
        if a != b:
            problems.append(f"{text}（对照：{'、'.join(sorted(map(str, a)))}；本组：{'、'.join(sorted(map(str, b)))}）")

    differs("两组不是同一轮，题目不同", lambda s: s.run_id)
    differs("两组设备类型不同", lambda s: s.device_class)
    if all(s.config.get("machine_id") for s in control + arm):
        differs("两组不在同一台电脑上", lambda s: s.config["machine_id"])
    for label, group in (("对照", control), ("本组", arm)):
        kinds = {json.dumps(s.factors, sort_keys=True, ensure_ascii=False) for s in group}
        if len(kinds) > 1:
            problems.append(f"{label}里混了 {len(kinds)} 种版本或配置")
    return problems


def _place_of(d: Difference) -> str:
    """Where it shows, in plain words; nothing for what belongs to the connection or to the whole visit."""
    if d.source in ("event", "tls") or PLACELESS.match(d.name) or d.subject.startswith(":"):
        return ""
    return place(d.context, d.where)


def _evidence(d: Difference) -> dict[str, Any]:
    return {**d.as_dict(), "place": _place_of(d), "reading": d.full_name}


def _detail(topic: Topic, d: Difference) -> str:
    if d.kind == "order":
        return f"普通 Chrome：{d.control_value}。本组：{d.arm_value}"
    if d.kind == "member":
        return f"普通 Chrome：{'没有' if d.control_value == MISSING else '有'} `{d.subject}`。本组：" \
               f"{'没有' if d.arm_value == MISSING else '有'}"
    return f"普通 Chrome：`{d.control_value}`。本组：`{d.arm_value}`"


def _join_headers(items: dict[str, Item]) -> None:
    """Several headers out of place in the very same requests have one cause: one finding."""
    alike: dict[tuple, list[Item]] = defaultdict(list)
    for item in items.values():
        if item.id.startswith("header_order:"):
            alike[(item.layer, item.reason, tuple(sorted(item.places)))].append(item)
    for group in alike.values():
        if len(group) < 2:
            continue
        first, names = group[0], [i.id.split(":", 1)[1] for i in group]
        for item in group:
            del items[item.id]
        first.id = "header_order:" + "+".join(sorted(names))
        first.topic = first.topic._replace(id=first.id, title=f"请求里{'、'.join(f'`{n}`' for n in names[:5])}"
                                           f"{f' 等 {len(names)} 行' if len(names) > 5 else ' 这几行'}的位置和普通 Chrome 不同")
        first.detail = "；".join(f"`{n}` {i.detail}" for n, i in zip(names, group))
        first.evidence = [e for i in group for e in i.evidence]
        items[first.id] = first


def analyse_arm(name: str, control: list[Session], arm: list[Session], names: SignalMap, minimum: int) -> dict[str, Any]:
    visits_c, visits_a = [read_visit(s) for s in control], [read_visit(s) for s in arm]
    compared = Comparison(visits_c, visits_a, minimum)
    versions = [sorted({m for m in (major(s, names) for s in group) if m}) for group in (control, arm)]
    versions_differ = bool(versions[0] and versions[1] and versions[0] != versions[1])
    parts = set.intersection(*(expected_parts(s) for s in arm))
    classify(compared.differences, parts, versions_differ)
    dirty = conditions(control, arm)

    features = [[{**fingerprint.extract(s, names), **behavior.extract(s)} for s in group] for group in (control, arm)]
    items: dict[str, Item] = {}
    unchecked = []

    # Layer 1: rules.
    for rule in rules.RULES:
        fired = [[o for o in (rule.fires(f.get(rule.feature)) for f in group) if o is not None] for group in features]
        (kc, nc), (ka, na) = ((sum(f), len(f)) for f in fired)
        if na == 0:
            unchecked.append(rule.text)
        if ka == 0:
            continue
        item = Item(rule.name, 1, rule_topic(rule.name, rule.text), ka, na, kc, nc, detail=f"规则：{rule.text}",
                    behaviour=not rule.name.startswith("fp_"))
        if nc == 0:
            item.layer, item.reason = 3, "one_sided"
        elif kc:
            item.layer, item.reason = 3, "control"
        elif min(na, nc) < minimum:
            item.layer, item.reason = 3, "few"
        elif not apart(ka, na, kc, nc):
            item.layer, item.reason = 3, "unstable"
        items[rule.name] = item
    spoken = {t: r for r, i in items.items() if i.layer == 1 for t in RULE_TOPICS.get(r, ())}

    def put(topic: Topic, layer: int, reason: str, k, n, kc, nc, detail, evidence, where="", behaviour=False):
        owner = spoken.get(topic.id)
        if owner:
            items[owner].evidence.append(evidence)
            if where and where not in items[owner].places:
                items[owner].places.append(where)
            return
        old = items.get(topic.id)
        if old and old.layer <= layer and not (old.layer == layer and n > old.n):
            old.evidence.append(evidence)
        else:
            new = Item(topic.id, layer, topic, k, n, kc, nc, reason, behaviour, detail, [evidence])
            if old:
                new.evidence += old.evidence
                new.places = old.places if old.layer == layer else []
            items[topic.id] = old = new
        # A place belongs to the finding only if the finding is as firm there.
        if where and items[topic.id].layer == layer and where not in items[topic.id].places:
            items[topic.id].places.append(where)

    # Layer 2: anything stable that no rule knows. The reading that says most about a topic goes first and leads it.
    set_aside: dict[str, set[str]] = defaultdict(set)
    for d in sorted(compared.differences, key=lambda d: d.name not in LEADING):
        if d.group in ("device", "ambient", "version"):
            set_aside[d.group].add(d.full_name)
            continue
        reason = "control_tell" if control_tells(d.full_name, d.control_value, d.arm_value) else \
            "engine" if d.group == "engine" else "dirty" if dirty and d.status == "stable" else \
            "" if d.status == "stable" else d.status
        topic = topic_of(d.name, d.path, d.kind, d.subject)
        put(topic, 3 if reason else 2, reason, d.k, d.n, d.control_k, d.control_n, _detail(topic, d), _evidence(d),
            _place_of(d))
    for feature in features[0][0]:
        if feature.startswith("fp_"):
            continue
        c, a = ([f[feature] for f in group if f.get(feature) is not None] for group in features)
        if not c or not a:
            continue
        whole = separation(c, a)
        found = whole or but_for_a_few(c, a)
        if not found:
            continue
        above = bool(np.median(a) > np.median(c))
        k, kc = beyond(a, found["threshold"], above), beyond(c, found["threshold"], above)
        reason = "few" if min(len(a), len(c)) < minimum else "unstable" if not whole else "close" if not found["clear"] else "dirty" if dirty else ""
        text = (f"{FEATURE_TEXT.get(feature, feature)}：普通 Chrome 约 {amount(feature, float(np.median(c)))}"
                f"（{amount(feature, min(c))} 到 {amount(feature, max(c))}），"
                f"本组约 {amount(feature, float(np.median(a)))}（{amount(feature, min(a))} 到 {amount(feature, max(a))}）")
        put(behaviour_topic(feature), 3 if reason else 2, reason, k, len(a), kc, len(c), text,
            {"reading": feature, "kind": "range", "control_value": float(np.median(c)), "arm_value": float(np.median(a)),
             "control_all": c, "arm_all": a, "k": k, "n": len(a), "control_k": kc, "control_n": len(c), "text": text,
             "status": reason or "stable"}, behaviour=True)

    _join_headers(items)
    volatile = {n for n in compared.volatile if not any(n == d.name for d in compared.differences)}
    return {
        "arm": name, "visits": len(arm), "control_visits": len(control), "dirty": dirty,
        "versions": {"control": versions[0], "arm": versions[1], "differ": versions_differ},
        "items": sorted(items.values(), key=lambda i: (i.layer, i.behaviour, -i.k / max(i.n, 1), i.id)),
        "network": network(visits_c, visits_a, compared, minimum), "unchecked_rules": unchecked,
        "set_aside": {**{k: sorted(v) for k, v in set_aside.items()}, "volatile": sorted(volatile)},
        "expected_parts": sorted(parts), "persona_assumed": any("persona" not in s.config for s in arm) and bool(parts),
        "same": compared.same, "with_events": [sum(bool(s.events) for s in group) for group in (control, arm)],
    }


def network(control, arm, compared: Comparison, minimum: int) -> list[dict[str, Any]]:
    """The state of every network fingerprint. Not collected is a state of its own, never 'the same'."""
    def count(visits, name):
        return sum(any(key[1] == name for key in visit) for visit in visits)
    rows = []
    for name, label in NETWORK + [e for e in EDGE if count(control, e[0]) or count(arm, e[0])]:
        nc, na = count(control, name), count(arm, name)
        found = [d for d in compared.differences if d.name == name and d.status != "one_sided"]
        if not nc and not na:
            state = "missing"
        elif not nc or not na:
            state = "one_sided"
        elif min(nc, na) < minimum:
            state = "few_different" if found else "few_same"
        elif any(d.status == "stable" for d in found):
            state = "different"
        elif found:
            state = "unstable"
        elif name in compared.volatile:
            state = "volatile"
        else:
            state = "same"
        rows.append({"name": name, "label": label, "state": state, "control_n": nc, "arm_n": na,
                     "control_visits": len(control), "arm_visits": len(arm)})
    return rows


NETWORK_STATE = {
    "missing": "**没采到**，不能当作一致", "one_sided": "**只有一组采到**，没法比", "few_different": "看到不同，但次数不够",
    "few_same": "看到的都一样，但次数不够", "different": "**不同**", "unstable": "有时不同", "volatile": "每次都变，不能用来比",
    "same": "一样",
}


def analyse(data: Dataset, control: str | None = None, minimum: int = MIN_VISITS) -> dict[str, Any]:
    groups: dict[str, list[Session]] = defaultdict(list)
    for session in data.sessions:
        groups[arm_of(session)].append(session)
    if control is None:
        found = sorted({arm_of(s) for s in data.sessions if s.is_agent and s.tool == "plain-chrome-cdp"})
        if len(found) != 1:
            raise ContractError(f"cannot tell which arm is the control; use --control with one of {sorted(groups)}")
        control = found[0]
    if control not in groups:
        raise ContractError(f"no visits of the control arm {control!r}; the data has {sorted(groups)}")
    names = SignalMap()
    people = [n for n, g in groups.items() if n != control and not all(s.is_agent for s in g)]
    arms = [analyse_arm(n, groups[control], groups[n], names, minimum)
            for n in sorted(groups) if n != control and n not in people]
    return {"control": control, "control_is_chrome": all(s.tool.startswith("plain-chrome") for s in groups[control]),
            "control_visits": len(groups[control]), "minimum": minimum, "synthetic": data.synthetic,
            "quality": data.quality, "people": {n: len(groups[n]) for n in people}, "arms": arms}


# ---- writing ----

def _joined(names: list[str], limit: int = 40) -> str:
    shown = "、".join(f"`{cell(n)}`" for n in names[:limit])
    return shown + (f" 等 {len(names)} 项" if len(names) > limit else "")


def _merge(r: dict[str, Any], layer: int) -> list[tuple[Item, list[tuple[str, Item]]]]:
    """The same finding in several arms is one entry for the reader."""
    found: dict[str, list[tuple[str, Item]]] = defaultdict(list)
    for arm in r["arms"]:
        for item in arm["items"]:
            if item.layer == layer:
                found[item.id].append((arm["arm"], item))
    order = sorted(found.values(), key=lambda v: (v[0][1].behaviour, -len(v), v[0][1].id))
    return [(v[0][1], v) for v in order]


def _where(item: Item) -> str:
    return f"出现在{'、'.join(item.places[:4])}{' 等处' if len(item.places) > 4 else ''}。" if item.places else ""


def _opening(r: dict[str, Any]) -> list[str]:
    n, minimum = r["control_visits"], r["minimum"]
    out = ["## 先说结论", ""]
    leaks = _merge(r, 1) + _merge(r, 2)
    leaks.sort(key=lambda v: (v[0].behaviour, v[0].layer))
    short = [a for a in r["arms"] if min(a["visits"], n) < minimum]
    if not r["arms"]:
        return out + ["这一轮只有对照组，没有可以比的对象。", ""]
    for a in r["arms"]:
        sure = [i for i in a["items"] if i.layer < 3]
        hands = sum(i.behaviour for i in sure)
        open_ = sum(i.layer == 3 for i in a["items"])
        if a in short:
            line = f"**{a['arm']}：次数太少，不下结论。** 本组 {a['visits']} 次，对照 {n} 次，每组至少要 {minimum} 次。目前有 {open_} 处苗头，列在第三层。"
        elif a["dirty"] and not sure:
            line = f"**{a['arm']}：对照不干净，不下结论。** 有 {open_} 处不同列在第三层。"
        elif sure:
            line = f"**{a['arm']}：露馅 {len(sure)} 处。**" + (f" 其中 {hands} 处是操作方式的差别。" if hands else "") \
                + (f" 另有 {open_} 处还不能确定。" if open_ else "")
        else:
            line = f"**{a['arm']}：这一轮没有发现稳定的不同。**" + (f" 有 {open_} 处还不能确定。" if open_ else "") + " 没采到的项目不算在内。"
        out.append(f"- {line}")
    out.append("")
    for number, (item, arms) in enumerate(leaks, 1):
        counts = "；".join(f"{name} {times(i.k, i.n)}" for name, i in arms)
        text = [f"{number}. **{item.topic.title}：** {item.topic.meaning}{_where(item)}"]
        if item.behaviour and item.detail and not item.detail.startswith("规则"):
            text.append(f"   {item.detail}。")
        text += [f"   {counts}，普通 Chrome {times(item.control_k, item.control_n)}。", f"   建议：{item.topic.advice}"]
        out += ["  \n".join(text), ""]
    if leaks and any(i.behaviour for i, _ in leaks):
        out += ["对照是脚本操作的 Chrome，所以操作方式的差别只说明和这套脚本不同，不说明像不像真人。", ""]
    if leaks:
        item = min((i for _, arms in leaks for _, i in arms), key=lambda i: i.n)
        out += [f"次数还不多：{times(item.k, item.n)}，只能说真实比例在 {wilson(item.k, item.n)[0] * 100:.0f}% 以上。"
                "每一处的范围写在后面的明细里。", ""]
    missing, half = _uncollected(r)
    if missing:
        out += [f"**没采到：** {'、'.join(missing)}。这些不能当作和普通 Chrome 一样。", ""]
    if half:
        out += [f"**只有一组采到，没法比：** {'、'.join(half)}。", ""]
    for a in r["arms"]:
        if a["versions"]["differ"]:
            v = a["versions"]
            out += [f"**注意：** {a['arm']} 用的 Chromium 是 {'、'.join(map(str, v['arm']))}，对照是 {'、'.join(map(str, v['control']))}。"
                    "换成同一个版本再比，结果才干净。", ""]
    if leaks and not short:
        out += [f"改完以后，两组各再跑至少 {minimum} 次，看这几处是不是消失了。", ""]
    if short:
        out += [f"下一轮每组跑 {minimum + 1} 次以上，就能下结论。", ""]
    return out


def _uncollected(r: dict[str, Any]) -> tuple[list[str], list[str]]:
    """What no arm or only one side has: (nobody, one side)."""
    states: dict[str, set[str]] = defaultdict(set)
    for a in r["arms"]:
        for row in a["network"]:
            states[row["name"]].add(row["state"])
    labels = {"tls.ja4": "加密握手指纹（JA4）", "http2.settings": "HTTP/2 开场设置（SETTINGS）", "http2.pseudo_header_order": "HTTP/2 伪头顺序"}
    missing = [labels[n] for n in RAW_NETWORK if states[n] == {"missing"}]
    half = [labels[n] for n in RAW_NETWORK if states[n] != {"missing"} and states[n] & {"missing", "one_sided"}]
    if r["arms"]:
        counts = [a["with_events"] for a in r["arms"]]
        if not any(map(any, counts)):
            missing.append("鼠标键盘的操作记录")
        elif not all(map(all, counts)):
            half.append("鼠标键盘的操作记录")
    return missing, half


def _layer(r: dict[str, Any], layer: int) -> list[str]:
    out = []
    for item, arms in _merge(r, layer):
        out += [f"### {item.topic.title}", ""]
        for name, i in arms:
            out.append(f"- **{name}：** {ratio(i.k, i.n)}；对照 {ratio(i.control_k, i.control_n)}")
        out.append(f"- **具体：** {item.detail}")
        if item.places:
            out.append(f"- **位置：** {'、'.join(item.places)}")
        lines = [_line(e) for e in item.evidence if e.get("status") == "stable"]
        lines = [text for text in dict.fromkeys(lines) if text]
        out += [f"- **原始记录：** {lines[0]}"] if len(lines) == 1 else \
            ["- **原始记录：**", *(f"  - {t}" for t in lines[:8]), *([f"  - 另有 {len(lines) - 8} 条，见 leaks.json"] if len(lines) > 8 else [])] if lines else []
        out.append("")
    return out or ["没有。", ""]


def _line(e: dict[str, Any]) -> str:
    if "text" in e:
        return e["text"]
    value = lambda v: v if e["kind"] == "order" else f"`{str(v).replace('`', chr(39))}`"  # noqa: E731
    subject = f" 的 `{e['subject']}`" if e["kind"] in ("order", "member") else ""
    where = f"（{e['place']}）" if e["place"] else ""
    return f"`{e['reading']}`{subject}{where}：对照 {value(e['control_value'])}，本组 {value(e['arm_value'])}"


def _unsettled(r: dict[str, Any]) -> list[str]:
    by_reason: dict[str, list[str]] = defaultdict(list)
    for item, arms in _merge(r, 3):
        for reason in dict.fromkeys(i.reason for _, i in arms):
            mine = [(n, i) for n, i in arms if i.reason == reason]
            counts = "；".join(f"{n} {ratio(i.k, i.n)}，对照 {ratio(i.control_k, i.control_n)}" for n, i in mine)
            what = mine[0][1]
            detail = f" {what.detail}。" if what.detail and not what.detail.startswith("规则") else ""
            by_reason[reason].append(f"- **{item.topic.title}：** {counts}。{detail}{_where(what)}")
    out = []
    for a in r["arms"]:
        for problem in a["dirty"]:
            out.append(f"- **{a['arm']} 的对照不干净：** {problem}")
    out += [""] if out else []
    for reason, title in REASONS.items():
        if by_reason[reason]:
            lines = by_reason[reason]
            out += [f"### {title}", "", *lines[:30], *([f"- 另有 {len(lines) - 30} 处，见 leaks.json"] if len(lines) > 30 else []), ""]
    return out or ["没有。", ""]


def render(r: dict[str, Any], title: str = "") -> str:
    out = [f"# 靶场结果{'：' + title if title else ''}", ""]
    if r["synthetic"]:
        out += ["> **这是样例数据，不是真实测试结果，只用来检查程序。**", ""]
    out += _opening(r)
    out += ["---", "", "下面是给技术人员的明细。每个比例后面的括号是 95% 置信区间。", "",
            "## 第一层：规则判出的", "", "已经写成规则，而且对照一次都没有触发。", "", *_layer(r, 1),
            "## 第二层：稳定不同，但还没有规则", "", "对照每次都是一个样，本组每次都是另一个样。确认原因后可以补成规则。", "", *_layer(r, 2),
            "## 第三层：还不能下结论", "", *_unsettled(r)]
    out += ["## 网络层指纹（TLS 与 HTTP/2）", ""]
    for a in r["arms"]:
        out += [f"### {a['arm']}", "", "| 项目 | 结果 | 采到的次数 |", "|---|---|---|"]
        out += [f"| {row['label']} `{row['name']}` | {NETWORK_STATE[row['state']]} | 对照 {row['control_n']}/{row['control_visits']}，"
                f"本组 {row['arm_n']}/{row['arm_visits']} |" for row in a["network"]]
        out.append("")
        if all(row["state"] == "missing" for row in a["network"] if row["name"] in RAW_NETWORK):
            behind = any(row["name"].startswith("tls.edge.") for row in a["network"])
            out += ["原始握手和 HTTP/2 开场都没有采到" + ("，因为网站前面有 nginx 先解密。" if behind else "。")
                    + "要采到，需要让采集端自己接收加密连接。", ""]
    out += ["## 没有算进来的不同", ""]
    for a in r["arms"]:
        s = a["set_aside"]
        out += [f"### {a['arm']}", ""]
        if a["expected_parts"]:
            parts = "、".join(PART_TEXT[p] for p in a["expected_parts"])
            out.append(f"- **设备设置，本来就该不同（{parts}）：** {_joined(s.get('device', [])) or '没有不同'}。"
                       "只是归开，没有判定改得对不对。" + ("这组没写明是否改了设备，按 Waymark 默认会改处理。" if a["persona_assumed"] else ""))
        else:
            out.append("- **设备设置：** 这组没有声明会改设备，所以设备上的不同都算露馅。")
        out.append(f"- **窗口、网络、时间，随当时情况变：** {_joined(s.get('ambient', [])) or '没有不同'}")
        out.append(f"- **每次都变，两组都是：** {_joined(s['volatile']) or '没有'}")
        if s.get("version"):
            out.append(f"- **只是版本号不同：** {_joined(s['version'])}")
        if a["unchecked_rules"]:
            out.append(f"- **没有数据、所以没检查的规则：** {'；'.join(a['unchecked_rules'])}")
        out.append("")
    q = r["quality"]
    out += ["## 怎么得出的", "",
            f"- 每次访问算一次。每组不到 {r['minimum']} 次就不下结论：3 次对 3 次时，“全是”和“全不是”的置信区间还会重叠。",
            "- 数字类的项目要求两组完全分开，中间的空档不小于各组自己的波动，并且中位数相差两成以上。",
            "- 同一项按请求类型和执行环境分开比，网页本身、内嵌页面、后台线程互不混在一起。",
            f"- 数据：{q['sessions']} 次访问；不合格的行 {q['rejected_rows'] or '没有'}；没有指纹的访问 {q['sessions_without_fingerprints']} 次，"
            f"没有操作记录的 {q['sessions_without_events']} 次。"]
    if r["people"]:
        out.append(f"- 这批数据里有真人（{'、'.join(f'{n} {k} 次' for n, k in r['people'].items())}），本报告没有拿来比。")
    text = "\n".join(out) + "\n"
    # The wording is made for the usual control. With another one it must not claim to be Chrome.
    return text if r["control_is_chrome"] else text.replace("普通 Chrome", f"对照组 {r['control']}")


def to_json(r: dict[str, Any]) -> dict[str, Any]:
    return {**r, "arms": [{**a, "items": [i.as_dict() for i in a["items"]]} for a in r["arms"]]}


def tells(r: dict[str, Any]) -> dict[str, dict[str, int]]:
    """arm -> finding -> visits, for a later round to compare with. Only what the report calls a leak."""
    return {a["arm"]: {i.id.removeprefix("fp_"): i.k for i in a["items"] if i.layer < 3} for a in r["arms"]}


def _load(folder: Path) -> Dataset:
    return load_dataset(*(folder / f"{n}.jsonl" for n in ("sessions", "fingerprints", "events")))


def compare(folder: str | Path, control: str | None = None) -> tuple[str, dict]:
    """Takes the place of compare() in loop.py: the report as text, and the findings by arm."""
    folder = Path(folder)
    result = analyse(_load(folder), control)
    return render(result, folder.name), tells(result)


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(prog="range_analyzer round", description="Compare the arms of one round with its control.")
    p.add_argument("folder", type=Path, help="folder with sessions.jsonl, fingerprints.jsonl and events.jsonl")
    p.add_argument("--control", help="name of the control arm; default: the only plain-chrome-cdp arm")
    p.add_argument("--out", type=Path, help="where to write leaks.md and leaks.json; default: the same folder")
    p.add_argument("--min-visits", type=int, default=MIN_VISITS, help=f"visits a group needs for a conclusion, at least {MIN_VISITS}")
    o = p.parse_args(argv)
    if o.min_visits < MIN_VISITS:
        print(f"error: --min-visits cannot be below {MIN_VISITS}: the intervals would overlap or barely miss", file=sys.stderr)
        return 2
    try:
        result = analyse(_load(o.folder), o.control, o.min_visits)
    except (ContractError, OSError) as error:
        print(f"error: {error}", file=sys.stderr)
        return 2
    out = o.out or o.folder
    out.mkdir(parents=True, exist_ok=True)
    (out / "leaks.md").write_text(render(result, o.folder.resolve().name), encoding="utf-8")
    (out / "leaks.json").write_text(json.dumps(to_json(result), ensure_ascii=False, indent=1), encoding="utf-8")
    print(json.dumps(tells(result), ensure_ascii=False), out / "leaks.md")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
