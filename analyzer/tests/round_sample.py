"""SAMPLE data in the arena's export format, made up for the tests. Not a measurement of any browser.

Every visit is marked `synthetic`, so the report says on top that it is sample data. The built-in differences copy the
shape of what the first round missed: the place of `user-agent` in worker requests only, and the length of a drag.
"""

from __future__ import annotations

import json
import random
from pathlib import Path

UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/{v}.0.0.0 Safari/537.36"
FETCH = ["sec-ch-ua-platform", "user-agent", "sec-ch-ua", "sec-ch-ua-mobile", "accept", "sec-fetch-site",
         "sec-fetch-mode", "sec-fetch-dest", "referer", "accept-encoding", "accept-language", "cookie"]
MOVED = [*[h for h in FETCH if h != "user-agent"], "user-agent"]


class Visit:
    def __init__(self, sid, rng):
        self.sid, self.rng, self.prints, self.events, self.t = sid, rng, [], [], 0.0

    def row(self, source, name, value, context="main", **more):
        self.prints.append({"session_id": self.sid, "source": source, "category": "other", "name": name, "value": value,
                            "context": context, "t_ms": 1, **more})

    def request(self, order, request, context="main", version=140):
        self.row("http", "headers.order", order, context, request=request)
        self.row("http", "headers.user-agent", UA.format(v=version), context, request=request)

    def event(self, kind, dt, **data):
        self.t += dt
        self.events.append({"session_id": self.sid, "task_id": "t_drag", "page": "/tasks/drag", "seq": len(self.events) + 1,
                            "t_ms": round(self.t, 2), "type": kind, "trusted": True, "data": data})

    def drag(self, total, steps=20):
        self.event("mousemove", 300, x=100, y=100, coalesced=1)
        self.event("mousedown", 60, x=100, y=100, button=0)
        for i in range(1, steps + 1):
            self.event("mousemove", total / (steps + 1), x=100 + i * 15, y=100 + (i % 3), coalesced=1)
        self.event("mouseup", total / (steps + 1), x=100 + steps * 15, y=100, button=0)

    def click(self):
        self.event("mousemove", 200, x=50, y=50, coalesced=1)
        self.event("mousedown", 40, x=50, y=50, button=0)
        self.event("mouseup", 45 + self.rng.random() * 4, x=50, y=50, button=0)


def visit(sid, rng, *, waymark=False, persona=False, version=140, network=False):
    v = Visit(sid, rng)
    v.request(FETCH, "GET document/navigate", version=version)
    # The page and the worker make the same kind of request; only the worker's differs.
    v.request(FETCH, "GET empty/cors", version=version)
    v.request(MOVED if waymark else FETCH, "GET empty/cors", "worker", version=version)
    v.row("js", "navigator.userAgent", UA.format(v=version), realm="page")
    v.row("js", "navigator.webdriver", True, realm="page")  # both sides, as in the arena's own test log
    for context, realm in (("main", "page"), ("worker", "dedicated-worker")):
        v.row("js", "navigator.hardwareConcurrency", 8 if persona else 16, context, realm=realm)
        v.row("js", "webgl.offscreen", {"unmasked_renderer": "ANGLE (Card B)" if persona else "ANGLE (Card A)",
                                        "MAX_TEXTURE_SIZE": 16384}, context, realm=realm)
        v.row("js", "canvas.offscreen_hash", "c0ffee", context, realm=realm)
        v.row("js", "js.clock_step_ms", round(rng.random(), 3), context, realm=realm)
    v.row("js", "navigator.connection", {"rtt": rng.randrange(50, 300), "downlink": rng.random() * 10}, realm="page")
    v.row("js", "sample.nonce", f"{rng.getrandbits(64):016x}", realm="page")
    v.row("js", "lies.findings", {}, realm="page")
    v.row("tls", "tls.edge.ciphers", ["TLS_AES_128_GCM_SHA256", "TLS_AES_256_GCM_SHA384"], connection=sid)
    if network:
        v.row("tls", "tls.ja4", "t13d1516h2_aaaaaaaaaaaa_bbbbbbbbbbbb", connection=sid)
        v.row("http", "http2.settings", [[1, 65536], [2, 0], [4, 6291456]], connection=sid)
        v.row("http", "http2.pseudo_header_order", [":method", ":authority", ":scheme", ":path"], connection=sid)
    for _ in range(3):
        v.click()
        v.drag((4852 if waymark else 719) + rng.uniform(-40, 40))
    return v


def build(folder: Path, reps=6, seed=5, change=None) -> Path:
    """Three arms in turn. `change(arm, visit, session)` may alter a visit before it is written."""
    rng, rows = random.Random(seed), {"sessions": [], "fingerprints": [], "events": []}
    arms = (("chrome", "plain-chrome-cdp", {}), ("waymark", "waymark", {"persona": True}),
            ("waymark-no-persona", "waymark", {"persona": False}))
    for rep in range(reps):
        for arm, tool, config in arms:
            sid = f"s_{arm}_{rep}"
            v = visit(sid, rng, waymark=tool == "waymark", persona=config.get("persona", False))
            session = {"session_id": sid, "run_id": "r_sample", "participant_id": f"p_{sid}", "started_at": "2026-12-24T00:00:00.000Z",
                       "consent_version": "1", "device_class": "desktop", "network_note": "",
                       "actor": {"type": "agent", "tool": tool, "tool_version": "sample",
                                 "config": {**config, "arm": arm, "machine_id": "m_sample", "synthetic": True}}}
            if change:
                change(arm, v, session)
            rows["sessions"].append(session)
            rows["fingerprints"] += v.prints
            rows["events"] += v.events
    folder.mkdir(parents=True, exist_ok=True)
    for name, items in rows.items():
        (folder / f"{name}.jsonl").write_text("".join(json.dumps(r, ensure_ascii=False) + "\n" for r in items), encoding="utf-8")
    return folder
