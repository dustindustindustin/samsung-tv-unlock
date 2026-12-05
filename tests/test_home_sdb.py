"""Tests for sdb command construction and input validation. No device needed."""
import sys
import unittest
from pathlib import Path

from home.sdb import DB_PATH, STAGE_RE, Sdb, SdbError, validate_ip


def make_sdb() -> Sdb:
    return Sdb(executable=Path(sys.executable), host="192.168.4.32:26101")


class IpValidationTests(unittest.TestCase):
    def test_accepts_private_ipv4(self):
        self.assertEqual(validate_ip("192.168.4.32"), "192.168.4.32")

    def test_rejects_public_ipv4(self):
        with self.assertRaises(SdbError):
            validate_ip("8.8.8.8")

    def test_rejects_ipv6(self):
        with self.assertRaises(SdbError):
            validate_ip("fe80::1")

    def test_rejects_injection_strings(self):
        for value in ("192.168.4.32; rm -rf /", "192.168.4.32`id`", ""):
            with self.assertRaises(SdbError):
                validate_ip(value)


class UidCommandTests(unittest.TestCase):
    def test_rejects_unknown_vconf_key(self):
        with self.assertRaises(SdbError):
            make_sdb().uid_vconf_get("db/appfw/not_a_key")

    def test_rejects_unknown_database_path(self):
        with self.assertRaises(SdbError):
            make_sdb().uid_copy_to_stage("/opt/dbspace/other.db")

    def test_rejects_backticks(self):
        with self.assertRaises(SdbError):
            make_sdb()._uid("id`whoami")

    def test_rejects_newlines(self):
        with self.assertRaises(SdbError):
            make_sdb()._uid("id\nwhoami")

    def test_rejects_shell_metacharacters(self):
        for value in ("id; whoami", "id|id", "id&&id", "id$(whoami)", "id>/tmp/x"):
            with self.assertRaises(SdbError):
                make_sdb()._uid(value)

    def test_rejects_ifs_commands_that_are_not_on_the_allowlist(self):
        with self.assertRaises(SdbError):
            make_sdb()._uid("id${IFS}extra")

    def test_stage_name_is_safe(self):
        name = make_sdb()._stage_name(DB_PATH)
        self.assertRegex(name, STAGE_RE)

    def test_remove_rejects_traversal(self):
        with self.assertRaises(SdbError):
            make_sdb().uid_remove_stage("../app-context.db")


if __name__ == "__main__":
    unittest.main()
