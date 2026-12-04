"""Tests for the read-only probe. No TV, sdb, or network required."""
import json
import tempfile
import unittest
from pathlib import Path

from home import guards, probe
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


if __name__ == "__main__":
    unittest.main()
