"""Private plugin loader tests (stdlib unittest; temp plugin + data dirs, nothing real touched)."""
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
os.environ.setdefault("SYNC_SERVER_DATA_DIR", tempfile.mkdtemp(prefix="ll_plugtest_"))

from sync_server import plugins as pl  # noqa: E402


def make(root, pid, manifest=None, files=None):
    d = Path(root) / pid
    d.mkdir(parents=True)
    m = {"id": pid, "name": pid.title(), "api": 1}
    m.update(manifest or {})
    (d / "plugin.json").write_text(json.dumps(m))
    for n, c in (files or {}).items():
        (d / n).write_text(c)
    return d


ECHO = "def handle(method, subpath, query, body, ctx):\n    return 200, {'echo': subpath, 'cfg': ctx.config.get('K'), 'dir': str(ctx.data_dir)}\n"


class PluginTests(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp(prefix="ll_plug_"))
        self.root, self.data = self.tmp / "p", self.tmp / "d"
        self.root.mkdir()
        self.host = pl.PluginHost(self.root, self.data, "9.9.9", "server_version")

    def test_discovery_and_bad_plugins_isolated(self):
        make(self.root, "good", {"server_api": "api.py"}, {"api.py": ECHO})
        make(self.root, "future", {"api": 99})
        (self.root / "nomanifest").mkdir()
        make(self.root, "badid", {"id": "other"})
        by = {r["id"]: r for r in self.host.scan()}
        self.assertEqual(by["good"]["status"], "ok")
        self.assertEqual(by["future"]["status"], "error")
        self.assertIn("update LifeLedger", by["future"]["error"])
        self.assertEqual(by["nomanifest"]["status"], "error")
        self.assertEqual(by["badid"]["status"], "error")

    def test_call_routes_config_and_data_dir(self):
        d = make(self.root, "good", {"server_api": "api.py"}, {"api.py": ECHO, "config.env": "K='secret'\n# c\n"})
        st, out = self.host.call("good", "server", "GET", "a/b", {}, {})
        self.assertEqual((st, out["echo"], out["cfg"]), (200, "a/b", "secret"))
        self.assertTrue((self.data / "good").is_dir())
        self.assertNotIn("dir", self.host.public(self.host.get("good")))
        self.assertTrue(d.is_dir())

    def test_failures_are_contained(self):
        make(self.root, "boom", {"server_api": "api.py"}, {"api.py": "raise RuntimeError('x')\n"})
        make(self.root, "bad", {"server_api": "api.py"}, {"api.py": "def handle(*a):\n    return 'nope'\n"})
        make(self.root, "ok", {"server_api": "api.py"}, {"api.py": ECHO})
        self.assertEqual(self.host.call("boom", "server", "GET", "", {}, {})[0], 500)
        self.assertEqual(self.host.call("bad", "server", "GET", "", {}, {})[0], 500)
        self.assertEqual(self.host.call("ok", "server", "GET", "", {}, {})[0], 200)
        self.assertEqual(self.host.call("missing", "server", "GET", "", {}, {})[0], 404)
        self.assertEqual(self.host.call("ok", "app", "GET", "", {}, {})[0], 404)

    def test_error_text_not_leaked(self):
        make(self.root, "leak", {"server_api": "api.py"}, {"api.py": "def handle(*a):\\n    raise KeyError('TOPSECRET')\\n"})
        st, out = self.host.call("leak", "server", "GET", "", {}, {})
        self.assertEqual(st, 500)
        self.assertNotIn("TOPSECRET", json.dumps(out) + json.dumps(self.host.public(self.host.scan()[0])))

    def test_assets_block_traversal_and_private_files(self):
        d = make(self.root, "ui", {}, {"a.js": "1", "x.py": "1", "config.env": "K=1"})
        (self.root / "secret.js").write_text("s")
        self.assertIsNotNone(self.host.asset("ui", "a.js"))
        for bad in ("x.py", "config.env", "plugin.json", "../secret.js", "..%2f", "/etc/passwd", ".hidden.js", "a.js/../../secret.js"):
            self.assertIsNone(self.host.asset("ui", bad), bad)
        self.assertIsNone(self.host.asset("../p", "a.js"))
        self.assertTrue(d.is_dir())

    def test_missing_root_is_noop(self):
        h = pl.PluginHost(self.tmp / "nope", self.data, "1", "server_version")
        self.assertEqual(h.scan(), [])


class DisabledTests(unittest.TestCase):
    def test_env_disable(self):
        tmp = Path(tempfile.mkdtemp(prefix="ll_plug_"))
        make(tmp, "aa"), make(tmp, "bb")
        h = pl.PluginHost(tmp, tmp / "d", "1", "server_version")
        os.environ["SYNC_PLUGINS_DISABLED"] = "bb"
        try:
            self.assertEqual([r["id"] for r in pl.active(h)], ["aa"])
        finally:
            del os.environ["SYNC_PLUGINS_DISABLED"]

if __name__ == "__main__":
    unittest.main()
