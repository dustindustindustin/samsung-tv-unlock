"""Host-side go/no-go analysis of a captured snapshot.

This module is read-only. It consumes a snapshot that ``home probe`` already
captured, never contacts the TV, and never modifies the snapshot. Its job is to
turn the raw snapshot into the decision the owner has to make before H2: is this
device, schema, rule, and vconf baseline safe to touch?
"""
from __future__ import annotations

import json
from dataclasses import dataclass, field
from pathlib import Path

from . import guards, probe, schema

REQUIRED_VCONF = probe.REQUIRED_VCONF
OPTIONAL_VCONF = probe.OPTIONAL_VCONF


class PreflightError(RuntimeError):
    """The snapshot is too incomplete to analyse."""


def _load_json(path: Path) -> dict:
    try:
        value = json.loads(Path(path).read_text(encoding="utf-8"))
    except FileNotFoundError as exc:
        raise PreflightError(f"missing {Path(path).name}") from exc
    except (OSError, ValueError) as exc:
        raise PreflightError(f"cannot read {Path(path).name}: {exc}") from exc
    if not isinstance(value, dict):
        raise PreflightError(f"{Path(path).name} is not an object")
    return value


@dataclass
class PreflightReport:
    snapshot: str
    allowed: bool = False
    blockers: list[str] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)
    device: dict = field(default_factory=dict)
    database: dict = field(default_factory=dict)
    routing: dict = field(default_factory=dict)
    cold_boot: dict = field(default_factory=dict)
    vconf: dict = field(default_factory=dict)
    home_rule: dict | None = None
    managed_app: list[dict] = field(default_factory=list)

    def as_dict(self) -> dict:
        return {
            "snapshot": self.snapshot,
            "allowed": self.allowed,
            "blockers": self.blockers,
            "warnings": self.warnings,
            "device": self.device,
            "database": self.database,
            "routing": self.routing,
            "cold_boot": self.cold_boot,
            "vconf": self.vconf,
            "home_rule": self.home_rule,
            "managed_app": self.managed_app,
        }


def _home_rules(report: dict) -> list[dict]:
    rows = report.get("key_filter")
    if not isinstance(rows, list):
        raise PreflightError("baseline.json has no key_filter rows")
    return guards.home_rows(report)


def build(snapshot: Path) -> PreflightReport:
    """Analyse ``snapshot`` and return a structured go/no-go report."""
    snapshot = Path(snapshot)
    out = PreflightReport(snapshot=str(snapshot))

    hash_errors = probe.verify_snapshot(snapshot)
    out.blockers.extend(hash_errors)

    manifest = _load_json(snapshot / "MANIFEST.json")
    baseline = _load_json(snapshot / "baseline.json")
    device = _load_json(snapshot / "device.json")
    vconf = _load_json(snapshot / "vconf.json")

    out.device = {
        "model": device.get("model"),
        "firmware": device.get("firmware"),
        "duid": device.get("duid"),
        "tizen": device.get("tizen"),
        "sdb_version": device.get("sdb_version"),
        "firmware_source": device.get("firmware_source"),
        "vconf_status": device.get("vconf_status"),
    }
    out.vconf = {key: vconf.get(key) for key in (*REQUIRED_VCONF, *OPTIONAL_VCONF)}

    facts = guards.DeviceFacts(
        model=str(device.get("model") or ""),
        firmware=str(device.get("firmware") or ""),
        duid=str(device.get("duid") or ""),
        tizen=str(device.get("tizen") or ""),
        sdb_version=str(device.get("sdb_version") or ""),
    )
    try:
        guards.check_device(facts, strict=True)
    except guards.GuardError as exc:
        out.blockers.append(str(exc))

    database = manifest.get("database") or {}
    schema_hash = str(database.get("schema_hash") or "")
    out.database = {
        "path": database.get("path"),
        "sha256": database.get("sha256"),
        "integrity": database.get("integrity"),
        "schema_hash": schema_hash,
        "sidecars": list(database.get("sidecars") or []),
        "sidecar_errors": list(database.get("sidecar_errors") or []),
    }
    if len(schema_hash) != 64:
        out.blockers.append("manifest has no 64-character schema hash")
    if baseline.get("schema_hash") != schema_hash:
        out.blockers.append("baseline schema hash differs from the captured database")
    if database.get("integrity") != "ok":
        out.blockers.append("captured database did not pass integrity_check")

    for key in ("model", "firmware"):
        if baseline.get(key) != device.get(key):
            out.blockers.append(f"baseline {key} differs from the captured device")

    try:
        provenance = guards.check_provenance(baseline)
    except guards.GuardError as exc:
        out.blockers.append(str(exc))
    else:
        if provenance is None:
            out.warnings.append(
                "baseline has no provenance; rebuild it from this snapshot with "
                "`home baseline --snapshot` before H3"
            )
        else:
            recorded_db = str(provenance.get("database_sha256") or "")
            if recorded_db and recorded_db != database.get("sha256"):
                out.blockers.append(
                    "baseline provenance database hash differs from the manifest"
                )
            recorded_schema = str(provenance.get("schema_hash") or "")
            if recorded_schema and recorded_schema != schema_hash:
                out.blockers.append(
                    "baseline provenance schema hash differs from the manifest"
                )

    database_path = snapshot / "db" / "app-context.db"
    try:
        with schema.open_readonly(database_path) as connection:
            captured_rows = {
                table: schema.table_rows(connection, table)
                for table in ("key_filter", "managed_app")
            }
    except Exception as exc:
        out.blockers.append(
            f"cannot read the captured database for baseline binding: {exc}"
        )
    else:
        for table in ("key_filter", "managed_app"):
            if baseline.get(table) != captured_rows[table]:
                out.blockers.append(
                    f"baseline {table} rows differ from the captured database"
                )

    sidecars = set(out.database["sidecars"])
    if {"-wal", "-journal"} & sidecars:
        out.warnings.append(
            "snapshot contains a WAL or journal; the transformer normalizes a "
            "copy, but a quiesced capture is safer for the restore drill"
        )
    sidecar_errors = set(out.database["sidecar_errors"])
    if sidecar_errors:
        out.warnings.append(
            "sidecar pull failed for: " + ", ".join(sorted(sidecar_errors))
        )

    app_id = str(baseline.get("app_id") or guards.DEFAULT_APP_ID)
    try:
        guards.check_app_id(app_id)
    except guards.GuardError as exc:
        out.blockers.append(str(exc))

    app_list_path = snapshot / "tv" / "app-list.txt"
    listed: bool | None = None
    if app_list_path.is_file():
        listing = app_list_path.read_text(encoding="utf-8", errors="replace")
        listed = app_id.split(".")[0] in listing
    out.device["app_id"] = app_id
    out.device["app_installed"] = listed
    if listed is False:
        out.warnings.append(
            f"the launcher package {app_id.split('.')[0]!r} is not in the captured "
            "app list; install it before H3"
        )

    rules = _home_rules(baseline)
    unconditional = [row for row in rules if guards.is_unconditional_home(row)]
    try:
        stock_rule = guards.check_baseline(baseline)
    except guards.GuardError as exc:
        out.blockers.append(str(exc))
        out.home_rule = unconditional[0] if len(unconditional) == 1 else None
    else:
        out.home_rule = unconditional[0]
        if stock_rule.target_selector != f"package:{guards.STOCK_HOME_APPID}":
            out.warnings.append(
                "the Home rule is not the stock Smart Hub target; it may already "
                "be changed"
            )

    conditional = [row for row in rules if not guards.is_unconditional_home(row)]
    if conditional:
        owners = ", ".join(sorted({str(row.get("appid")) for row in conditional}))
        out.warnings.append(
            f"{len(conditional)} conditional {guards.HOME_KEY} rule(s) also present "
            f"({owners}); conditional rules are not the normal Home route"
        )

    managed = baseline.get("managed_app")
    if not isinstance(managed, list):
        out.blockers.append("baseline.json has no managed_app rows")
        managed = []
    out.managed_app = [row for row in managed if isinstance(row, dict)]
    own_rows = [row for row in out.managed_app if row.get("appid") == app_id]
    if len(own_rows) > 1:
        out.blockers.append(f"managed_app has {len(own_rows)} rows for {app_id}")
    if own_rows and own_rows[0].get("ui_type") not in (None, ""):
        out.blockers.append(
            f"managed_app {app_id} has a non-NULL ui_type; a full-screen app needs NULL"
        )

    if out.home_rule is not None:
        out.routing = {
            "mechanism": "key_filter",
            "key": guards.HOME_KEY,
            "current_target": out.home_rule.get("target_selector"),
            "current_args": out.home_rule.get("args"),
            "expected_stock_target": f"package:{guards.STOCK_HOME_APPID}",
            "vconf_home_appid": vconf.get("db/appfw/home_appid"),
        }
        if out.home_rule.get("appid") != guards.STOCK_HOME_APPID:
            out.routing["owner"] = out.home_rule.get("appid")
    else:
        out.routing = {
            "mechanism": "unresolved",
            "key": guards.HOME_KEY,
            "reason": "no single unconditional XF86Home rule in the captured "
            "key_filter",
            "vconf_home_appid": vconf.get("db/appfw/home_appid"),
        }

    vconf_home = str(vconf.get("db/appfw/home_appid") or "").strip()
    if vconf_home and vconf_home != "org.tizen.tv-viewer":
        out.warnings.append(
            f"vconf db/appfw/home_appid is {vconf_home!r}, not the stock viewer; "
            "investigate before choosing the routing mechanism"
        )

    missing_vconf = [
        key for key in REQUIRED_VCONF if not str(vconf.get(key) or "").strip()
    ]
    out.device["vconf_available"] = not missing_vconf
    vconf_unreadable = str(device.get("vconf_status") or "captured") == "unavailable"
    if missing_vconf:
        if vconf_unreadable and out.routing.get("mechanism") == "key_filter":
            out.warnings.append(
                "vconf could not be read on this firmware (the sdb shell channel "
                "is closed); routing evidence comes from key_filter"
            )
            out.warnings.append(
                "required vconf values were not captured: "
                + ", ".join(missing_vconf)
            )
        else:
            for key in missing_vconf:
                out.blockers.append(f"required vconf value is empty: {key}")

    startup = str(vconf.get("db/appfw/startup_appid") or "").strip()
    out.cold_boot = {
        "startup_appid_present": bool(startup),
        "startup_appid": startup or None,
        "home_appid": vconf.get("db/appfw/home_appid"),
        "booting_appid_backup": vconf.get("db/appfw/booting_appid_backup"),
        "first_screen_type": vconf.get("db/first_screen/type"),
        "status": (
            "cold-boot key present; behaviour still needs a physical test"
            if startup
            else (
                "unknown: vconf could not be read (shell closed); a wall power "
                "cycle must be tested physically"
                if vconf_unreadable
                else "unknown: startup_appid is absent or empty; expect the stock "
                "viewer on a wall power cycle"
            )
        ),
    }

    out.blockers = list(dict.fromkeys(out.blockers))
    out.warnings = list(dict.fromkeys(out.warnings))
    out.allowed = not out.blockers
    return out


def format_report(report: PreflightReport) -> str:
    """Render a short operator-facing summary."""
    lines = [
        f"snapshot: {report.snapshot}",
        f"device:   {report.device.get('model')} / {report.device.get('firmware')}",
        f"database: {report.database.get('sha256')}",
        f"routing:  {report.routing.get('mechanism')}",
        f"cold boot: {report.cold_boot.get('status')}",
        "",
    ]
    if report.allowed:
        lines.append("verdict: GO for the backup gate (read-only facts look usable)")
    else:
        lines.append("verdict: NO-GO")
    for blocker in report.blockers:
        lines.append(f"  blocker: {blocker}")
    for warning in report.warnings:
        lines.append(f"  warning: {warning}")
    return "\n".join(lines)
