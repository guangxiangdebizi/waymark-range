"""loop.py without a server and without a browser:  python -m unittest discover -s tests"""
import contextlib, io, json, os, sys, tempfile, unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
sys.dont_write_bytecode = True
import loop  # noqa: E402

# Verify that a CJK run ID fails the ASCII-only identifier check.
CJK_RUN_ID = "r_\u4e2d\u6587"
CHROME = {"name": "chrome", "tool": "plain-chrome-cdp"}
WAYMARK = {"name": "waymark", "tool": "waymark", "config": {"persona": True}, "settings": {"device": {"cores": 8}}}


def stops(arms, words):
    try:
        loop.resolve(arms)
    except SystemExit as e:
        assert words in str(e), str(e)
        return True
    return False


class Arms(unittest.TestCase):
    def test_every_arms_file_is_valid_and_derived_arms_change_one_thing(self):
        for file in sorted((ROOT / "arms").glob("*.json")):
            with self.subTest(file.name):
                for a in loop.resolve(json.loads(file.read_text("utf-8"))):
                    self.assertEqual(bool(a["base"]), bool(a["changed"]))

    def test_the_old_format_means_what_it_meant(self):
        arms = {a["name"]: a for a in loop.resolve(json.loads((ROOT / "arms/default.json").read_text("utf-8")))}
        self.assertEqual(arms["waymark-gpu-host"]["settings"], {"device": {"gpu": "host"}})
        self.assertEqual(arms["waymark-gpu-host"]["config"], {"persona": True, "gpu": "host"})
        self.assertEqual({a["control"] for a in arms.values()}, {None, "chrome"})

    def test_one_change_leaves_the_rest_and_the_base_alone(self):
        arms = {a["name"]: a for a in loop.resolve([CHROME, WAYMARK, {"name": "g", "from": "waymark", "change": {"profile.device.gpu": "host"}}, {"name": "p", "from": "waymark", "change": {"waymark.capabilities.pacing": "action.pacing.off"}}])}
        self.assertEqual(arms["g"]["settings"], {"device": {"cores": 8, "gpu": "host"}})
        self.assertEqual(arms["waymark"]["settings"], {"device": {"cores": 8}})
        self.assertEqual(arms["p"]["waymark"], {"capabilities": {"pacing": "action.pacing.off"}})
        self.assertEqual(arms["p"]["config"], {"persona": True, "capabilities.pacing": "action.pacing.off"})

    def test_what_cannot_be_compared_or_done_is_refused(self):
        change = lambda c, **more: [CHROME, WAYMARK, {"name": "x", "from": "waymark", "change": c, **more}]
        self.assertTrue(stops(change({"profile.persona": "off", "profile.device.gpu": "host"}), loop.t("arm.change", name="x")))
        self.assertTrue(stops(change({"profile.persona": "off"}, entry="proxied"), loop.t("arm.extra", name="x", more="entry")))
        self.assertTrue(stops(change({"device": "phone"}), loop.t("arm.phone", name="x")))
        self.assertTrue(stops(change({"typing": "fast"}), loop.t("arm.invalid", name="x", setting="typing")))
        self.assertTrue(stops([CHROME, {"name": "x", "from": "chrome", "change": {"profile.persona": "off"}}], loop.t("arm.settings", name="x")))
        self.assertTrue(stops([WAYMARK], loop.t("arm.required")))
        self.assertTrue(stops([CHROME, CHROME], loop.t("arm.name", name="chrome")))
        self.assertTrue(stops([CHROME, {**WAYMARK, "control": "nobody"}], loop.t("arm.control", name="waymark", control="nobody")))

    def test_waymark_is_started_as_a_server_as_the_app_or_as_the_app_without_its_window(self):
        arms = {a["name"]: a for a in loop.resolve(json.loads((ROOT / "arms/window.json").read_text("utf-8")))}
        self.assertEqual([arms[n]["start"] for n in ("chrome", "waymark", "waymark-away", "window", "window-away")], ["server", "server", "away", "app", "away"])
        self.assertEqual((arms["window-away"]["settings"], arms["window-away"]["config"]), ({"engine": "electron"}, {"start": "away"}))
        self.assertTrue(stops([CHROME, {**WAYMARK, "start": "hidden"}], loop.t("arm.start", name="waymark", modes=loop.t("list").join(loop.STARTS))))
        self.assertTrue(stops([{**CHROME, "start": "away"}], loop.t("arm.start", name="chrome", modes=loop.t("list").join(loop.STARTS))))

    def test_a_proxied_arm_is_compared_with_a_proxied_chrome(self):
        arms = {a["name"]: a for a in loop.resolve(json.loads((ROOT / "arms/proxy.json").read_text("utf-8")))}
        self.assertEqual(arms["waymark-proxy"]["control"], "chrome-proxy")
        self.assertEqual(arms["waymark-proxy"]["config"], {"persona": True, "proxy": True})


class Proxies(unittest.TestCase):
    ADDRESS = "http://some-user:p%40ss-word@gate.example.net:8123"

    def test_the_address_is_read_from_the_environment_and_never_printed(self):
        with mock.patch.dict(os.environ, {"X": self.ADDRESS}):
            s = loop.Secrets()
            self.assertEqual(s.proxy("X"), self.ADDRESS)
        text = s.hide(f"failed: {self.ADDRESS} ERR gate.example.net:8123 some-user p@ss-word https://a.example/i/abc_D-9 /k/s_01.x-y/start")
        for word in ("gate.example", "some-user", "ss-word", "8123", "abc_D", "s_01"):
            self.assertNotIn(word, text)

    def test_a_missing_or_wrong_address_stops_the_round_without_repeating_it(self):
        for value in ("", "gate.example.net:8123", "ftp://a:1", "http://host-without-port"):
            with mock.patch.dict(os.environ, {"X": value}), self.assertRaises(SystemExit) as e:
                loop.Secrets().proxy("X")
            self.assertTrue(not value or value not in str(e.exception))

    def test_no_address_in_the_files_of_this_folder(self):
        for file in (ROOT / "arms").glob("*.json"):
            self.assertNotRegex(file.read_text("utf-8"), r"(https?|socks5)://")


class RunConfiguration(unittest.TestCase):
    def test_language_override_reaches_arena_and_links(self):
        for lang, default in [("en", "zh"), ("zh", "en")]:
            with mock.patch.dict(os.environ, RANGE_LANG=default), mock.patch.object(loop, "LOCAL", True), \
                    mock.patch.object(sys, "argv", ["loop.py", "--run", "r_sample", "--people-link", "--lang", lang]), \
                    mock.patch("loop.subprocess.run") as run, contextlib.redirect_stdout(io.StringIO()) as output:
                run.return_value = mock.Mock(returncode=0, stdout=b'{"url":"https://example.test/?x=1&lang=old#here"}')
                loop.main()
                self.assertEqual(run.call_args.kwargs["env"]["RANGE_LANG"], lang)
                url = f"https://example.test/?x=1&lang={lang}#here"
                self.assertEqual(output.getvalue().strip(), loop.t("loop.link", url=url, run="r_sample"))

    def test_invalid_language_stops_before_inviting(self):
        with mock.patch.dict(os.environ, RANGE_LANG="fr"), mock.patch.object(loop, "arena") as arena, \
                mock.patch.object(sys, "argv", ["loop.py", "--run", "r_sample", "--people-link"]):
            with self.assertRaisesRegex(SystemExit, "RANGE_LANG"):
                loop.main()
            arena.assert_not_called()

    def test_local_cli_does_not_call_ssh(self):
        with mock.patch.object(loop, "LOCAL", True), mock.patch("loop.subprocess.run") as run:
            run.return_value = mock.Mock(returncode=0, stdout=b"ok")
            self.assertEqual(loop.arena("list"), "ok")
            self.assertEqual(run.call_args.args[0], (loop.NODE, "bin/arena.mjs", "list"))
            self.assertEqual(run.call_args.kwargs["cwd"], loop.ARENA)

    def test_private_instances_reject_non_loopback_addresses(self):
        with mock.patch.object(loop, "LOOPBACK", "0.0.0.0"), self.assertRaisesRegex(SystemExit, "RANGE_LOOPBACK"):
            loop.Instance(ROOT, 9733, ROOT / "out" / "unused", {})

    def test_remote_requires_a_host(self):
        with mock.patch.object(loop, "LOCAL", False), mock.patch.object(loop, "HOST", None):
            with self.assertRaisesRegex(SystemExit, "RANGE_HOST"):
                loop.arena("list")

    def test_remote_command_keeps_arguments_separate(self):
        import shlex
        with mock.patch.object(loop, "LOCAL", False), mock.patch.object(loop, "HOST", "runner@example.com"), \
                mock.patch.dict(os.environ, {"RANGE_REMOTE_CLI": "/srv/my range/cli"}), mock.patch("loop.subprocess.run") as run:
            run.return_value = mock.Mock(returncode=0, stdout=b"ok")
            loop.arena("invite", "--note", "one person's test")
            command = run.call_args.args[0]
            self.assertEqual(command[-2], "runner@example.com")
            self.assertEqual(shlex.split(command[-1]), ["env", "RANGE_LANG=" + loop.language(), "/srv/my range/cli", "invite", "--note", "one person's test"])

    def test_bad_run_names_stop_before_any_files_or_invites(self):
        for run in ("../r_example", "r_../other", "r_", CJK_RUN_ID):
            with mock.patch.object(sys, "argv", ["loop.py", "--run", run, "--people-link"]), \
                    mock.patch.object(loop, "arena") as arena, contextlib.redirect_stderr(io.StringIO()):
                with self.assertRaises(SystemExit):
                    loop.main()
                arena.assert_not_called()


class Report(unittest.TestCase):
    def write(self, folder, people, chrome, traces=()):
        rows, prints = [], []
        for i in range(people + chrome):
            human = i < people
            rows.append({"session_id": f"s_{i}", "run_id": "r_x", "participant_id": f"p_{i // 2 if human else 'c'}", "started_at": "2026-12-24T00:00:00.000Z", "consent_version": "2", "device_class": "desktop", "network_note": "",
                         "actor": {"type": "human", "tool": "plain-chrome", "tool_version": "", "config": {}} if human else {"type": "agent", "tool": "plain-chrome-cdp", "tool_version": "1", "config": {"arm": "chrome", "machine_id": "m_1"}}, **({"automation_traces": ["webdriver"]} if i in traces else {})})
            prints += [{"session_id": f"s_{i}", "source": "js", "category": "webgl", "name": "webgl.unmasked_renderer", "value": "ANGLE (llvmpipe)", "context": "main", "t_ms": 1}, {"session_id": f"s_{i}", "source": "tls", "category": "tls", "name": "tls.ja4", "value": "t13d1", "context": "main", "t_ms": 1}]
        for name, content in (("sessions", rows), ("fingerprints", prints), ("events", [])):
            (folder / f"{name}.jsonl").write_text("".join(json.dumps(r) + "\n" for r in content), "utf-8")

    def test_whole_messages_and_the_mark_of_an_earlier_visit_are_no_difference(self):
        for name in ("tls.hello_raw", "http2.raw", "tcp.syn_raw", "quic.hello_raw", "tcp.port_range", "marks.found"):
            self.assertTrue(loop.NOISY.search(name), name)
        for name in ("tls.ja4", "http2.settings", "tcp.signature", "navigator.userAgent", "css.features"):
            self.assertFalse(loop.NOISY.search(name), name)

    def test_groups_that_are_short_are_named_and_people_count_once(self):
        with tempfile.TemporaryDirectory() as d:
            folder = Path(d)
            self.write(folder, people=6, chrome=21, traces={5, 4})
            with contextlib.redirect_stdout(io.StringIO()):
                text, tells, samples = loop.compare(folder, loop.resolve([CHROME, WAYMARK]))
        self.assertEqual((samples["chrome"]["groups"], samples["chrome"]["missing"]), (21, 0))
        self.assertEqual((samples["human-desktop"]["groups"], samples["human-desktop"]["missing"], samples["human-desktop"]["left_out"]), (2, 18, 2))
        self.assertEqual(samples["waymark"]["missing"], 20)
        self.assertIn(loop.t("loop.absent"), text)
        self.assertIn(loop.t("loop.short", names=loop.t("list").join(["human-desktop", "waymark"])), text)
        self.assertIn(loop.t("loop.software", name="chrome"), text)


if __name__ == "__main__":
    unittest.main()
