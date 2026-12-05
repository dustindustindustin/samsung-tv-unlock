"""Read-only device snapshot. No system-state writes.

If a direct pull is denied, the adapter may stage a temporary copy under the
TV's SDK staging directory and removes it in a ``finally`` block.
"""
from __future__ import annotations

import hashlib
import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Protocol

from . import __version__, baseline, guards, schema
from .sdb import DB_PATH, DB_SIDECARS

REQUIRED_VCONF = (
    "db/appfw/home_appid",
    "db/appfw/booting_appid_backup",
    "db/first_screen/type",
)
OPTIONAL_VCONF = (
    "db/appfw/startup_appid",
    "db/menu/smart_hub/ontvsetting/auto_start",
)
# Persist only facts needed for diagnosis; never identity/MAC/IP/DUID fields.
API_DEVICE_FIELDS = (
    "modelName", "model", "firmwareVersion", "OS", "resolution",
    "networkType", "countryCode", "description", "type", "Language",
)
API_TOP_FIELDS = ("name", "type", "version", "remote")


class ProbeError(RuntimeError):
    """The snapshot could not be captured safely."""


class ProbeAdapter(Protocol):
    def api_v2(self) -> dict: ...
    def sdb_version(self) -> str: ...
    def capability(self) -> str: ...
    def firmware(self) -> str: ...
    def tizen_release(self) -> str: ...
    def duid(self) -> str: ...
    def vconf_get(self, key: str) -> str: ...
    def pull(self, remote: str, local: Path) -> None: ...
    def app_list(self) -> str: ...


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with Path(path).open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def _write_json(path: Path, value) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, indent=2) + "\n", encoding="utf-8")


def public_api_summary(api: dict) -> dict:
    """Reduce api/v2 to the device facts this project needs.

    The raw response also carries DUID/UUID, IP, SSID and MAC-like fields; a
    recovery snapshot must not become an identity dump.
    """
    device = api.get("device") if isinstance(api, dict) else {}
    device = device if isinstance(device, dict) else {}
    summary = {
        "device": {
            key: device[key] for key in API_DEVICE_FIELDS if key in device
        }
    }
    for key in API_TOP_FIELDS:
        if isinstance(api, dict) and key in api:
            summary[key] = api[key]
    return summary


def _file_hashes(root: Path) -> dict[str, dict]:
    files = {}
    for path in sorted(root.rglob("*")):
        if not path.is_file() or path.name == "SHA256SUMS":
            continue
        relative = path.relative_to(root).as_posix()
        files[relative] = {"sha256": sha256(path), "size": path.stat().st_size}
    return files


def collect(
    adapter: ProbeAdapter,
    out_dir: Path,
    *,
    app_id: str = guards.DEFAULT_APP_ID,
    firmware_override: str = "",
) -> dict:
    """Capture a read-only snapshot and return its manifest.

    The output directory must not already exist. If a required value is
    missing, the snapshot is left in place for inspection and ProbeError is
    raised.
    """
    out = Path(out_dir)
    if out.exists():
        raise ProbeError(f"output directory already exists: {out}")
    guards.check_app_id(app_id)

    api = adapter.api_v2()
    device_api = api.get("device") or {}
    model = str(device_api.get("modelName") or "").strip()
    firmware = firmware_override.strip() or str(adapter.firmware()).strip()
    if not firmware or firmware.lower() == "unknown":
        raise ProbeError(
            "firmware is unknown; read it from the TV menu and pass --firmware"
        )

    facts = guards.DeviceFacts(
        model=model,
        firmware=firmware,
        duid=str(adapter.duid()).strip(),
        tizen=str(adapter.tizen_release()).strip(),
        sdb_version=str(adapter.sdb_version()).strip(),
    )
    guards.check_device(facts, strict=False)

    out.mkdir(parents=True)
    (out / "tv").mkdir()
    db_dir = out / "db"
    db_dir.mkdir()

    database = db_dir / "app-context.db"
    adapter.pull(DB_PATH, database)
    pulled_sidecars = []
    sidecar_errors = []
    for suffix in DB_SIDECARS:
        target = db_dir / ("app-context.db" + suffix)
        try:
            adapter.pull(DB_PATH + suffix, target)
            pulled_sidecars.append(suffix)
        except Exception:
            sidecar_errors.append(suffix)

    with schema.open_readonly(database) as connection:
        integrity = schema.integrity_check(connection)
        journal_mode = str(
            connection.execute("PRAGMA journal_mode").fetchone()[0]
        ).lower()
        report = baseline.build_baseline(connection, facts, app_id=app_id)
        baseline.set_provenance(
            report,
            source="probe",
            verified=True,
            database_sha256=sha256(database),
        )
        schema_dump = {
            table: schema.columns(connection, table)
            for table in schema.table_names(connection)
        }
    if journal_mode == "wal" and "-wal" in sidecar_errors:
        raise ProbeError(
            "database is in WAL mode but the -wal sidecar could not be captured"
        )

    baseline.write_baseline(out / "baseline.json", report)
    _write_json(db_dir / "schema.json", schema_dump)
    _write_json(db_dir / "key_filter.json", report["key_filter"])
    _write_json(db_dir / "managed_app.json", report["managed_app"])

    vconf: dict[str, str | None] = {}
    vconf_unavailable: list[str] = []
    for key in REQUIRED_VCONF:
        try:
            value = str(adapter.vconf_get(key)).strip()
        except Exception:
            vconf[key] = None
            vconf_unavailable.append(key)
            continue
        if not value:
            raise ProbeError(f"vconf {key} is empty; refusing to continue")
        vconf[key] = value
    for key in OPTIONAL_VCONF:
        try:
            value = str(adapter.vconf_get(key)).strip()
        except Exception:
            value = ""
        vconf[key] = value or None
    _write_json(out / "vconf.json", vconf)

    _write_json(out / "tv" / "api-v2.json", public_api_summary(api))
    app_list = str(adapter.app_list()).strip()
    if app_list:
        (out / "tv" / "app-list.txt").write_text(app_list + "\n", encoding="utf-8")
    try:
        capability = str(adapter.capability()).strip()
    except Exception:
        capability = ""

    device = {
        "model": facts.model,
        "firmware": facts.firmware,
        "duid": facts.duid,
        "tizen": facts.tizen,
        "sdb_version": facts.sdb_version,
        "api_firmware": device_api.get("firmwareVersion"),
        "firmware_source": "operator" if firmware_override else "device",
        "vconf_status": "unavailable" if vconf_unavailable else "captured",
        "vconf_unavailable": vconf_unavailable,
        "capability": capability,
    }
    _write_json(out / "device.json", device)

    manifest = {
        "schema_version": 1,
        "checksum_version": 2,
        "tool": "cleanhome-home",
        "tool_version": __version__,
        "captured_utc": datetime.now(timezone.utc).isoformat(),
        "device": device,
        "database": {
            "path": DB_PATH,
            "sha256": sha256(database),
            "integrity": integrity,
            "schema_hash": report["schema_hash"],
            "sidecars": pulled_sidecars,
            "sidecar_errors": sidecar_errors,
            "home_rule": guards.select_home_rule(report),
        },
        "vconf": vconf,
        "files": _file_hashes(out),
    }
    _write_json(out / "MANIFEST.json", manifest)

    lines = []
    for relative, info in _file_hashes(out).items():
        lines.append(f"{info['sha256']}  {relative}")
    (out / "SHA256SUMS").write_text("\n".join(lines) + "\n", encoding="utf-8")
    return manifest


def _safe_relative(value: str) -> bool:
    path = Path(str(value))
    return bool(value) and not path.is_absolute() and ".." not in path.parts


def _read_sums(path: Path) -> tuple[dict[str, str], list[str]]:
    """Parse a SHA256SUMS file. Returns (entries, problems)."""
    entries: dict[str, str] = {}
    problems: list[str] = []
    if not path.is_file():
        return entries, [f"missing {path}"]
    for number, line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):
        if not line.strip():
            continue
        parts = line.split(None, 1)
        if len(parts) != 2 or len(parts[0]) != 64:
            problems.append(f"{path.name}:{number}: malformed checksum line")
            continue
        digest, relative = parts[0].lower(), parts[1].lstrip("*").strip()
        if not _safe_relative(relative):
            problems.append(f"{path.name}:{number}: unsafe path {relative!r}")
            continue
        entries[relative] = digest
    return entries, problems


def verify_snapshot(out_dir: Path) -> list[str]:
    """Re-check the checksum file, every recorded hash, and DB integrity."""
    out = Path(out_dir)
    errors: list[str] = []
    manifest_path = out / "MANIFEST.json"
    if not manifest_path.is_file():
        return [f"missing {manifest_path}"]
    try:
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    except (OSError, ValueError) as exc:
        return [f"cannot read manifest: {exc}"]

    files = manifest.get("files")
    if not isinstance(files, dict) or not files:
        errors.append("manifest has no file hashes")
        files = {}
    sums, sum_problems = _read_sums(out / "SHA256SUMS")
    errors.extend(sum_problems)
    for relative in files:
        if relative not in sums:
            errors.append(f"{relative} is not covered by SHA256SUMS")
    if manifest.get("checksum_version", 1) >= 2 and "MANIFEST.json" not in sums:
        errors.append("MANIFEST.json is not covered by SHA256SUMS")

    for relative, info in files.items():
        if not _safe_relative(str(relative)):
            errors.append(f"unsafe path in manifest: {relative!r}")
            continue
        if not isinstance(info, dict):
            errors.append(f"malformed hash entry: {relative!r}")
            continue
        path = out / relative
        if not path.is_file():
            errors.append(f"missing file: {relative}")
            continue
        if sha256(path) != info.get("sha256"):
            errors.append(f"hash mismatch: {relative}")
    for relative, digest in sums.items():
        path = out / relative
        if not path.is_file():
            errors.append(f"missing checksummed file: {relative}")
        elif sha256(path) != digest:
            errors.append(f"hash mismatch: {relative}")

    database = out / "db" / "app-context.db"
    if not database.is_file():
        errors.append("missing captured database")
        return errors
    try:
        with schema.open_readonly(database) as connection:
            schema.integrity_check(connection)
            actual = schema.schema_fingerprint(connection)
        if actual != manifest.get("database", {}).get("schema_hash"):
            errors.append("schema fingerprint differs from the manifest")
    except Exception as exc:
        errors.append(f"database check failed: {exc}")
    return errors
