"""Create and verify an offline recovery bundle from a captured snapshot.

Host-side only: this module never contacts the TV. ``home probe`` already
captures the stock database; this bundle is the isolated, restore-ready copy
that makes the two-copy rule real. It is written with restrictive permissions
and its own manifest so a later restore can prove it is the exact backup that
was reviewed.

The bundle deliberately does not include certificates, tokens, or app data.
"""
from __future__ import annotations

import hashlib
import json
import os
import shutil
import sqlite3
from datetime import datetime, timezone
from pathlib import Path

from . import __version__, probe, schema
from .sdb import DB_SIDECARS

BUNDLE_DB = "db/app-context.db"
COPY_FILES = (
    "db/app-context.db",
    "baseline.json",
    "vconf.json",
    "device.json",
    "tv/api-v2.json",
)


class BackupError(RuntimeError):
    """A snapshot or bundle is not safe to use as a recovery point."""


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with Path(path).open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def _write_json(path: Path, value) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, indent=2) + "\n", encoding="utf-8")


def _file_hashes(root: Path, *, include_manifest: bool = False) -> dict[str, dict]:
    """Hash bundle files.

    ``BACKUP.json`` is excluded from its own ``files`` map, but included when
    generating ``SHA256SUMS`` so the manifest is covered by the checksum file.
    """
    excluded = {"SHA256SUMS"} if include_manifest else {"SHA256SUMS", "BACKUP.json"}
    files = {}
    for path in sorted(root.rglob("*")):
        if not path.is_file() or path.name in excluded:
            continue
        relative = path.relative_to(root).as_posix()
        files[relative] = {"sha256": sha256(path), "size": path.stat().st_size}
    return files


def _harden(path: Path) -> None:
    try:
        os.chmod(path, 0o600)
    except OSError:
        pass


def create(snapshot: Path, destination: Path, *, note: str = "") -> dict:
    """Copy a verified snapshot into a standalone recovery bundle.

    ``destination`` must not exist. The source snapshot is never modified.
    """
    snapshot = Path(snapshot)
    destination = Path(destination)

    if destination.exists():
        raise BackupError(f"backup destination already exists: {destination}")

    problems = probe.verify_snapshot(snapshot)
    if problems:
        raise BackupError(
            "refusing to back up an unverified snapshot: " + "; ".join(problems)
        )

    source_db = snapshot / BUNDLE_DB
    if not source_db.is_file():
        raise BackupError(f"snapshot has no database: {source_db}")
    try:
        with schema.open_readonly(source_db) as connection:
            schema.integrity_check(connection)
    except (schema.SchemaError, sqlite3.DatabaseError) as exc:
        raise BackupError(f"snapshot database is not usable: {exc}") from exc

    manifest = json.loads((snapshot / "MANIFEST.json").read_text(encoding="utf-8"))
    source_files = manifest.get("files") or {}

    destination.mkdir(parents=True)
    try:
        copied: list[str] = []
        for relative in COPY_FILES:
            source = snapshot / relative
            if not source.is_file():
                continue
            target = destination / relative
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(source, target)
            expected = source_files.get(relative, {}).get("sha256")
            if expected and sha256(target) != expected:
                raise BackupError(f"copied file differs from snapshot: {relative}")
            _harden(target)
            copied.append(relative)

        sidecars: list[str] = []
        for suffix in DB_SIDECARS:
            source = snapshot / (BUNDLE_DB + suffix)
            if not source.is_file():
                continue
            relative = BUNDLE_DB + suffix
            target = destination / relative
            shutil.copy2(source, target)
            expected = source_files.get(relative, {}).get("sha256")
            if expected and sha256(target) != expected:
                raise BackupError(f"copied sidecar differs from snapshot: {relative}")
            _harden(target)
            sidecars.append(suffix)

        bundle = {
            "schema_version": 1,
            "checksum_version": 2,
            "tool": "cleanhome-home",
            "tool_version": __version__,
            "created_utc": datetime.now(timezone.utc).isoformat(),
            "source_snapshot": str(snapshot),
            "note": note,
            "device": manifest.get("device"),
            "database": {
                "path": BUNDLE_DB,
                "sha256": sha256(destination / BUNDLE_DB),
                "source_sha256": (manifest.get("database") or {}).get("sha256"),
                "integrity": "ok",
                "schema_hash": (manifest.get("database") or {}).get("schema_hash"),
                "sidecars": sidecars,
            },
            "files": _file_hashes(destination),
        }
        if bundle["database"]["sha256"] != bundle["database"]["source_sha256"]:
            raise BackupError("the copied database does not match the snapshot hash")

        _write_json(destination / "BACKUP.json", bundle)
        lines = [
            f"{info['sha256']}  {relative}"
            for relative, info in _file_hashes(destination, include_manifest=True).items()
        ]
        (destination / "SHA256SUMS").write_text("\n".join(lines) + "\n", encoding="utf-8")
        _harden(destination / "SHA256SUMS")
        return bundle
    except Exception:
        shutil.rmtree(destination, ignore_errors=True)
        raise


def verify(directory: Path) -> list[str]:
    """Re-check a bundle's hashes and database integrity. Returns problems."""
    directory = Path(directory)
    errors: list[str] = []
    manifest_path = directory / "BACKUP.json"
    if not manifest_path.is_file():
        return [f"missing {manifest_path}"]
    try:
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    except (OSError, ValueError) as exc:
        return [f"cannot read BACKUP.json: {exc}"]

    files = manifest.get("files")
    if not isinstance(files, dict) or not files:
        errors.append("BACKUP.json has no file hashes")
        files = {}
    sums, sum_problems = probe._read_sums(directory / "SHA256SUMS")
    errors.extend(sum_problems)
    if manifest.get("checksum_version", 1) >= 2 and "BACKUP.json" not in sums:
        errors.append("BACKUP.json is not covered by SHA256SUMS")
    for relative in files:
        if relative not in sums:
            errors.append(f"{relative} is not covered by SHA256SUMS")

    for relative, info in files.items():
        if not probe._safe_relative(str(relative)):
            errors.append(f"unsafe path in manifest: {relative!r}")
            continue
        if not isinstance(info, dict):
            errors.append(f"malformed hash entry: {relative!r}")
            continue
        path = directory / relative
        if not path.is_file():
            errors.append(f"missing file: {relative}")
            continue
        if sha256(path) != info.get("sha256"):
            errors.append(f"hash mismatch: {relative}")
    for relative, digest in sums.items():
        path = directory / relative
        if not path.is_file():
            errors.append(f"missing checksummed file: {relative}")
        elif sha256(path) != digest:
            errors.append(f"hash mismatch: {relative}")

    database = directory / BUNDLE_DB
    if not database.is_file():
        errors.append("missing bundled database")
        return errors
    try:
        with schema.open_readonly(database) as connection:
            schema.integrity_check(connection)
    except (schema.SchemaError, sqlite3.DatabaseError) as exc:
        errors.append(f"database check failed: {exc}")
    else:
        recorded = (manifest.get("database") or {}).get("sha256")
        if recorded and sha256(database) != recorded:
            errors.append("bundled database hash differs from BACKUP.json")

    return errors
