"""Tests for the read-only probe. No TV, sdb, or network required."""
import hashlib
import json
import sqlite3
import tempfile
import unittest
from pathlib import Path

from home import baseline, guards, probe
from tests.home_fixtures import FakeAdapter, make_db


class ProbeTests(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.root = Path(self._tmp.name)
        self.database = make_db(self.root / "app-context.db")
        self.adapter = FakeAdapter(self.database)
        self.out = self.root / "snapshot"

    def tearDown(self):
        self._tmp.cleanup()

    def test_collects_a_clean_snapshot(self):
        manifest = probe.collect(self.adapter, self.out)
        self.assertEqual(manifest["device"]["model"], "QN85Q70AAFXZA")
        self.assertEqual(manifest["device"]["firmware"], "T-NKM2AKUC-2310.0")
        self.assertEqual(
            manifest["database"]["home_rule"]["target_selector"],
            "package:com.samsung.tv.csfs",
        )
        self.assertEqual(manifest["vconf"]["db/appfw/home_appid"], "org.tizen.tv-viewer")
        self.assertIsNone(manifest["vconf"]["db/appfw/startup_appid"])

        self.assertTrue((self.out / "baseline.json").is_file())
        self.assertTrue((self.out / "device.json").is_file())
        self.assertTrue((self.out / "db" / "schema.json").is_file())
        self.assertTrue((self.out / "tv" / "api-v2.json").is_file())
        self.assertTrue((self.out / "SHA256SUMS").is_file())
        self.assertEqual(probe.verify_snapshot(self.out), [])

        baseline = json.loads((self.out / "baseline.json").read_text(encoding="utf-8"))
        self.assertEqual(baseline["model"], "QN85Q70AAFXZA")
        self.assertEqual(baseline["app_id"], guards.DEFAULT_APP_ID)

    def test_probe_baseline_records_verified_provenance(self):
        probe.collect(self.adapter, self.out)
        report = json.loads(
            (self.out / "baseline.json").read_text(encoding="utf-8")
        )
        provenance = report["provenance"]
        self.assertEqual(provenance["source"], "probe")
        self.assertTrue(provenance["verified"])
        self.assertEqual(len(provenance["database_sha256"]), 64)

    def test_baseline_from_snapshot_is_bound_to_the_snapshot(self):
        manifest = probe.collect(self.adapter, self.out)
        report = baseline.baseline_from_snapshot(self.out)
        self.assertEqual(report["model"], manifest["device"]["model"])
        self.assertEqual(report["firmware"], manifest["device"]["firmware"])
        provenance = report["provenance"]
        self.assertEqual(provenance["source"], "snapshot")
        self.assertTrue(provenance["verified"])
        self.assertEqual(
            provenance["database_sha256"], manifest["database"]["sha256"]
        )
        self.assertEqual(len(provenance["manifest_sha256"]), 64)

    def test_baseline_from_snapshot_refuses_a_different_app_id(self):
        probe.collect(self.adapter, self.out)
        with self.assertRaises(guards.GuardError):
            baseline.baseline_from_snapshot(
                self.out, app_id="otherpkg01.Launcher"
            )

    def test_baseline_from_snapshot_refuses_a_tampered_capture(self):
        probe.collect(self.adapter, self.out)
        database = self.out / "db" / "app-context.db"
        database.write_bytes(database.read_bytes() + b"\x00")
        with self.assertRaises(guards.GuardError):
            baseline.baseline_from_snapshot(self.out)

    def test_does_not_collect_secrets(self):
        probe.collect(self.adapter, self.out)
        names = {path.name.lower() for path in self.out.rglob("*") if path.is_file()}
        for forbidden in ("author.p12", "distributor.p12", "token", "secret"):
            self.assertFalse(any(forbidden in name for name in names), forbidden)

    def test_missing_required_vconf_stops(self):
        adapter = FakeAdapter(
            self.database, vconf={"db/appfw/home_appid": ""}
        )
        with self.assertRaises(probe.ProbeError):
            probe.collect(adapter, self.out)

    def test_unreadable_vconf_is_recorded_not_fatal(self):
        adapter = FakeAdapter(self.database, vconf_unavailable=True)
        manifest = probe.collect(adapter, self.out)
        self.assertIsNone(manifest["vconf"]["db/appfw/home_appid"])
        self.assertEqual(manifest["device"]["vconf_status"], "unavailable")
        self.assertEqual(
            manifest["device"]["vconf_unavailable"],
            [
                "db/appfw/home_appid",
                "db/appfw/booting_appid_backup",
                "db/first_screen/type",
            ],
        )
        device = json.loads((self.out / "device.json").read_text(encoding="utf-8"))
        self.assertEqual(device["vconf_status"], "unavailable")

    def test_unknown_firmware_requires_an_override(self):
        adapter = FakeAdapter(self.database, firmware="Unknown")
        with self.assertRaises(probe.ProbeError):
            probe.collect(adapter, self.out)

        manifest = probe.collect(
            adapter, self.out, firmware_override="T-NKM2AKUC-2310.0"
        )
        self.assertEqual(manifest["device"]["firmware"], "T-NKM2AKUC-2310.0")
        self.assertEqual(manifest["device"]["firmware_source"], "operator")

    def test_verify_detects_tampering(self):
        probe.collect(self.adapter, self.out)
        path = self.out / "vconf.json"
        value = json.loads(path.read_text(encoding="utf-8"))
        value["db/appfw/home_appid"] = "someone.else"
        path.write_text(json.dumps(value), encoding="utf-8")
        errors = probe.verify_snapshot(self.out)
        self.assertTrue(any("hash mismatch" in error for error in errors))

    def test_refuses_to_overwrite_an_existing_directory(self):
        self.out.mkdir()
        with self.assertRaises(probe.ProbeError):
            probe.collect(self.adapter, self.out)

    def test_verify_rejects_missing_sha256sums(self):
        probe.collect(self.adapter, self.out)
        (self.out / "SHA256SUMS").unlink()
        errors = probe.verify_snapshot(self.out)
        self.assertTrue(any("SHA256SUMS" in error for error in errors))

    def test_verify_rejects_manifest_only_edit(self):
        probe.collect(self.adapter, self.out)
        baseline = json.loads((self.out / "baseline.json").read_text(encoding="utf-8"))
        baseline["model"] = "QN85Q70AAFXZA"
        (self.out / "baseline.json").write_text(json.dumps(baseline), encoding="utf-8")
        manifest = json.loads((self.out / "MANIFEST.json").read_text(encoding="utf-8"))
        data = (self.out / "baseline.json").read_bytes()
        manifest["files"]["baseline.json"] = {
            "sha256": hashlib.sha256(data).hexdigest(),
            "size": len(data),
        }
        (self.out / "MANIFEST.json").write_text(json.dumps(manifest), encoding="utf-8")
        errors = probe.verify_snapshot(self.out)
        self.assertTrue(any("hash mismatch" in error for error in errors))

    def test_api_summary_drops_identity_fields(self):
        summary = probe.public_api_summary({
            "device": {
                "modelName": "QN85Q70AAFXZA",
                "firmwareVersion": "T-NKM2AKUC-2310.0",
                "duid": "uuid:secret",
                "wifiMac": "00:11:22:33:44:55",
                "ip": "192.168.4.32",
            },
            "id": "uuid:secret",
        })
        self.assertEqual(summary["device"]["modelName"], "QN85Q70AAFXZA")
        self.assertNotIn("duid", summary["device"])
        self.assertNotIn("wifiMac", summary["device"])
        self.assertNotIn("id", summary)

    def test_wal_without_its_sidecar_is_fatal(self):
        connection = sqlite3.connect(self.database)
        connection.execute("PRAGMA journal_mode=WAL")
        connection.commit()
        connection.close()
        with self.assertRaises(probe.ProbeError):
            probe.collect(self.adapter, self.out)


if __name__ == "__main__":
    unittest.main()
