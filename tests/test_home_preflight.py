"""Tests for the host-side preflight report. No TV required."""
import hashlib
import json
import sqlite3
import tempfile
import unittest
from pathlib import Path

from home import preflight, probe
from tests.home_fixtures import FakeAdapter, make_db


def collect(root: Path, database: Path, **adapter_kwargs) -> Path:
    snapshot = root / "snapshot"
    probe.collect(FakeAdapter(database, **adapter_kwargs), snapshot)
    return snapshot


def rewrite_with_valid_hashes(snapshot: Path, relative: str, data: bytes) -> None:
    """Replace a snapshot file and make its checksums self-consistent.

    This simulates a tampered capture that still passes the hash gate, so tests
    can exercise the semantic baseline bindings behind it.
    """
    (snapshot / relative).write_bytes(data)
    manifest_path = snapshot / "MANIFEST.json"
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    manifest["files"][relative] = {
        "sha256": hashlib.sha256(data).hexdigest(),
        "size": len(data),
    }
    manifest_path.write_text(
        json.dumps(manifest, indent=2) + "\n", encoding="utf-8"
    )
    lines = []
    for name in manifest["files"]:
        payload = (snapshot / name).read_bytes()
        lines.append(f"{hashlib.sha256(payload).hexdigest()}  {name}")
    manifest_hash = hashlib.sha256(manifest_path.read_bytes()).hexdigest()
    lines.append(f"{manifest_hash}  MANIFEST.json")
    (snapshot / "SHA256SUMS").write_text("\n".join(lines) + "\n", encoding="utf-8")


class PreflightTests(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.root = Path(self._tmp.name)
        self.database = make_db(self.root / "app-context.db")

    def tearDown(self):
        self._tmp.cleanup()

    def test_clean_snapshot_is_go(self):
        snapshot = collect(self.root, self.database)
        report = preflight.build(snapshot)
        self.assertTrue(report.allowed, report.blockers)
        self.assertEqual(report.blockers, [])
        self.assertEqual(report.routing["mechanism"], "key_filter")
        self.assertFalse(report.cold_boot["startup_appid_present"])
        self.assertIsNone(report.cold_boot["startup_appid"])
        self.assertEqual(report.home_rule["key"], "XF86Home")

    def test_baseline_model_mismatch_is_a_blocker(self):
        snapshot = collect(self.root, self.database)
        baseline = json.loads(
            (snapshot / "baseline.json").read_text(encoding="utf-8")
        )
        baseline["model"] = "UA65AU8000UXKE"
        rewrite_with_valid_hashes(
            snapshot,
            "baseline.json",
            (json.dumps(baseline, indent=2) + "\n").encode("utf-8"),
        )
        report = preflight.build(snapshot)
        self.assertFalse(report.allowed)
        self.assertTrue(
            any("baseline model differs" in item for item in report.blockers)
        )

    def test_baseline_rows_mismatch_is_a_blocker(self):
        snapshot = collect(self.root, self.database)
        baseline = json.loads(
            (snapshot / "baseline.json").read_text(encoding="utf-8")
        )
        baseline["key_filter"][0]["args"] = "entry_point:elsewhere"
        rewrite_with_valid_hashes(
            snapshot,
            "baseline.json",
            (json.dumps(baseline, indent=2) + "\n").encode("utf-8"),
        )
        report = preflight.build(snapshot)
        self.assertFalse(report.allowed)
        self.assertTrue(
            any(
                "baseline key_filter rows differ" in item
                for item in report.blockers
            )
        )

    def test_baseline_provenance_database_mismatch_is_a_blocker(self):
        snapshot = collect(self.root, self.database)
        baseline = json.loads(
            (snapshot / "baseline.json").read_text(encoding="utf-8")
        )
        baseline["provenance"]["database_sha256"] = "0" * 64
        rewrite_with_valid_hashes(
            snapshot,
            "baseline.json",
            (json.dumps(baseline, indent=2) + "\n").encode("utf-8"),
        )
        report = preflight.build(snapshot)
        self.assertFalse(report.allowed)
        self.assertTrue(
            any("provenance database hash" in item for item in report.blockers)
        )

    def test_legacy_baseline_without_provenance_is_a_warning(self):
        snapshot = collect(self.root, self.database)
        baseline = json.loads(
            (snapshot / "baseline.json").read_text(encoding="utf-8")
        )
        baseline.pop("provenance")
        rewrite_with_valid_hashes(
            snapshot,
            "baseline.json",
            (json.dumps(baseline, indent=2) + "\n").encode("utf-8"),
        )
        report = preflight.build(snapshot)
        self.assertTrue(report.allowed, report.blockers)
        self.assertTrue(
            any("no provenance" in item for item in report.warnings)
        )

    def test_reports_a_present_cold_boot_key(self):
        snapshot = collect(
            self.root,
            self.database,
            vconf={"db/appfw/startup_appid": "org.tizen.tv-viewer"},
        )
        report = preflight.build(snapshot)
        self.assertTrue(report.cold_boot["startup_appid_present"])
        self.assertIn("physical test", report.cold_boot["status"])

    def test_wrong_model_is_a_blocker(self):
        snapshot = collect(self.root, self.database, model="UA65AU8000UXKE")
        report = preflight.build(snapshot)
        self.assertFalse(report.allowed)
        self.assertTrue(any("unsupported model" in item for item in report.blockers))

    def test_duplicate_home_rule_is_a_blocker(self):
        connection = sqlite3.connect(self.database)
        connection.execute(
            "INSERT INTO key_filter (appid, key, request, target_selector, args) "
            "VALUES (?, ?, ?, ?, ?)",
            ("com.samsung.tv.csfs", "XF86Home", "launch", "package:other", None),
        )
        connection.commit()
        connection.close()
        snapshot = collect(self.root, self.database)
        report = preflight.build(snapshot)
        self.assertFalse(report.allowed)
        self.assertTrue(any("XF86Home" in item for item in report.blockers))

    def test_missing_home_rule_is_unresolved(self):
        connection = sqlite3.connect(self.database)
        connection.execute("DELETE FROM key_filter WHERE key = 'XF86Home'")
        connection.commit()
        connection.close()
        snapshot = collect(self.root, self.database)
        report = preflight.build(snapshot)
        self.assertFalse(report.allowed)
        self.assertEqual(report.routing["mechanism"], "unresolved")

    def test_conditional_home_rule_is_not_the_route(self):
        database = make_db(self.root / "conditional.db", conditional_home=True)
        snapshot = collect(self.root, database)
        report = preflight.build(snapshot)
        self.assertTrue(report.allowed, report.blockers)
        self.assertEqual(report.routing["mechanism"], "key_filter")
        self.assertEqual(report.home_rule["appid"], "com.samsung.tv.csfs")
        self.assertTrue(
            any("conditional" in item for item in report.warnings)
        )

    def test_unreadable_vconf_is_a_warning_with_key_filter(self):
        snapshot = collect(self.root, self.database, vconf_unavailable=True)
        report = preflight.build(snapshot)
        self.assertTrue(report.allowed, report.blockers)
        self.assertFalse(report.device["vconf_available"])
        self.assertTrue(
            any("vconf could not be read" in item for item in report.warnings)
        )

    def test_empty_vconf_value_is_a_blocker(self):
        snapshot = collect(self.root, self.database)
        vconf = json.loads((snapshot / "vconf.json").read_text(encoding="utf-8"))
        vconf["db/appfw/home_appid"] = ""
        (snapshot / "vconf.json").write_text(
            json.dumps(vconf, indent=2) + "\n", encoding="utf-8"
        )
        report = preflight.build(snapshot)
        self.assertFalse(report.allowed)
        self.assertTrue(
            any("db/appfw/home_appid" in item for item in report.blockers)
        )

    def test_reports_whether_the_launcher_is_listed(self):
        snapshot = collect(self.root, self.database)
        report = preflight.build(snapshot)
        self.assertIs(report.device["app_installed"], False)
        self.assertTrue(
            any("not in the captured app list" in item for item in report.warnings)
        )

    def test_app_install_state_is_unknown_without_a_list(self):
        snapshot = collect(self.root, self.database)
        (snapshot / "tv" / "app-list.txt").unlink()
        report = preflight.build(snapshot)
        self.assertIsNone(report.device["app_installed"])

    def test_report_format_is_operator_readable(self):
        snapshot = collect(self.root, self.database)
        text = preflight.format_report(preflight.build(snapshot))
        self.assertIn("verdict: GO", text)
        self.assertIn("routing:  key_filter", text)
        self.assertIn("cold boot:", text)


if __name__ == "__main__":
    unittest.main()
