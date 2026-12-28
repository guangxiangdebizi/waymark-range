"""One round of the range, start to end: invites, every arm plays the same tasks in turn, export, comparison, report.

    python loop.py --arms arms/pair.json --run r_demo --reps 1 --release /path/to/built/waymark

An arm is one way of visiting the site:

    {"name": "chrome", "tool": "plain-chrome-cdp"}                      an ordinary Chrome moved by a script: the control
    {"name": "waymark", "tool": "waymark", "settings": {...}}           settings of a Waymark profile
    {"name": "x", "from": "waymark", "change": {"profile.device.gpu": "host"}}     as "waymark", with exactly one thing changed

`change` holds one key: "profile.<setting>" (Waymark profile), "waymark.<setting>" (Waymark's own configuration), "device":
"phone", "entry": "direct|proxied", "start": "server|app|away" (Waymark without an app, as the app with its window, or as
the app whose window is on no desktop), or "proxy_env": "NAME", the name of an environment variable that holds the address of a
proxy. The address itself never goes into an arms file, a report or a log.
Other keys: "device", "entry", "proxy_env", "control" (the arm to compare with; without it the script-driven Chrome of the
same device and exit), "config" (labels for the analysis). "tool": "person" opens a normal Chrome, without any debugging
connection, and waits until somebody has done the tasks in it.

Waymark runs in an instance of its own (own port, own empty data folder), started for the round and closed after it; nothing
of an instance in use is touched. The report says what tells an arm from its control. It says nothing about people until
people have played the same run: `loop.py --people-link --run r_x` prints one link for all of them.
"""
from __future__ import annotations

import argparse, collections, ipaddress, json, os, re, shlex, shutil, socket, statistics, subprocess, sys, tarfile, tempfile, time, urllib.parse, urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE / "analyzer"))
sys.dont_write_bytecode = True
from range_analyzer import behavior, fingerprint, rules  # noqa: E402
from range_analyzer import round as plain_round  # noqa: E402
from range_analyzer.schema import ContractError, load_dataset  # noqa: E402
from range_analyzer.signals import SignalMap  # noqa: E402

WINDOWS = os.name == "nt"
CHROME = os.getenv("RANGE_CHROME") or os.getenv("ARENA_CHROME") or shutil.which("google-chrome")
LOCAL = os.getenv("RANGE_LOCAL", "1") == "1"
HOST = os.getenv("RANGE_HOST")
ARENA = Path(os.getenv("RANGE_ARENA", HERE / "arena")).resolve()
OUTPUT = Path(os.getenv("RANGE_OUT", HERE / "out")).resolve()
NODE = os.getenv("RANGE_NODE", "node")
LOOPBACK = os.getenv("RANGE_LOOPBACK", "127.0.0.1")
NEEDED = 20  # independent groups per arm before anything is concluded; the same number as MIN_GROUPS in arena/src/server/config.mjs
# Differ from visit to visit in the same browser; a difference here says nothing.
NOISY = re.compile(r"rtt|downlink|connection|navigation_timing|frame_rhythm|clock_step|storage\.estimate|performance\.memory|timer_clamp|tls\.edge|visualViewport|viewport-width|window\.size|layout\.rects|battery|date_text"
                   r"|tls\.(ja3|ja4_ro|extensions( |$)|timing|hello_|ech_length|resumption|session_id|grease)|quic\.(ja3|initial|frames|transport_parameter_order|hello_length)|stack_depth|sec-purpose|if-none-match"
                   r"|_raw( |$)|\.raw( |$)|port_range|^marks\.")  # whole messages, random parts included; the mark of an earlier visit
# What a device setting is meant to change.
DEVICE = re.compile(r"^(screen\.|navigator\.hardwareConcurrency|navigator\.deviceMemory|webgl|webgpu|headers\.(device-memory|sec-ch-device-memory|sec-ch-dpr|sec-ch-ua-platform-version)|navigator\.userAgentData\.highEntropy|media\.queries|window\.devicePixelRatio)")
# What an exit elsewhere is meant to change.
EXIT = re.compile(r"^(ip\.|tcp\.|webrtc\.candidates)")
# How Waymark is started, and what the app does with its window then (WAYMARK_START_WINDOW, from 0.39).
STARTS = {"server": None, "app": "front", "away": "none"}
SOFTWARE_GPU = re.compile(r"swiftshader|llvmpipe|basic render|software", re.I)


# ---- arms ----
def place(target: dict, dotted: str, value):
    *path, last = dotted.split(".")
    for key in path:
        target = target.setdefault(key, {})
    target[last] = value


def resolve(raw: list[dict]) -> list[dict]:
    """Every arm in full. Stops at an arm that changes more than one thing or asks for what a tool cannot do."""
    done: dict[str, dict] = {}
    for a in raw:
        name = a.get("name")
        if not name or not re.fullmatch(r"[\w-]{1,40}", name) or name in done:
            raise SystemExit(f"arm {name!r}: every arm needs a name of its own (letters, digits, - and _)")
        if "from" in a:
            if a["from"] not in done:
                raise SystemExit(f"arm {name}: \"from\" must name an arm above it")
            change = a.get("change")
            if not isinstance(change, dict) or len(change) != 1:
                raise SystemExit(f"arm {name}: \"change\" must hold exactly one setting, or nobody can say what made the difference")
            more = sorted(set(a) - {"name", "from", "change", "control"})
            if more:
                raise SystemExit(f"arm {name}: besides its one change it also sets {', '.join(more)}")
            arm = json.loads(json.dumps(done[a["from"]]))
            (key, value), = change.items()
            arm.update(name=name, base=a["from"], changed=key, control=a.get("control"))
            if key.startswith("profile."):
                place(arm["settings"], key[8:], value)
            elif key.startswith("waymark."):
                place(arm["waymark"], key[8:], value)
            elif key in ("device", "entry", "start", "proxy_env"):
                arm[key] = value
            else:
                raise SystemExit(f"arm {name}: cannot change {key!r}; use profile.*, waymark.*, device, entry, start or proxy_env")
            # A label for the analysis. The address of a proxy is no label, only that there is one.
            arm["config"][key.split(".", 1)[-1]] = True if key == "proxy_env" else value == "on" if key == "profile.persona" and value in ("on", "off") else value
            if key == "proxy_env":
                arm["config"]["proxy"] = arm["config"].pop("proxy_env")
        else:
            arm = {"name": name, "tool": a.get("tool"), "config": dict(a.get("config", {})), "settings": a.get("settings", {}), "waymark": a.get("waymark", {}),
                   "device": a.get("device", "desktop"), "entry": a.get("entry", "direct"), "start": a.get("start", "server"), "proxy_env": a.get("proxy_env"), "control": a.get("control"), "base": None, "changed": None}
            if arm["proxy_env"]:
                arm["config"].setdefault("proxy", True)
        if arm["tool"] not in ("plain-chrome-cdp", "waymark", "person"):
            raise SystemExit(f"arm {name}: tool must be plain-chrome-cdp, waymark or person")
        if arm["tool"] != "waymark" and (arm["settings"] or arm["waymark"]):
            raise SystemExit(f"arm {name}: profile.* and waymark.* are settings of Waymark")
        if arm["start"] not in STARTS or (arm["tool"] != "waymark" and arm["start"] != "server"):
            raise SystemExit(f"arm {name}: start is a way of starting Waymark: {', '.join(STARTS)}")
        if arm["device"] not in ("desktop", "phone"):
            raise SystemExit(f"arm {name}: device must be desktop or phone")
        if arm["device"] == "phone" and arm["tool"] != "plain-chrome-cdp":
            raise SystemExit(f"arm {name}: only the script-driven Chrome can take the form of a phone; Waymark has no touch, and a person opens the link on a real one")
        if arm["proxy_env"] and (arm["tool"] == "person" or "proxy" in arm["settings"]):
            raise SystemExit(f"arm {name}: proxy_env does not go with a person or with a proxy in the settings")
        done[name] = arm
    arms = list(done.values())
    first = next((a["name"] for a in arms if a["tool"] == "plain-chrome-cdp"), None)
    for a in arms:
        same = [c["name"] for c in arms if c["tool"] == "plain-chrome-cdp" and c["device"] == a["device"] and c["proxy_env"] == a["proxy_env"] and c["entry"] == a["entry"]]
        if a["control"] and a["control"] not in done:
            raise SystemExit(f"arm {a['name']}: there is no arm {a['control']!r} to compare with")
        # An arm that is the script-driven Chrome with one change is compared with what it was made from.
        if a["name"] == first and not a["control"]:
            continue
        a["control"] = a["control"] or (a["base"] if a["tool"] == "plain-chrome-cdp" else None) or next((n for n in same if n != a["name"]), None) or next((c["name"] for c in arms if c["tool"] == "plain-chrome-cdp" and c is not a), None)
    if not first:
        raise SystemExit("a round needs an ordinary Chrome moved by a script (tool plain-chrome-cdp) to compare with")
    return arms


# ---- proxy addresses ----
class Secrets:
    """Knows the proxy addresses of a round and takes them out of whatever is printed or kept."""

    def __init__(self):
        self.words: set[str] = set()

    def proxy(self, variable: str) -> str:
        address = os.environ.get(variable, "").strip()
        if not address:
            raise SystemExit(f"the environment variable {variable} is empty; it must hold the proxy address")
        try:
            u = urllib.parse.urlsplit(address)
            good = u.scheme in ("http", "https", "socks5") and u.hostname and u.port and u.path in ("", "/") and not u.query
        except ValueError:
            good = False
        if not good:
            raise SystemExit(f"{variable} must look like http://host:port, http://user:password@host:port or socks5://host:port")
        self.words |= {w for w in (address, u.netloc, f"{u.hostname}:{u.port}", u.hostname, u.username, u.password, u.password and urllib.parse.unquote(u.password)) if w and len(w) > 3}
        return address

    def hide(self, text: str) -> str:
        for w in sorted(self.words, key=len, reverse=True):
            text = text.replace(w, "***")
        return re.sub(r"/(i|k)/[\w.-]+", r"/\1/***", text)  # a link is a key


SECRETS = Secrets()


# ---- the arena on the server ----
def server(*args: str, binary=False):
    if LOCAL:
        r = subprocess.run(args, capture_output=True, stdin=subprocess.DEVNULL, timeout=120, cwd=ARENA)
    else:
        if not HOST or HOST.startswith("-"):
            raise SystemExit("set RANGE_HOST to the SSH destination for RANGE_LOCAL=0")
        r = subprocess.run([os.getenv("RANGE_SSH", "ssh"), "-o", "BatchMode=yes", "--", HOST, shlex.join(args)],
                           capture_output=True, stdin=subprocess.DEVNULL, timeout=120)
    if r.returncode:
        raise SystemExit(f"{args[:4]}: {r.stderr.decode('utf-8', 'replace')[-400:]}")
    return r.stdout if binary else r.stdout.decode("utf-8")


def arena(*args: str) -> str:
    if LOCAL:
        return server(NODE, "bin/arena.mjs", *args)
    return server(os.getenv("RANGE_REMOTE_CLI", "arena"), *args)


def merge(a: dict, b: dict) -> dict:
    return {**a, **{k: merge(a[k], v) if isinstance(v, dict) and isinstance(a.get(k), dict) else v for k, v in b.items()}}


def test_pin() -> str | None:
    """Trust only the local test certificate in the two disposable browsers."""
    if not LOCAL or os.getenv("ARENA_TEST_CERT") != "1":
        return None
    data = ARENA / os.getenv("ARENA_DATA", "data")
    cert = ARENA / os.getenv("ARENA_TLS_CERT", str(data / "tls" / "cert.pem"))
    if not cert.is_file():
        raise SystemExit(f"missing {cert}, run the arena cert command first")
    js = """const c = require('node:crypto'), cert = new c.X509Certificate(require('node:fs').readFileSync(process.argv[1]));
            console.log(c.createHash('sha256').update(cert.publicKey.export({type:'spki',format:'der'})).digest('base64'))"""
    return subprocess.check_output([NODE, "-e", js, str(cert)], text=True).strip()


def browser_settings(folder: Path) -> dict:
    options = {"headless": os.getenv("ARENA_E2E_HEADED", "1") != "1"}
    executable = CHROME
    pin = test_pin()
    if pin:
        if WINDOWS or not executable:
            raise SystemExit("local Waymark with ARENA_TEST_CERT=1 requires a POSIX shell and ARENA_CHROME")
        # Waymark accepts an executable path. Keep the test key out of the system trust store.
        wrapper = folder / "chrome"
        command = shlex.join([executable, f"--ignore-certificate-errors-spki-list={pin}"])
        wrapper.write_text(f'#!/bin/sh\nexec {command} "$@"\n', encoding="utf-8")
        wrapper.chmod(0o700)
        executable = str(wrapper)
    if executable:
        options.update(executablePath=executable, engine="chromium")
    return options


class Instance:
    """A Waymark of the round's own."""

    def __init__(self, release: Path, port: int, folder: Path, settings: dict, own: dict | None = None, private: bool = False, start: str = "server"):
        self.port, self.folder, self.private, data = port, folder, private, folder / "data"
        try:
            if not ipaddress.IPv4Address(LOOPBACK).is_loopback:
                raise ValueError
        except ValueError:
            raise SystemExit("RANGE_LOOPBACK must be an IPv4 loopback address") from None
        with socket.socket() as check:
            try:
                check.bind((LOOPBACK, port))
            except OSError as error:
                raise SystemExit(f"Waymark port {port} unavailable, choose --port: {error}") from error
        shutil.rmtree(folder, ignore_errors=True)
        data.mkdir(parents=True, mode=0o700)
        config = merge({"settingsFile": str(data / "settings.json"), "server": {"host": LOOPBACK, "port": port},
                        "browser": {**browser_settings(folder), "userDataDir": str(data / "profile"), "allowPageScripts": True, "openHomeOnStartup": False},
                        **({"network": {"checkEgress": False}} if LOCAL else {}),
                        "audit": {"directory": str(data / "audit")}, "challenge": {"autoSubmit": False},
                        "profiles": {"arm": {"persona": "on"}}}, merge({"profiles": {"arm": settings}}, own or {}))
        (folder / "config.json").write_text(json.dumps(config), encoding="utf-8")
        env = {k: v for k, v in os.environ.items() if not k.upper().startswith("WAYMARK_")}
        env.update(WAYMARK_HOME=str(folder / "home"), WAYMARK_CONFIG=str(folder / "config.json"), WAYMARK_PORT=str(port), WAYMARK_KEY_BACKEND="file")
        command = [NODE, "dist/index.js"]
        if STARTS[start]:
            # A home of its own: the Waymarks of this computer share one window, and this one has no part in it.
            env.update(WAYMARK_INPROCESS="1", WAYMARK_START_WINDOW=STARTS[start])
            command = [os.getenv("RANGE_ELECTRON") or str(release / "node_modules/electron/dist" / ("electron.exe" if WINDOWS else "electron")), "dist/app/electron-main.js"]
        self.log = open(folder / "server.log", "wb")
        self.process = subprocess.Popen(command, cwd=release, env=env, stdout=self.log, stderr=self.log, creationflags=0x08000000 if WINDOWS else 0)
        local = urllib.request.build_opener(urllib.request.ProxyHandler({}))
        for _ in range(60):
            time.sleep(1)
            try:
                self.version = json.loads(local.open(f"http://{LOOPBACK}:{port}/health", timeout=3).read())["version"]
                return
            except OSError:
                if self.process.poll() is not None:
                    break
        self.close()
        raise SystemExit(f"Waymark did not start, see {folder / 'server.log'}")

    def close(self):
        if WINDOWS:
            subprocess.run(["taskkill", "/PID", str(self.process.pid), "/T", "/F"], capture_output=True)
        else:
            self.process.terminate()
        try:
            self.process.wait(20)
        except subprocess.TimeoutExpired:
            self.process.kill()
        self.log.close()
        if self.private:  # its configuration and its log hold the address of the proxy
            log = SECRETS.hide((self.folder / "server.log").read_text("utf-8", "replace"))
            for _ in range(20):
                shutil.rmtree(self.folder, ignore_errors=True)
                if not self.folder.exists():
                    break
                time.sleep(0.5)
            if self.folder.exists():
                print(f"delete this folder by hand, it holds the address of a proxy: {self.folder}", flush=True)
            else:
                self.folder.mkdir()
                (self.folder / "server.log").write_text(log, encoding="utf-8")


def play(arm: dict, url: str, instance: Instance | None) -> dict:
    script = ["tools/drive-waymark.mjs", "--mcp", f"http://{LOOPBACK}:{instance.port}/mcp", "--profile", "arm"] if instance else ["tools/drive-chrome.mjs", "--device", arm["device"]]
    env = dict(os.environ, ARENA_E2E_HEADED=os.environ.get("ARENA_E2E_HEADED", "1"))
    env.pop("ARENA_PROXY", None)
    env.pop("ARENA_TEST_CERT", None)
    env.pop("ARENA_CERT_PIN", None)
    if not instance and (pin := test_pin()):
        env["ARENA_CERT_PIN"] = pin
    if CHROME:
        env["ARENA_CHROME"] = CHROME
    if arm["proxy_env"] and not instance:
        env["ARENA_PROXY"] = SECRETS.proxy(arm["proxy_env"])
    started = time.time()
    try:
        r = subprocess.run([NODE, *script, "--url", url], cwd=ARENA, capture_output=True, timeout=600, env=env)
        ok, text = r.returncode == 0, (r.stderr or r.stdout).decode("utf-8", "replace")
    except subprocess.TimeoutExpired:
        ok, text = False, "timeout"
    out = {"arm": arm["name"], "ok": ok, "seconds": round(time.time() - started)}
    if not ok:
        out["error"] = SECRETS.hide(text)[-300:]
    print(out, flush=True)
    return out


def person(arm: dict, invite: dict, folder: Path, minutes: int) -> dict:
    """A normal Chrome with an empty profile and nothing attached to it. Whoever sits here does the tasks."""
    profile, started, ok = folder / "person" / str(int(time.time())), time.time(), False
    profile.mkdir(parents=True)
    browser = subprocess.Popen([CHROME or "google-chrome", f"--user-data-dir={profile}", "--no-first-run", "--no-default-browser-check", invite["url"]], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    print(f"请在刚打开的 Chrome 里把任务做完，照平时的习惯操作，不要打开开发者工具。最多等 {minutes} 分钟。", flush=True)
    while time.time() - started < minutes * 60 and not ok:
        time.sleep(10)
        mine = [line.split("\t") for line in arena("list").splitlines() if line.startswith("session\t") and f"\t{invite['participant_id']}\t" in line]
        ok = any(re.fullmatch(r"(\d+)/\1 tasks", row[-1]) for row in mine)
    browser.terminate()
    out = {"arm": arm["name"], "ok": ok, "seconds": round(time.time() - started), **({} if ok else {"error": "nobody finished the tasks in time"})}
    print(out, flush=True)
    return out


def fetch(run: str, into: Path):
    if LOCAL:
        shutil.rmtree(into / "extra", ignore_errors=True)
        arena("export", "--run", run, "--out", str(into))
        return
    base = os.getenv("RANGE_REMOTE_EXPORTS", "")
    if not base.startswith("/"):
        raise SystemExit("set RANGE_REMOTE_EXPORTS to an absolute directory on the SSH host")
    remote = f"{base.rstrip('/')}/{run}"
    arena("export", "--run", run, "--out", remote)
    with tempfile.TemporaryFile() as archive:
        archive.write(server(os.getenv("RANGE_REMOTE_TAR", "tar"), "-C", remote, "-czf", "-", ".", binary=True))
        archive.seek(0)
        with tarfile.open(fileobj=archive) as t:
            shutil.rmtree(into / "extra", ignore_errors=True)
            t.extractall(into, filter="data")


def arm_of(session) -> str:
    return str(session.config.get("arm") or ("human" if not session.is_agent else session.tool))


def enough(sessions) -> dict:
    """Independent groups: people count once each and only without traces of automation, agents once per session."""
    if not sessions or sessions[0]["actor"]["type"] == "agent":
        return {"groups": len(sessions), "left_out": 0, "computers": len({s["actor"]["config"].get("machine_id") for s in sessions} - {None})}
    clean = [s for s in sessions if not s.get("automation_traces")]
    return {"groups": len({s["participant_id"] for s in clean}), "left_out": len(sessions) - len(clean), "computers": 0}


def plain_opening(folder: Path, arms: list[dict]) -> str:
    """The plain-language conclusion and its details, put in front of the technical tables."""
    control = next((a["name"] for a in arms if a["tool"] == "plain-chrome-cdp"), None)
    try:
        text, _ = plain_round.compare(folder, control)
    except ContractError as error:  # for example a round without the control arm; the tables still say what there is
        text = f"# 大白话结论没有生成\n\n{error}\n"
    return text + "\n---\n\n"


def compare(folder: Path, arms: list[dict]) -> tuple[str, dict, dict]:
    data = load_dataset(*(folder / f"{n}.jsonl" for n in ("sessions", "fingerprints", "events")))
    raw = {r["session_id"]: r for r in map(json.loads, filter(None, (folder / "sessions.jsonl").read_text("utf-8").split("\n")))}
    names = SignalMap()
    feats, rows, facts = collections.defaultdict(list), collections.defaultdict(list), collections.defaultdict(lambda: collections.defaultdict(collections.Counter))
    values = collections.defaultdict(lambda: collections.defaultdict(set))
    for s in data.sessions:
        arm = arm_of(s)
        row = raw[s.session_id]
        if arm == "human":
            arm = f"human-{row['device_class']}"
        rows[arm].append(row)
        feats[arm].append({**fingerprint.extract(s, names), **behavior.extract(s)})
        seen = {}
        for f in s.fingerprints:
            if f["name"] in ("ip.prefix", "ip.asn", "ip.as_name", "ip.country", "webgl.unmasked_renderer", "tls.ja4", "tcp.signature", "ip.timezone_fits_country"):
                seen.setdefault(f["name"], f["value"])
            if not NOISY.search(f["name"]):
                key = " / ".join(str(f[k]) for k in ("name", "realm", "request") if f.get(k))
                values[key][arm].add(json.dumps(f["value"], sort_keys=True, ensure_ascii=False))
        for k, v in seen.items():
            facts[arm][k][json.dumps(v, ensure_ascii=False) if isinstance(v, (dict, list)) else str(v)] += 1
    known = {a["name"]: a for a in arms}
    first = next(a["name"] for a in arms if a["tool"] == "plain-chrome-cdp")
    order = [*(n for n in known if n in feats), *sorted(a for a in feats if a not in known)]
    if not order:
        raise SystemExit("the export holds no sessions of this run")
    control = {n: (known[n]["control"] if n in known else first) for n in order}
    samples = {n: {**enough(rows[n]), "needed": NEEDED} for n in order}
    for n in samples:
        samples[n]["missing"] = max(0, NEEDED - samples[n]["groups"])
    # An arm that never got through is a result too, and must not simply be absent.
    absent = [n for n in known if n not in feats and known[n]["tool"] != "person"]
    samples |= {n: {"groups": 0, "left_out": 0, "computers": 0, "needed": NEEDED, "missing": NEEDED} for n in absent}
    control |= {n: known[n]["control"] for n in absent}
    short = [n for n in samples if samples[n]["missing"]]
    common = lambda n, k: next((v for v, _ in facts[n][k].most_common(1)), "–")
    people = [n for n in order if n.startswith("human") or (n in known and known[n]["tool"] == "person")]
    lines = [f"# 靶场一轮：{folder.name}", "",
             "对照是同一台电脑上由脚本操作的普通 Chrome。它自己带着自动化痕迹（`navigator.webdriver` 为真），所以和它没有差别不等于像真人。" + ("" if people else "这一轮还没有真人数据，不能说明像不像真人。"), "",
             "## 样本够不够", "", f"每组至少 {NEEDED} 份才下结论。" + (f"**{'、'.join(short)} 还不够，下面涉及它们的差别只是线索。**" if short else "这一轮各组都够了。"), "",
             "| 组 | 只改了什么 | 比的是 | 已有 | 还差 | 说明 |", "|---|---|---|---|---|---|"]
    for n in [*order, *absent]:
        a, k = known.get(n), samples[n]
        what = "–" if not a or not a["changed"] else f"`{a['changed']}`（在 {a['base']} 上）"
        note = "、".join(x for x in (f"{k['computers']} 台电脑" if k["computers"] else "", f"{k['left_out']} 次带自动化痕迹，不计" if k["left_out"] else "", "没有一次做完，原因见 plays.json" if n in absent else "") if x) or "–"
        lines.append(f"| {n} | {what} | {control[n] or '–'} | {k['groups']} | {k['missing'] or '够了'} | {note} |")
    lines += ["", "## 每组从哪里出去、用什么显卡", "", "| 组 | 出口（服务器看到的） | 显卡 | JA4 | SYN |", "|---|---|---|---|---|"]
    warnings = []
    for n in order:
        gpu = common(n, "webgl.unmasked_renderer")
        lines.append(f"| {n} | {common(n, 'ip.prefix')} AS{common(n, 'ip.asn')} {common(n, 'ip.as_name')} {common(n, 'ip.country')} | {gpu} | {common(n, 'tls.ja4')} | {common(n, 'tcp.signature')} |")
        if SOFTWARE_GPU.search(gpu):
            warnings.append(f"{n} 用的是软件渲染，不是真实显卡。")
        a, base = known.get(n), known.get(n, {}).get("base")
        if a and a["changed"] == "proxy_env" and base in facts and common(n, "ip.prefix") == common(base, "ip.prefix"):
            warnings.append(f"{n} 的出口和 {base} 相同，代理没有生效，或者代理就在同一个网络里。")
        if n in facts and "false" in common(n, "ip.timezone_fits_country").lower():
            warnings.append(f"{n} 的时区和出口所在国家对不上：{common(n, 'ip.timezone_fits_country')}")
    lines += [""] + [f"- 注意：{w}" for w in warnings] + ([""] if warnings else [])
    lines += ["## 露馅的指纹检查", "", "| 组 | 次数 | 命中 |", "|---|---|---|"]
    tells = {}
    for a in order:
        hit = {n[3:]: sum(f[n] or 0 for f in feats[a]) for n in feats[a][0] if n.startswith("fp_")}
        tells[a] = {n: int(k) for n, k in hit.items() if k}
        lines.append(f"| {a} | {len(feats[a])} | " + ("、".join(f"{fingerprint.CHECKS[n][1]}（{k}/{len(feats[a])}）" for n, k in tells[a].items()) or "无") + " |")
    lines += ["", "## 与对照不同的原始值", "", "设备设置本来就要改的项（屏幕、核数、显卡名等）不列；出口不同的组也不列地址和 SYN。", ""]
    for a in order:
        # An arm with one thing changed is also compared with what it was before: that is what the change did.
        for c in dict.fromkeys(filter(None, (control[a], known.get(a, {}).get("base")))):
            if a == first or c not in feats:
                continue
            elsewhere = bool(known.get(a, {}).get("proxy_env")) != bool(known.get(c, {}).get("proxy_env"))
            found = [k for k, by in sorted(values.items()) if by.get(a) and by.get(c) and not by[a] & by[c] and not DEVICE.match(k) and not (elsewhere and EXIT.match(k))]
            lines += [f"### {a}，和 {c} 比", ""] + ([f"- `{k}`\n  - {c}：`{min(values[k][c])[:180]}`\n  - {a}：`{min(values[k][a])[:180]}`" for k in found] or ["没有。"]) + [""]
    lines += ["## 操作行为（中位数，括号内为最小到最大）", "", "| 特征 | " + " | ".join(order) + " |", "|---" * (len(order) + 1) + "|"]
    for n in sorted({k for a in order for k in feats[a][0] if not k.startswith("fp_")}):
        cells = []
        for a in order:
            v = [f[n] for f in feats[a] if f.get(n) is not None]
            cells.append(f"{statistics.median(v):.3g}（{min(v):.3g}～{max(v):.3g}）" if v else "–")
        if any(c != "–" for c in cells):
            lines.append(f"| {n} | " + " | ".join(cells) + " |")
    return SECRETS.hide("\n".join(lines) + "\n"), tells, samples


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--arms", type=Path)
    p.add_argument("--run", required=True, help="r_...: also the seed of the tasks")
    p.add_argument("--reps", type=int, default=3, help=f"times each arm plays; {NEEDED} are needed for a conclusion, and a run can be continued under the same name")
    p.add_argument("--tasks", help="form,search,read,shop,slider,drag; without it all of them")
    p.add_argument("--machine", default=os.getenv("RANGE_MACHINE", "m_local"))
    p.add_argument("--release", type=Path, default=os.getenv("RANGE_RELEASE"), help="built Waymark folder containing dist/index.js")
    p.add_argument("--port", type=int, default=9732, help="first port of the instances")
    p.add_argument("--report-only", action="store_true")
    p.add_argument("--people", action="store_true", help="also play the arms with tool \"person\": somebody has to sit at this computer")
    p.add_argument("--people-link", action="store_true", help="print one link for all people, for computer and phone, and stop")
    p.add_argument("--wait", type=int, default=30, help="minutes to wait for a person")
    o = p.parse_args()
    if not re.fullmatch(r"r_[a-zA-Z0-9_-]{1,40}", o.run):
        p.error("--run must look like r_demo")
    if os.getenv("RANGE_LOCAL", "1") not in ("1", "0"):
        p.error("RANGE_LOCAL must be 1 (local) or 0 (SSH)")
    if not 1 <= o.port <= 65535:
        p.error("--port must be in 1..65535")
    if o.reps < 1:
        p.error("--reps must be positive")
    if o.people_link:
        made = json.loads(arena("invite", "--type", "human", "--shared", "--run", o.run, *(["--tasks", o.tasks] if o.tasks else [])))
        print(f"发给参与者的链接（电脑和手机都用这一条，每个人自动得到自己的编号）：\n{made['url']}\n进度：arena progress --run {o.run}")
        return
    if not o.arms:
        p.error("--arms is required")
    folder = OUTPUT / o.run
    arms = resolve(json.loads(o.arms.read_text(encoding="utf-8")))
    if not o.report_only:
        playing = [a for a in arms if a["tool"] != "person" or o.people]
        for a in arms:
            if a not in playing:
                print(f"{a['name']}: skipped, needs --people", flush=True)
            if a["proxy_env"]:
                SECRETS.proxy(a["proxy_env"])  # stop before the first visit, not in the middle
        if not LOCAL and not os.getenv("RANGE_REMOTE_EXPORTS", "").startswith("/"):
            p.error("RANGE_LOCAL=0 requires an absolute RANGE_REMOTE_EXPORTS path")
        if any(a["tool"] == "waymark" and o.port + i > 65535 for i, a in enumerate(playing)):
            p.error("choose a lower --port to fit all arms")
        if any(a["tool"] == "waymark" for a in playing):
            if not o.release or not (o.release / "dist/index.js").is_file():
                p.error("give a built Waymark folder with --release or RANGE_RELEASE")
            o.release = o.release.resolve()
        folder.mkdir(parents=True, exist_ok=True, mode=0o700)
        instances, plays = {}, []
        try:
            for i, a in enumerate(playing):
                if a["tool"] == "waymark":
                    settings = merge(a["settings"], {"proxy": SECRETS.proxy(a["proxy_env"])} if a["proxy_env"] else {})
                    instances[a["name"]] = Instance(o.release, o.port + i, folder / "waymark" / a["name"], settings, a["waymark"], private=bool(a["proxy_env"]), start=a["start"])
            for rep in range(o.reps):
                for a in playing:
                    w = instances.get(a["name"])
                    who = ["--type", "human"] if a["tool"] == "person" else ["--type", "agent", "--tool", a["tool"], "--tool-version", w.version if w else "chrome"]
                    made = json.loads(arena("invite", *who, "--config", json.dumps({**a["config"], "arm": a["name"]}), "--device", a["device"], "--run", o.run, "--machine", o.machine,
                                            "--entry", a["entry"], *(["--tasks", o.tasks + (",gesture" if a["device"] == "phone" and "gesture" not in o.tasks else "")] if o.tasks else [])))
                    plays.append(person(a, made, folder, o.wait) if a["tool"] == "person" else play(a, made["url"], w))
        finally:
            for w in instances.values():
                w.close()
            before = json.loads((folder / "plays.json").read_text("utf-8")) if (folder / "plays.json").exists() else []
            (folder / "plays.json").write_text(json.dumps(before + plays, ensure_ascii=False, indent=1), encoding="utf-8")
        fetch(o.run, folder)
        if not any(play["ok"] for play in plays):
            raise SystemExit("no arm finished, see plays.json")
    text, tells, samples = compare(folder, arms)
    (folder / "report.md").write_text(SECRETS.hide(plain_opening(folder, arms)) + text, encoding="utf-8")
    (folder / "tells.json").write_text(json.dumps(tells, ensure_ascii=False, indent=1), encoding="utf-8")
    (folder / "samples.json").write_text(json.dumps(samples, ensure_ascii=False, indent=1), encoding="utf-8")
    print(json.dumps(tells, ensure_ascii=False), folder / "report.md")
    short = {n: k["missing"] for n, k in samples.items() if k["missing"]}
    if short:
        print(f"样本还不够下结论（每组要 {NEEDED}）：" + "、".join(f"{n} 还差 {k}" for n, k in short.items()))
    if not o.report_only and any(not play["ok"] for play in plays):
        raise SystemExit("some visits failed, see plays.json before interpreting the report")


if __name__ == "__main__":
    main()
