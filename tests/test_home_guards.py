"""Tests for the guard layer. No TV or real device data required."""
import copy
import tempfile
import unittest
from pathlib import Path

from home import guards
from tests.home_fixtures import APP, FIRMWARE, MODEL, make_baseline, make_db


class AppIdTests(unittest.TestCase):
    def test_accepts_the_launcher_id(self):
        self.assertEqual(guards.check_app_id(APP), APP)

    def test_rejects_bad_ids(self):
        for value in ("", "short.Launcher", "tvunlock02", "tvunlock02/evil", "a..b",
                      "tvunlock02.Launcher\n"):
            with self.assertRaises(guards.GuardError):
                guards.check_app_id(value)


class DeviceTests(unittest.TestCase):
    def test_accepts_the_supported_device(self):
        facts = guards.DeviceFacts(MODEL, FIRMWARE)
        self.assertEqual(guards.check_device(facts), facts)

    def test_rejects_a_different_model(self):
        facts = guards.DeviceFacts("UA65AU8000UXKE", FIRMWARE)
        with self.assertRaises(guards.GuardError):
            guards.check_device(facts)

    def test_rejects_a_different_firmware(self):
        facts = guards.DeviceFacts(MODEL, "T-NKLAUABC-2310.0")
        with self.assertRaises(guards.GuardError):
            guards.check_device(facts)

    def test_non_strict_still_rejects_empty_values(self):
        for model, firmware in (("", FIRMWARE), (MODEL, "")):
            with self.assertRaises(guards.GuardError):
                guards.check_device(guards.DeviceFacts(model, firmware), strict=False)

    def test_non_strict_allows_another_device_for_probing(self):
        facts = guards.DeviceFacts("UA65AU8000UXKE", "T-NKLAUABC-2310.0")
        self.assertEqual(guards.check_device(facts, strict=False), facts)


class SchemaTests(unittest.TestCase):
    def test_rejects_a_missing_expected_hash(self):
        with self.assertRaises(guards.GuardError):
            guards.check_schema("a" * 64, "")

    def test_rejects_a_different_hash(self):
        with self.assertRaises(guards.GuardError):
            guards.check_schema("a" * 64, "b" * 64)


class BaselineTests(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.root = Path(self._tmp.name)
        self.database = make_db(self.root / "app-context.db")
        self.report = make_baseline(self.database)

    def tearDown(self):
        self._tmp.cleanup()

    def test_returns_the_stock_home_rule(self):
        rule = guards.check_baseline(self.report)
        self.assertEqual(rule.key, guards.HOME_KEY)
        self.assertEqual(rule.appid, guards.STOCK_HOME_APPID)
        self.assertEqual(
            rule.target_selector, f"package:{guards.STOCK_HOME_APPID}"
        )

    def test_rejects_a_missing_required_field(self):
        for key in ("schema_version", "model", "firmware", "schema_hash"):
            report = copy.deepcopy(self.report)
            report.pop(key)
            with self.subTest(key=key), self.assertRaises(guards.GuardError):
                guards.check_baseline(report)

    def test_rejects_a_duplicate_home_rule(self):
        report = copy.deepcopy(self.report)
        home = next(
            row for row in report["key_filter"] if row.get("key") == guards.HOME_KEY
        )
        report["key_filter"].append(copy.deepcopy(home))
        with self.assertRaises(guards.GuardError):
            guards.check_baseline(report)

    def test_rejects_a_missing_home_rule(self):
        report = copy.deepcopy(self.report)
        report["key_filter"] = [
            row
            for row in report["key_filter"]
            if row.get("key") != guards.HOME_KEY
        ]
        with self.assertRaises(guards.GuardError):
            guards.check_baseline(report)

    def test_rejects_a_foreign_rule_owner(self):
        report = copy.deepcopy(self.report)
        home = next(
            row for row in report["key_filter"] if row.get("key") == guards.HOME_KEY
        )
        home["appid"] = "com.samsung.tv.other"
        with self.assertRaises(guards.GuardError):
            guards.check_baseline(report)

    def test_rejects_a_non_package_target(self):
        report = copy.deepcopy(self.report)
        home = next(
            row for row in report["key_filter"] if row.get("key") == guards.HOME_KEY
        )
        home["target_selector"] = "intent:whatever"
        with self.assertRaises(guards.GuardError):
            guards.check_baseline(report)

    def test_allows_a_conditional_home_rule(self):
        report = copy.deepcopy(self.report)
        report["key_filter"].append(
            {
                "appid": "org.tizen.remote-management",
                "key": guards.HOME_KEY,
                "request": "launch",
                "target_selector": "package:org.tizen.remote-management",
                "args": None,
                "on_selector": "~with-package:org.tizen.remote-management",
                "longpress": "5300",
            }
        )
        rule = guards.check_baseline(report)
        self.assertEqual(rule.appid, guards.STOCK_HOME_APPID)

    def test_rejects_two_unconditional_home_rules(self):
        report = copy.deepcopy(self.report)
        home = next(
            row for row in report["key_filter"] if row.get("key") == guards.HOME_KEY
        )
        duplicate = copy.deepcopy(home)
        duplicate["on_selector"] = ""
        duplicate["longpress"] = None
        report["key_filter"].append(duplicate)
        with self.assertRaises(guards.GuardError):
            guards.check_baseline(report)

    def test_managed_app_lookup(self):
        self.assertIsNone(guards.check_managed_app(self.report, APP))
        report = copy.deepcopy(self.report)
        report["managed_app"].append({"appid": APP, "ui_type": None, "source": None})
        self.assertEqual(
            guards.check_managed_app(report, APP),
            {"appid": APP, "ui_type": None, "source": None},
        )

    def test_managed_app_rejects_duplicates(self):
        report = copy.deepcopy(self.report)
        for _ in range(2):
            report["managed_app"].append(
                {"appid": APP, "ui_type": None, "source": None}
            )
        with self.assertRaises(guards.GuardError):
            guards.check_managed_app(report, APP)


class ProvenanceTests(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.root = Path(self._tmp.name)
        self.report = make_baseline(make_db(self.root / "app-context.db"))

    def tearDown(self):
        self._tmp.cleanup()

    def test_accepts_a_verified_report(self):
        provenance = guards.check_provenance(self.report, require_verified=True)
        self.assertTrue(provenance["verified"])

    def test_missing_provenance_is_tolerated_unless_required(self):
        report = copy.deepcopy(self.report)
        report.pop("provenance")
        self.assertIsNone(guards.check_provenance(report))
        with self.assertRaises(guards.GuardError):
            guards.check_provenance(report, require_verified=True)

    def test_unverified_provenance_is_refused_when_required(self):
        report = copy.deepcopy(self.report)
        report["provenance"]["verified"] = False
        self.assertIsNotNone(guards.check_provenance(report))
        with self.assertRaises(guards.GuardError):
            guards.check_provenance(report, require_verified=True)

    def test_rejects_malformed_provenance(self):
        for provenance in (
            [],
            {"source": "elsewhere", "verified": True},
            {"source": "manual", "verified": "yes"},
            {"source": "manual", "verified": True, "database_sha256": "abc"},
        ):
            report = copy.deepcopy(self.report)
            report["provenance"] = provenance
            with self.subTest(provenance=provenance), self.assertRaises(
                guards.GuardError
            ):
                guards.check_provenance(report)


class DriftTests(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.root = Path(self._tmp.name)
        database = make_db(self.root / "app-context.db")
        self.captured = make_baseline(database)

    def tearDown(self):
        self._tmp.cleanup()

    def test_identical_reports_do_not_drift(self):
        self.assertEqual(guards.check_drift(self.captured, self.captured), [])

    def test_detects_device_drift(self):
        current = copy.deepcopy(self.captured)
        current["firmware"] = "T-NKM2AKUC-9999.0"
        problems = guards.check_drift(self.captured, current)
        self.assertTrue(any("firmware" in problem for problem in problems))

    def test_detects_schema_drift(self):
        current = copy.deepcopy(self.captured)
        current["schema_hash"] = "0" * 64
        problems = guards.check_drift(self.captured, current)
        self.assertTrue(any("schema_hash" in problem for problem in problems))

    def test_detects_home_rule_drift(self):
        current = copy.deepcopy(self.captured)
        home = next(
            row
            for row in current["key_filter"]
            if row.get("key") == guards.HOME_KEY
        )
        home["target_selector"] = f"package:{APP}"
        problems = guards.check_drift(self.captured, current)
        self.assertTrue(any(guards.HOME_KEY in problem for problem in problems))

    def test_detects_managed_app_drift(self):
        current = copy.deepcopy(self.captured)
        current["managed_app"].append(
            {"appid": APP, "ui_type": None, "source": None}
        )
        problems = guards.check_drift(self.captured, current)
        self.assertTrue(any("managed_app" in problem for problem in problems))


if __name__ == "__main__":
    unittest.main()
