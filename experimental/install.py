#!/usr/bin/env python3
"""Clean Home installer (experimental, unsupported).

    python3 experimental/install.py

This guided wizard is kept for reference only. It is not part of the trusted
release, it shells out to `tools/deploy-launcher.sh`, and it is **not
Windows-ready**. The supported paths are `tools/build-windows.ps1` on Windows
and `tools/deploy-launcher.sh` on macOS/Linux.

It binds to 127.0.0.1 only, every API call carries a per-run token, and it stops
with Ctrl+C. The wizard writes its own settings to ~/.cleanhome and calls
tools/deploy-launcher.sh for the actual build and install. It does not perform
backup, restore, Home-button, or system-database changes.
"""
from __future__ import annotations

import base64
import binascii
import hmac
import ipaddress
import json
import os
import re
import secrets
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

ROOT = os.path.dirname(os.path.dirname(os.path.realpath(__file__)))
LAUNCHER = os.path.join(ROOT, "apps", "Launcher")
INSTALLER = os.path.join(ROOT, "experimental", "installer")
SECRETS = os.path.expanduser("~/.cleanhome")
SETTINGS = os.path.join(SECRETS, "installer.json")
TOKEN = secrets.token_urlsafe(18)
PORT = int(os.environ.get("PORT", "8765"))
PACKAGE_ID = "tvunlock02"
TIZEN = os.path.expanduser("~/tizen-studio/tools/ide/bin/tizen")
SDB = os.path.expanduser("~/tizen-studio/tools/sdb")
MAX_BODY = 4 * 1024 * 1024
MAX_ICON = 2 * 1024 * 1024
MAX_LOG_LINES = 2000
JOB_TIMEOUT = 900
ALLOWED_ORIGINS = {
    "http://127.0.0.1:%d" % PORT,
    "http://localhost:%d" % PORT,
}
ALLOWED_HOSTS = {
    "127.0.0.1:%d" % PORT,
    "localhost:%d" % PORT,
}

_walls = os.path.join(LAUNCHER, "wallpapers")
BG = os.path.join(_walls, "crimson-bonsai-minimalist.jpg")
if not os.path.exists(BG):
    jpgs = sorted(f for f in os.listdir(_walls) if f.endswith(".jpg")) if os.path.isdir(_walls) else []
    BG = os.path.join(_walls, jpgs[0]) if jpgs else ""


# ---------------------------------------------------------------- validation
def validate_ip(value: str) -> str:
    """Return a normalized local IPv4 address or raise ValueError."""
    try:
        ip = ipaddress.ip_address(str(value or "").strip())
    except ValueError:
        raise ValueError("invalid IP address")
    if ip.version != 4:
        raise ValueError("IPv4 address required")
    cgnat = ipaddress.ip_network("100.64.0.0/10")
    if not (ip.is_private or ip.is_loopback or ip.is_link_local or ip in cgnat):
        raise ValueError("TV address must be on the local network")
    return str(ip)


def validate_profile(value: str) -> str:
    """Return a known certificate profile name or raise ValueError."""
    value = str(value or "").strip()
    if not value:
        raise ValueError("certificate profile is required")
    known = certificates()
    if known:
        if value not in known:
            raise ValueError("unknown certificate profile")
    elif not re.fullmatch(r"[A-Za-z0-9._-]{1,64}", value):
        raise ValueError("invalid certificate profile")
    return value


def validate_family_dir(value: str) -> str:
    path = os.path.abspath(os.path.expanduser(str(value or "").strip()))
    if not os.path.isdir(path):
        raise ValueError("family photo directory not found")
    return path


def family_dir_or_default(value: str) -> str:
    """Return an explicitly supplied family directory, or "" for no import."""
    if not str(value or "").strip():
        return ""
    return validate_family_dir(value)


def _xml_text(value: str) -> str:
    return (value.replace("&", "&amp;").replace("<", "&lt;")
            .replace(">", "&gt;").replace('"', "&quot;").replace("'", "&apos;"))


def _atomic_write(path: str, data: bytes, mode: int | None = None) -> None:
    directory = os.path.dirname(path) or "."
    fd, tmp = tempfile.mkstemp(dir=directory)
    try:
        with os.fdopen(fd, "wb") as handle:
            handle.write(data)
        if mode is not None:
            os.chmod(tmp, mode)
        os.replace(tmp, path)
    except Exception:
        try:
            os.unlink(tmp)
        except OSError:
            pass
        raise


# ---------------------------------------------------------------- settings
def read_settings() -> dict:
    try:
        with open(SETTINGS) as f:
            data = json.load(f)
        return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


def write_settings(data: dict) -> None:
    os.makedirs(SECRETS, mode=0o700, exist_ok=True)
    raw = (json.dumps(data, indent=2) + "\n").encode("utf-8")
    _atomic_write(SETTINGS, raw, mode=0o600)


def set_app_name(name: str) -> None:
    path = os.path.join(LAUNCHER, "config.xml")
    with open(path, encoding="utf-8") as f:
        xml = f.read()
    backup = os.path.join(SECRETS, "config.xml.bak")
    if not os.path.exists(backup):
        shutil.copy(path, backup)
    safe = _xml_text(str(name)[:60])
    xml = re.sub(r"<name>.*?</name>", lambda _m: "<name>%s</name>" % safe, xml, count=1)
    _atomic_write(path, xml.encode("utf-8"))


def set_app_icon(data_url: str) -> None:
    value = str(data_url or "")
    header, _, payload = value.partition(",")
    if header != "data:image/png;base64":
        raise ValueError("icon must be a PNG data URL")
    raw = base64.b64decode(payload, validate=True)
    if len(raw) > MAX_ICON:
        raise ValueError("icon is too large")
    if not raw.startswith(b"\x89PNG\r\n\x1a\n"):
        raise ValueError("icon is not a valid PNG")
    path = os.path.join(LAUNCHER, "icon.png")
    backup = os.path.join(SECRETS, "icon.png.bak")
    if not os.path.exists(backup):
        shutil.copy(path, backup)
    _atomic_write(path, raw)


# ---------------------------------------------------------------- helpers
def computer_ip() -> str:
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("8.8.8.8", 80))
        ip = s.getsockname()[0]
        s.close()
        return ip
    except OSError:
        return ""


def probe_tv(ip: str):
    try:
        with urllib.request.urlopen("http://%s:8001/api/v2/" % ip, timeout=0.8) as r:
            device = json.loads(r.read(65536)).get("device", {})
        return {
            "ip": ip,
            "name": device.get("name") or "Samsung TV",
            "model": device.get("modelName", ""),
            "developerMode": device.get("developerMode", ""),
            "developerIP": device.get("developerIP", ""),
        }
    except Exception:
        return None


def find_tvs():
    ip = computer_ip()
    if not ip:
        return []
    prefix = ip.rsplit(".", 1)[0]
    with ThreadPoolExecutor(64) as pool:
        found = pool.map(probe_tv, ["%s.%d" % (prefix, n) for n in range(1, 255)])
    return [t for t in found if t]


def certificates():
    path = os.path.expanduser("~/tizen-studio-data/profile/profiles.xml")
    try:
        with open(path) as f:
            return re.findall(r'name="([^"]+)"', f.read())
    except OSError:
        return []


def checks() -> dict:
    return {
        "python": sys.version.split()[0],
        "tizen": os.path.exists(TIZEN),
        "sdb": os.path.exists(SDB),
        "computerIp": computer_ip(),
        "profiles": certificates(),
        "settings": read_settings(),
        "appName": "Clean Home",
    }


# ---------------------------------------------------------------- jobs
JOBS = {}
JOBS_LOCK = threading.Lock()


def _run_command(args, env=None):
    proc = subprocess.Popen(
        args,
        cwd=ROOT,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        bufsize=1,
        env={**os.environ, **(env or {})},
    )
    try:
        out, _ = proc.communicate(timeout=JOB_TIMEOUT)
    except subprocess.TimeoutExpired:
        proc.kill()
        out, _ = proc.communicate()
        lines = (out or "").splitlines()
        lines.append("Error: timed out after %s seconds" % JOB_TIMEOUT)
        return False, lines
    return proc.returncode == 0, (out or "").splitlines()


def run_job(commands, env=None, label="") -> str:
    """Run one or more argv lists in order, stopping at the first failure."""
    job_id = secrets.token_hex(6)
    job = {"done": False, "ok": False, "log": [], "label": label}
    with JOBS_LOCK:
        JOBS[job_id] = job

    def work():
        try:
            ok = True
            for args in commands:
                good, lines = _run_command(args, env)
                job["log"].extend(lines[:MAX_LOG_LINES])
                if not good:
                    ok = False
                    break
            job["ok"] = ok
        except Exception as exc:  # noqa: BLE001 - surface it in the log
            job["log"].append("Error: %s" % exc)
        finally:
            job["done"] = True

    threading.Thread(target=work, daemon=True).start()
    return job_id


# ---------------------------------------------------------------- server
class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def _send(self, code, body, ctype="application/json"):
        data = body if isinstance(body, bytes) else body.encode()
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(data)

    def _json(self, obj, code=200):
        self._send(code, json.dumps(obj), "application/json")

    def _authorized(self) -> bool:
        token = self.headers.get("X-Token") or ""
        return bool(token) and hmac.compare_digest(str(token), TOKEN)

    def _origin_ok(self) -> bool:
        host = (self.headers.get("Host") or "").lower()
        if host and host not in ALLOWED_HOSTS:
            return False
        origin = (self.headers.get("Origin") or "").rstrip("/").lower()
        if origin and origin not in ALLOWED_ORIGINS:
            return False
        return True

    def _file(self, path, ctype):
        if path and os.path.exists(path):
            with open(path, "rb") as f:
                self._send(200, f.read(), ctype)
            return True
        self._send(404, b"not found", "text/plain; charset=utf-8")
        return False

    def do_GET(self):
        path = urlparse(self.path).path
        if path == "/":
            return self._file(os.path.join(INSTALLER, "index.html"), "text/html; charset=utf-8")
        if path == "/bg":
            return self._file(BG, "image/jpeg")
        if path == "/appicon":
            return self._file(os.path.join(LAUNCHER, "icon.png"), "image/png")
        if path.startswith("/installer/"):
            name = os.path.basename(path)
            ctype = "text/css" if name.endswith(".css") else "application/javascript"
            return self._file(os.path.join(INSTALLER, name), ctype)
        if not self._authorized():
            return self._json({"error": "token"}, 403)
        if path == "/api/state":
            return self._json(checks())
        if path == "/api/scan":
            return self._json({"tvs": find_tvs(), "computerIp": computer_ip()})
        if path == "/api/job":
            query = parse_qs(urlparse(self.path).query)
            job = JOBS.get(query.get("id", [""])[0])
            return self._json(job or {"error": "not found"}, 200 if job else 404)
        return self._json({"error": "not found"}, 404)

    def do_POST(self):
        path = urlparse(self.path).path
        try:
            length = int(self.headers.get("Content-Length", 0))
        except (TypeError, ValueError):
            length = 0
        if length < 0 or length > MAX_BODY:
            return self._json({"error": "request too large"}, 413)
        if not self._authorized() or not self._origin_ok():
            return self._json({"error": "token"}, 403)
        try:
            body = json.loads(self.rfile.read(length) or b"{}")
        except ValueError:
            return self._json({"error": "invalid json"}, 400)
        if not isinstance(body, dict):
            return self._json({"error": "expected an object"}, 400)

        if path == "/api/settings":
            patch = {}
            try:
                if "name" in body:
                    patch["name"] = str(body["name"])[:60]
                if "tvIp" in body:
                    raw = str(body["tvIp"] or "").strip()
                    patch["tvIp"] = validate_ip(raw) if raw else ""
                if "profile" in body:
                    raw = str(body["profile"] or "").strip()
                    patch["profile"] = validate_profile(raw) if raw else ""
                if "familyDir" in body:
                    raw = str(body["familyDir"] or "").strip()
                    patch["familyDir"] = validate_family_dir(raw) if raw else ""
            except ValueError as exc:
                return self._json({"error": str(exc)}, 400)
            data = read_settings()
            data.update(patch)
            write_settings(data)
            if patch.get("name"):
                set_app_name(patch["name"])
            return self._json({"ok": True, "settings": data})

        if path == "/api/icon":
            if not body.get("data"):
                return self._json({"error": "no data"}, 400)
            try:
                set_app_icon(body["data"])
            except (ValueError, binascii.Error) as exc:
                return self._json({"error": str(exc)}, 400)
            return self._json({"ok": True})

        if path == "/api/connect":
            try:
                ip = validate_ip(body.get("ip") or "")
            except ValueError as exc:
                return self._json({"error": str(exc)}, 400)
            out = subprocess.run(
                [SDB, "connect", "%s:26101" % ip], capture_output=True, text=True, timeout=30
            )
            devices = subprocess.run([SDB, "devices"], capture_output=True, text=True, timeout=20)
            return self._json({"ok": "connected" in out.stdout, "log": out.stdout + devices.stdout})

        if path == "/api/install":
            try:
                ip = validate_ip(body.get("ip") or "")
                raw_profile = str(body.get("profile") or "").strip()
                if not raw_profile:
                    known = certificates()
                    raw_profile = known[0] if known else ""
                profile = validate_profile(raw_profile)
                family_dir = family_dir_or_default(body.get("familyDir") or "")
            except ValueError as exc:
                return self._json({"error": str(exc)}, 400)
            commands = [
                [SDB, "connect", "%s:26101" % ip],
                ["bash", os.path.join(ROOT, "tools", "deploy-launcher.sh")],
            ]
            return self._json({
                "job": run_job(
                    commands,
                    env={"PROFILE": profile, "CLEANHOME_FAMILY_DIR": family_dir},
                    label="install",
                )
            })

        if path == "/api/backup":
            return self._json({"error": "backup is not part of the standalone edition"}, 410)

        if path == "/api/open":
            proc = subprocess.run(
                [TIZEN, "run", "-p", PACKAGE_ID], capture_output=True, text=True, timeout=30,
                env={**os.environ, "PATH": os.path.expanduser("~/tizen-studio/tools") + ":" + os.path.expanduser("~/tizen-studio/tools/ide/bin") + ":" + os.environ.get("PATH", "")},
            )
            return self._json({"ok": proc.returncode == 0, "log": proc.stdout + proc.stderr})

        return self._json({"error": "not found"}, 404)


def main():
    url = "http://127.0.0.1:%d/?t=%s" % (PORT, TOKEN)
    print("Clean Home installer: %s" % url, flush=True)
    print("Local only. Ctrl+C stops it.", flush=True)
    try:
        import webbrowser

        webbrowser.open(url)
    except Exception:  # noqa: BLE001
        pass
    with ThreadingHTTPServer(("127.0.0.1", PORT), Handler) as httpd:
        httpd.serve_forever()


if __name__ == "__main__":
    main()
