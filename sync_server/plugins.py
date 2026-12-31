"""Private plugin loader (API v1).

Plugins are folders kept OUTSIDE git (``SYNC_PLUGINS_DIR`` or the gitignored ``<repo>/plugins/``).
Core ships only this loader. A plugin is a folder with a ``plugin.json`` manifest plus optional
``desktop.js`` / ``mobile.js`` (UI), ``app_api.py`` / ``server_api.py`` (backend routes) and
``config.env`` (private values, read only by that plugin's own Python side, never sent to a browser).

Isolation rules: one broken plugin never blocks boot or other plugins; plugins only get a small
``ctx`` object, never core globals; disabling a plugin never deletes ``<data>/plugins/<id>/``.

The same core lives in both repos (``backend/plugins.py`` in the app, ``sync_server/plugins.py`` here). Keep the two in step; only the bottom ``get_host()`` differs.
"""
from __future__ import annotations

import importlib.util
import json
import logging
import os
import re
import sys
import threading
from pathlib import Path
from types import SimpleNamespace
from typing import Any

API_VERSION = 1
ID_RE = re.compile(r"^[a-z][a-z0-9_]{1,31}$")
FILE_RE = re.compile(r"^[A-Za-z0-9_][A-Za-z0-9_.-]{0,63}$")
ASSET_TYPES = {
    ".js": "application/javascript",
    ".css": "text/css",
    ".json": "application/json",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".gif": "image/gif",
    ".webp": "image/webp",
    ".svg": "image/svg+xml",
    ".ico": "image/x-icon",
    ".woff2": "font/woff2",
    ".txt": "text/plain",
}
LOAD_TIMEOUT_S = 10.0
CALL_METHODS = {"GET", "POST", "PUT", "DELETE"}

log = logging.getLogger("lifeledger.plugins")


def parse_config_env(path: Path) -> dict[str, str]:
    """Tiny KEY=value reader (comments with #, optional quotes). Missing file = {}."""
    out: dict[str, str] = {}
    try:
        text = path.read_text(encoding="utf-8")
    except OSError:
        return out
    for line in text.splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        k, v = k.strip(), v.strip()
        if len(v) >= 2 and v[0] == v[-1] and v[0] in "\"'":
            v = v[1:-1]
        if k:
            out[k] = v
    return out


def _clean_script(value: Any) -> str:
    s = str(value or "").strip()
    return s if s and FILE_RE.match(s) and Path(s).suffix.lower() in ASSET_TYPES else ""


def _clean_pyfile(value: Any) -> str:
    s = str(value or "").strip()
    return s if s and FILE_RE.match(s) and s.endswith(".py") else ""


def read_manifest(folder: Path) -> dict[str, Any]:
    """Validate one plugin folder. Always returns a record; ``status`` is "ok" or "error"."""
    pid = folder.name
    rec: dict[str, Any] = {"id": pid, "name": pid, "icon": "🔌", "status": "error", "error": "", "dir": str(folder)}
    try:
        if not ID_RE.match(pid):
            raise ValueError("folder name must be lowercase letters, digits and underscores (2-32 chars, starts with a letter)")
        mf = folder / "plugin.json"
        if not mf.is_file():
            raise ValueError("plugin.json is missing")
        raw = json.loads(mf.read_text(encoding="utf-8"))
        if not isinstance(raw, dict):
            raise ValueError("plugin.json must be a JSON object")
        if str(raw.get("id") or pid) != pid:
            raise ValueError("manifest id must match the folder name")
        api = raw.get("api", 1)
        if not isinstance(api, int) or isinstance(api, bool) or api < 1:
            raise ValueError("api must be a whole number")
        if api > API_VERSION:
            raise ValueError(f"needs plugin API {api}, this build supports {API_VERSION}: update LifeLedger")
        rec["name"] = str(raw.get("name") or pid)[:60]
        rec["icon"] = str(raw.get("icon") or "🔌")[:8]
        rec["description"] = str(raw.get("description") or "")[:200]
        rec["api"] = api
        d = raw.get("desktop") if isinstance(raw.get("desktop"), dict) else {}
        m = raw.get("mobile") if isinstance(raw.get("mobile"), dict) else {}
        rec["desktop"] = {
            "script": _clean_script(d.get("script")),
            "home_tile": d.get("home_tile", True) is not False,
            "sidebar": d.get("sidebar") is True,
            "settings_panel": d.get("settings_panel") is True,
        }
        rec["mobile"] = {"script": _clean_script(m.get("script")), "hub_tile": m.get("hub_tile", True) is not False}
        rec["app_api"] = _clean_pyfile(raw.get("app_api"))
        rec["server_api"] = _clean_pyfile(raw.get("server_api"))
        auth = str(raw.get("server_api_auth") or "session")
        if auth not in ("session", "admin"):
            raise ValueError('server_api_auth must be "session" or "admin"')
        rec["server_api_auth"] = auth
        rec["status"] = "ok"
    except Exception as exc:  # noqa: BLE001 - a bad plugin must never break the host
        rec["error"] = str(exc)[:300]
    return rec


class PluginHost:
    """Discovers plugin folders and runs their Python route modules."""

    def __init__(self, root: Path | None, data_root: Path, version: str, version_key: str = "app_version") -> None:
        self.root = Path(root).expanduser() if root else None
        self.data_root = Path(data_root)
        self.version = version
        self.version_key = version_key
        self._mods: dict[tuple[str, str], tuple[float, Any]] = {}
        self._errors: dict[tuple[str, str], str] = {}
        self._lock = threading.Lock()

    # ---- discovery -------------------------------------------------------
    def scan(self) -> list[dict[str, Any]]:
        if not self.root or not self.root.is_dir():
            return []
        out = []
        for p in sorted(self.root.iterdir()):
            if p.is_dir() and not p.name.startswith((".", "_")):
                rec = read_manifest(p)
                for kind in ("app", "server"):
                    err = self._errors.get((rec["id"], kind))
                    if err and rec["status"] == "ok":
                        rec[f"{kind}_api_error"] = err
                out.append(rec)
        return out

    def get(self, plugin_id: str) -> dict[str, Any] | None:
        if not ID_RE.match(plugin_id or "") or not self.root:
            return None
        folder = self.root / plugin_id
        return read_manifest(folder) if folder.is_dir() else None

    def public(self, rec: dict[str, Any], show_errors: bool = True) -> dict[str, Any]:
        """Browser-safe view of a record (no filesystem paths). show_errors=False hides error detail."""
        keys = ("id", "name", "icon", "description", "api", "status", "error", "desktop", "mobile", "server_api_auth")
        pub = {k: rec[k] for k in keys if k in rec}
        pub["has_app_api"] = bool(rec.get("app_api"))
        pub["has_server_api"] = bool(rec.get("server_api"))
        if not show_errors:
            pub["error"] = "unavailable" if rec.get("status") != "ok" else ""
            return pub
        for kind in ("app", "server"):
            if rec.get(f"{kind}_api_error"):
                pub[f"{kind}_api_error"] = rec[f"{kind}_api_error"]
        return pub

    # ---- assets ----------------------------------------------------------
    def asset(self, plugin_id: str, rel: str) -> tuple[Path, str] | None:
        """Resolve a UI asset (js/css/images). Never python, env or the manifest. None = not found."""
        rec = self.get(plugin_id)
        if not rec or rec["status"] != "ok":
            return None
        rel = (rel or "").replace("\\", "/")
        if not rel or "\x00" in rel or rel.startswith("/") or any(s in ("", ".", "..") or s.startswith(".") for s in rel.split("/")):
            return None
        base = Path(rec["dir"]).resolve()
        fp = (base / rel).resolve()
        if base not in fp.parents or not fp.is_file():
            return None
        ctype = ASSET_TYPES.get(fp.suffix.lower())
        if not ctype or fp.name == "plugin.json":
            return None
        return fp, ctype

    # ---- python side -----------------------------------------------------
    def _ctx(self, rec: dict[str, Any]) -> SimpleNamespace:
        pdir = Path(rec["dir"])
        data_dir = self.data_root / rec["id"]
        data_dir.mkdir(parents=True, exist_ok=True)
        ns = SimpleNamespace(
            id=rec["id"],
            data_dir=data_dir,
            config=parse_config_env(pdir / "config.env"),
            log=logging.getLogger(f"lifeledger.plugin.{rec['id']}"),
            api_version=API_VERSION,
        )
        setattr(ns, self.version_key, self.version)
        return ns

    def _load(self, rec: dict[str, Any], kind: str) -> Any:
        fname = rec.get(f"{kind}_api")
        if not fname:
            raise RuntimeError(f"plugin has no {kind}_api")
        fp = Path(rec["dir"]) / fname
        mtime = fp.stat().st_mtime
        key = (rec["id"], kind)
        with self._lock:
            hit = self._mods.get(key)
            if hit and hit[0] == mtime:
                return hit[1]
            name = f"ll_plugin_{rec['id']}_{kind}"
            spec = importlib.util.spec_from_file_location(name, fp)
            if not spec or not spec.loader:
                raise ImportError("cannot load module")
            mod = importlib.util.module_from_spec(spec)
            result: dict[str, BaseException] = {}

            def run() -> None:
                try:
                    spec.loader.exec_module(mod)  # type: ignore[union-attr]
                except BaseException as exc:  # noqa: BLE001
                    result["e"] = exc

            t = threading.Thread(target=run, daemon=True)
            t.start()
            t.join(LOAD_TIMEOUT_S)
            if t.is_alive():
                raise TimeoutError(f"import took longer than {int(LOAD_TIMEOUT_S)}s")
            if "e" in result:
                raise result["e"]
            if not callable(getattr(mod, "handle", None)):
                raise ImportError("module must define handle(method, subpath, query, body, ctx)")
            self._mods[key] = (mtime, mod)
            self._errors.pop(key, None)
            return mod

    def call(self, plugin_id: str, kind: str, method: str, subpath: str, query: dict[str, str], body: Any,
             extra: dict[str, Any] | None = None) -> tuple[int, dict[str, Any]]:
        """Run a plugin route. Always returns (status, json-able dict); never raises."""
        rec = self.get(plugin_id)
        if not rec:
            return 404, {"error": "Plugin not found."}
        if rec["status"] != "ok":
            return 503, {"error": f"Plugin is not usable: {rec['error']}"}
        if not rec.get(f"{kind}_api"):
            return 404, {"error": f"This plugin has no {kind} routes."}
        if method not in CALL_METHODS:
            return 405, {"error": "Method not allowed."}
        try:
            mod = self._load(rec, kind)
            ctx = self._ctx(rec)
            for k, v in (extra or {}).items():
                setattr(ctx, k, v)
            res = mod.handle(method, subpath, query, body, ctx)
            if not (isinstance(res, tuple) and len(res) == 2 and isinstance(res[0], int) and isinstance(res[1], dict)):
                raise TypeError("handle() must return (status:int, body:dict)")
            return res
        except BaseException as exc:  # noqa: BLE001 - isolate plugin faults
            # Exception text can carry private values (config, URLs): the full detail goes to the local
            # log only; clients and the status list get the exception type.
            etype = type(exc).__name__
            self._errors[(plugin_id, kind)] = f"{etype} (details in the log)"
            log.warning("plugin %s %s_api failed: %s: %s", plugin_id, kind, etype, str(exc)[:300])
            return 500, {"error": f"Plugin error ({plugin_id})."}


# ---- server-side wiring (the only part that differs from the app copy) -----
_host: PluginHost | None = None


def plugins_root() -> Path:
    from .db import DEFAULT_DATA_DIR  # noqa: F401  (import keeps env resolution in one place)
    env = os.environ.get("SYNC_PLUGINS_DIR", "").strip()
    return Path(env).expanduser() if env else Path(__file__).resolve().parent.parent / "plugins"


def get_host(data_dir: Path | None = None) -> PluginHost:
    """Plugin data lives in <data dir>/plugins/<id>. Server plugins are opt-in by the admin putting
    them in the plugins folder; SYNC_PLUGINS_DISABLED=a,b switches individual ones off."""
    global _host
    from .db import DEFAULT_DATA_DIR, SERVER_VERSION
    droot = Path(data_dir or DEFAULT_DATA_DIR) / "plugins"
    root = plugins_root()
    if _host is None or _host.root != root or _host.data_root != droot:
        _host = PluginHost(root, droot, SERVER_VERSION, "server_version")
    return _host


def active(host: PluginHost) -> list[dict[str, Any]]:
    off = {x.strip() for x in os.environ.get("SYNC_PLUGINS_DISABLED", "").split(",") if x.strip()}
    return [r for r in host.scan() if r["id"] not in off]
