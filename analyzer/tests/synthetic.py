"""Synthetic fixtures for unit tests ONLY.

The "agents" here are caricatures drawn so that the code has something to find.
Any number computed from them says nothing about real people or real agents.
Every session is marked synthetic, and the report prints that on top.
"""

from __future__ import annotations

import json
import math
import random
from pathlib import Path

UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36")


class Recorder:
    def __init__(self, session_id: str):
        self.session_id, self.rows, self.seq, self.t = session_id, [], 0, 0.0

    def add(self, kind, dt=0.0, trusted=True, page="/form", task="t1", **data):
        self.t += dt
        self.rows.append({"session_id": self.session_id, "task_id": task, "page": page,
                          "seq": self.seq, "t_ms": round(self.t, 2), "type": kind,
                          "trusted": trusted, "data": data})
        self.seq += 1


def human_move(rec, rng, start, end):
    steps = rng.randint(18, 40)
    bend = rng.uniform(-0.15, 0.15) * math.dist(start, end)
    for i in range(1, steps + 1):
        p = i / steps
        ease = 10 * p**3 - 15 * p**4 + 6 * p**5
        wobble = math.sin(math.pi * p) * bend + rng.gauss(0, 0.8)
        x = start[0] + (end[0] - start[0]) * ease + wobble
        y = start[1] + (end[1] - start[1]) * ease + wobble
        if i == steps:
            x, y = end
        rec.add("mousemove", max(4, rng.gauss(14, 4)), x=round(x), y=round(y),
                movementX=3, movementY=2, pointerType="mouse",
                coalesced=rng.choice([1, 2, 3]))


def human_session(rec, rng):
    position = (rng.randint(50, 900), rng.randint(50, 600))
    for _ in range(6):
        target = (rng.randint(50, 900), rng.randint(50, 600))
        human_move(rec, rng, position, target)
        position = target
        rec.add("mousedown", rng.uniform(40, 160), x=target[0], y=target[1])
        rec.add("mouseup", rng.uniform(60, 130), x=target[0], y=target[1])
        rec.add("focus", 2)
        rec.t += rng.uniform(300, 900)
        for _ in range(rng.randint(5, 10)):
            rec.add("keydown", rng.lognormvariate(4.7, 0.4), key_class="letter")
            rec.add("input", 1, inputType="insertText")
            rec.add("keyup", rng.uniform(60, 130), key_class="letter")
        for _ in range(3):
            rec.add("wheel", rng.uniform(20, 90), deltaY=rng.choice([100, 120, 53]))
            rec.add("scroll", 8)


def agent_session(rec, rng, humanised=False):
    position = (0, 0)
    for _ in range(6):
        target = (rng.randint(50, 900) + 0.5, rng.randint(50, 600) + 0.5)
        rec.t += rng.uniform(1500, 6000)
        if humanised:
            human_move(rec, rng, position, target)
        else:
            rec.add("mousemove", 1, x=target[0], y=target[1], movementX=0, movementY=0,
                    coalesced=1)
        position = target
        rec.add("mousedown", 1, x=target[0], y=target[1])
        rec.add("mouseup", 1, x=target[0], y=target[1])
        rec.add("focus", 1)
        for _ in range(8):
            rec.add("keydown", 10, key_class="letter")
            rec.add("input", 0.5, inputType="insertText")
            rec.add("keyup", 1, key_class="letter")
        rec.add("scroll", 700)


def fingerprints(session_id, webdriver, machine):
    def row(source, name, value, context="main"):
        return {"session_id": session_id, "source": source, "category": "nav", "name": name,
                "value": value, "context": context, "t_ms": 1}
    return [
        row("http", "user-agent", UA),
        row("http", "sec-ch-ua", '"Chromium";v="140", "Google Chrome";v="140"'),
        row("http", "sec-ch-ua-platform", '"Windows"'),
        row("http", "accept-language", "zh-CN,zh;q=0.9"),
        row("tls", "ja4", "t13d-example"),
        row("js", "navigator.userAgent", UA), row("js", "navigator.userAgent", UA, "worker"),
        row("js", "navigator.platform", "Win32"), row("js", "navigator.language", "zh-CN"),
        row("js", "navigator.webdriver", webdriver),
        row("js", "navigator.hardwareConcurrency", machine),
        row("js", "navigator.hardwareConcurrency", machine, "worker"),
    ]


def build(directory: Path, humans=24, per_human=3, agent_runs=12, seed=7) -> dict[str, Path]:
    rng = random.Random(seed)
    sessions, prints, events = [], [], []

    def emit(sid, run, person, actor, webdriver, fill):
        rec = Recorder(sid)
        fill(rec, rng)
        sessions.append({"session_id": sid, "run_id": run, "participant_id": person,
                         "started_at": f"2026-12-01T{rng.randint(9, 17):02d}:00:00Z",
                         "consent_version": "v1", "actor": actor, "device_class": "desktop"})
        prints.extend(fingerprints(sid, webdriver, rng.choice([4, 8, 12, 16])))
        events.extend(rec.rows)

    for p in range(humans):
        for r in range(per_human):
            emit(f"h{p}-{r}", f"synthetic-h{p}-{r}", f"p{p}",
                 {"type": "human", "tool": "plain-chrome", "tool_version": "1",
                  "config": {"synthetic": True}}, False, human_session)
    for name, tool, config, webdriver, humanised in (
            ("cdp", "plain-chrome-cdp", {}, True, False),
            ("wma", "waymark", {"pointer": "direct"}, False, False),
            ("wmb", "waymark", {"pointer": "curve"}, False, True)):
        for r in range(agent_runs):
            emit(f"{name}-{r}", f"synthetic-{name}-{r}", None,
                 {"type": "agent", "tool": tool, "tool_version": "1",
                  "config": {"synthetic": True, **config}}, webdriver,
                 lambda rec, g, h=humanised: agent_session(rec, g, h))

    paths = {}
    for name, rows in (("sessions", sessions), ("fingerprints", prints), ("events", events)):
        paths[name] = directory / f"{name}.jsonl"
        paths[name].write_text("".join(json.dumps(r, ensure_ascii=False) + "\n" for r in rows),
                               encoding="utf-8")
    return paths
