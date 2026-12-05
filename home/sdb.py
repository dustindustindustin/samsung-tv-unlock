"""The single place that talks to a TV over sdb.

Phase H0 only needs read operations. The UID-901 helpers are deliberately
fixed templates with allowlisted paths, not a general shell.
"""
from __future__ import annotations

import hashlib
import ipaddress
import json
import os
import re
import shutil
import subprocess
import urllib.request
from pathlib import Path

DB_PATH = "/opt/dbspace/.app-context.db"
DB_SIDECARS = ("-journal", "-wal", "-shm")
STAGE = "/home/owner/share/tmp/sdk_tools/"
STAGE_RE = re.compile(r"^[A-Za-z0-9_.-]{1,80}$")
ALLOWED_VCONF = frozenset(
    {
        "db/appfw/home_appid",
        "db/appfw/booting_appid_backup",
        "db/appfw/startup_appid",
        "db/first_screen/type",
        "db/menu/smart_hub/ontvsetting/auto_start",
    }
)
ALLOWED_DB_PATHS = frozenset(
    {DB_PATH, *(DB_PATH + suffix for suffix in DB_SIDECARS)}
)
FIXED_UID_COMMANDS = frozenset(
    {"id", "uname${IFS}-m", "cat${IFS}/etc/tizen-release", "duid"}
)
ALLOWED_LIST_PATHS = frozenset({"/opt/dbspace", "/opt/dbspace/", DB_PATH})
_UID_COPY_RE = re.compile(
    r"^cp\$\{IFS\}(?P<remote>\S+)\$\{IFS\}"
    + re.escape(STAGE)
    + r"(?P<name>[A-Za-z0-9_.-]{1,80})$"
)
_UID_REMOVE_RE = re.compile(
    r"^rm\$\{IFS\}-f\$\{IFS\}" + re.escape(STAGE) + r"(?P<name>[A-Za-z0-9_.-]{1,80})$"
)


class SdbError(RuntimeError):
    """An sdb command failed or the local tools are missing."""


def find_sdb() -> Path | None:
    roots = []
    if os.environ.get("TIZEN_HOME"):
        roots.append(Path(os.environ["TIZEN_HOME"]))
    roots.extend(
        [
            Path.home() / "tizen-studio",
            Path("C:/tizen-studio"),
        ]
    )
    for root in roots:
        candidate = root / "tools" / "sdb.exe"
        if candidate.is_file():
            return candidate
    found = shutil.which("sdb.exe") or shutil.which("sdb")
    return Path(found) if found else None


def find_tizen() -> Path | None:
    roots = []
    if os.environ.get("TIZEN_HOME"):
        roots.append(Path(os.environ["TIZEN_HOME"]))
    roots.extend(
        [
            Path.home() / "tizen-studio",
            Path("C:/tizen-studio"),
        ]
    )
    for root in roots:
        for name in ("tizen.bat", "tizen"):
            candidate = root / "tools" / "ide" / "bin" / name
            if candidate.is_file():
                return candidate
    found = shutil.which("tizen.bat") or shutil.which("tizen")
    return Path(found) if found else None


def validate_ip(value: str) -> str:
    try:
        address = ipaddress.ip_address(value)
    except ValueError as exc:
        raise SdbError(f"invalid IPv4 address: {value!r}") from exc
    if address.version != 4:
        raise SdbError("only IPv4 addresses are supported")
    if not (address.is_private or address.is_link_local):
        raise SdbError(f"refusing a non-local address: {value!r}")
    return str(address)


def _check_text(value: str, label: str) -> str:
    if not isinstance(value, str) or not value:
        raise SdbError(f"{label} is empty")
    if any(character in value for character in "`\n\r\x00"):
        raise SdbError(f"{label} contains a forbidden character")
    return value


class Sdb:
    def __init__(
        self,
        executable: Path | None = None,
        *,
        host: str | None = None,
        timeout: int = 25,
    ):
        self.executable = Path(executable) if executable else find_sdb()
        if not self.executable or not Path(self.executable).is_file():
            raise SdbError(
                "sdb was not found; install Tizen Studio or set TIZEN_HOME"
            )
        self.host = host
        self.timeout = timeout

    def _run(self, args: list[str], *, timeout: int | None = None) -> str:
        command = [str(self.executable), *args]
        try:
            result = subprocess.run(
                command,
                capture_output=True,
                text=True,
                timeout=timeout or self.timeout,
                check=False,
            )
        except (OSError, subprocess.TimeoutExpired) as exc:
            raise SdbError(f"sdb failed to run: {exc}") from exc
        output = (result.stdout or "") + (result.stderr or "")
        if result.returncode != 0:
            raise SdbError(
                f"sdb {' '.join(args)} failed ({result.returncode}): "
                f"{output.strip()[:400]}"
            )
        return output.strip()

    def connect(self, ip: str) -> None:
        self.host = f"{validate_ip(ip)}:26101"
        self._run(["connect", self.host])

    def _target(self) -> str:
        if not self.host:
            raise SdbError("sdb is not connected to a TV")
        return self.host

    def _device(self, args: list[str], *, timeout: int | None = None) -> str:
        return self._run(["-s", self._target(), *args], timeout=timeout)

    def devices(self) -> str:
        return self._run(["devices"])

    def version(self) -> str:
        return self._run(["version"])

    def capability(self) -> str:
        return self._device(["capability"])

    def _shell(self, *args: str) -> str:
        return self._device(["shell", *args])

    def _pull(self, remote: str, local: Path) -> None:
        local = Path(local)
        local.parent.mkdir(parents=True, exist_ok=True)
        self._device(["pull", remote, str(local)])

    # -- fixed UID-901 read helpers -----------------------------------------
    def _uid(self, command: str) -> str:
        _check_text(command, "uid command")
        # `${IFS}` is the only shell expansion we generate; reject every other
        # shell metacharacter so a caller cannot turn a template into a command.
        probe = command.replace("${IFS}", "")
        if re.search(r"[;&|<>$()`\\\n\r\x00]", probe):
            raise SdbError("uid command contains a forbidden shell character")

        allowed = command in FIXED_UID_COMMANDS
        if command.startswith("vconftool${IFS}get${IFS}"):
            allowed = command.split("${IFS}")[-1] in ALLOWED_VCONF
        elif command.startswith("ls${IFS}-l${IFS}"):
            allowed = command[len("ls${IFS}-l${IFS}"):] in ALLOWED_LIST_PATHS
        else:
            match = _UID_COPY_RE.match(command)
            if match:
                allowed = match.group("remote") in ALLOWED_DB_PATHS and bool(
                    STAGE_RE.fullmatch(match.group("name"))
                )
            match = _UID_REMOVE_RE.match(command)
            if match:
                allowed = bool(STAGE_RE.fullmatch(match.group("name")))
        if not allowed:
            raise SdbError("uid command is not on the fixed allowlist")
        wrapped = "0 appinstall tpk x.tpk`" + command + "`.tpk"
        return self._shell(wrapped)

    def uid_id(self) -> str:
        return self._uid("id")

    def uid_uname(self) -> str:
        return self._uid("uname${IFS}-m")

    def uid_tizen_release(self) -> str:
        return self._uid("cat${IFS}/etc/tizen-release")

    def uid_duid(self) -> str:
        return self._uid("duid")

    def uid_vconf_get(self, key: str) -> str:
        if key not in ALLOWED_VCONF:
            raise SdbError(f"vconf key is not allowlisted: {key!r}")
        return self._uid(f"vconftool${{IFS}}get${{IFS}}{key}").strip()

    def uid_list(self, remote: str) -> str:
        if remote not in {"/opt/dbspace", "/opt/dbspace/", DB_PATH}:
            raise SdbError(f"path is not allowlisted: {remote!r}")
        return self._uid(f"ls${{IFS}}-l${{IFS}}{remote}")

    def _stage_name(self, remote: str) -> str:
        digest = hashlib.sha256(remote.encode("utf-8")).hexdigest()[:16]
        suffix = Path(remote).suffix or ".bin"
        return f"ch_{digest}{suffix}"

    def uid_copy_to_stage(self, remote: str) -> str:
        if remote not in ALLOWED_DB_PATHS:
            raise SdbError(f"database path is not allowlisted: {remote!r}")
        name = self._stage_name(remote)
        if not STAGE_RE.fullmatch(name) or name in {".", ".."} or ".." in name:
            raise SdbError("generated staging name is unsafe")
        self._uid(f"cp${{IFS}}{remote}${{IFS}}{STAGE}{name}")
        return STAGE + name

    def uid_remove_stage(self, name: str) -> None:
        if not STAGE_RE.fullmatch(name) or name in {".", ".."} or ".." in name:
            raise SdbError(f"staging name is unsafe: {name!r}")
        self._uid(f"rm${{IFS}}-f${{IFS}}{STAGE}{name}")

    def pull_protected(self, remote: str, local: Path) -> None:
        """Pull a protected file, staging a UID-901 copy if direct pull fails."""
        try:
            self._pull(remote, local)
            return
        except SdbError:
            pass
        staged = self.uid_copy_to_stage(remote)
        try:
            self._pull(staged, local)
        finally:
            self.uid_remove_stage(Path(staged).name)


class TvProbeAdapter:
    """Read-only adapter used by ``home.probe.collect``."""

    def __init__(self, ip: str, *, sdb: Sdb | None = None):
        self.ip = validate_ip(ip)
        self.sdb = sdb or Sdb()
        self.sdb.connect(self.ip)

    def api_v2(self) -> dict:
        url = f"http://{self.ip}:8001/api/v2/"
        try:
            with urllib.request.urlopen(url, timeout=8) as response:
                return json.loads(response.read().decode("utf-8"))
        except Exception as exc:
            raise SdbError(f"api/v2 is unreachable at {self.ip}: {exc}") from exc

    def sdb_version(self) -> str:
        return self.sdb.version()

    def capability(self) -> str:
        return self.sdb.capability()

    def firmware(self) -> str:
        api = self.api_v2()
        firmware = str((api.get("device") or {}).get("firmwareVersion") or "").strip()
        if firmware and firmware.lower() != "unknown":
            return firmware
        try:
            info = self.sdb._shell("0", "cat /etc/prd_info.ini")
        except SdbError:
            info = ""
        for line in info.splitlines():
            if line.lower().startswith("firmware"):
                return line.split("=", 1)[-1].strip()
        return "Unknown"

    def tizen_release(self) -> str:
        try:
            return self.sdb.uid_tizen_release()
        except SdbError:
            return ""

    def duid(self) -> str:
        try:
            return self.sdb.uid_duid()
        except SdbError:
            return ""

    def vconf_get(self, key: str) -> str:
        return self.sdb.uid_vconf_get(key)

    def pull(self, remote: str, local: Path) -> None:
        self.sdb.pull_protected(remote, local)

    def app_list(self) -> str:
        try:
            return self.sdb._shell("0", "vd_applist")
        except SdbError:
            return ""
