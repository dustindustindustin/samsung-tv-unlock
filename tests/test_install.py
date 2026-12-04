"""Unit tests for the installer's input boundary.

These tests do not start the server, touch the TV, or write to the repository.
Run from the repo root:

    python -m unittest discover -s tests -t . -v
"""
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

EXPERIMENTAL = Path(__file__).resolve().parent.parent / "experimental"
sys.path.insert(0, str(EXPERIMENTAL))

import install  # noqa: E402  (path is set up just above)


class InstallerLocationTests(unittest.TestCase):
    def test_lives_under_experimental_and_resolves_the_repo_root(self):
        self.assertEqual(Path(install.__file__).resolve().parent, EXPERIMENTAL)
        self.assertEqual(Path(install.ROOT), EXPERIMENTAL.parent)
        self.assertTrue((Path(install.ROOT) / "apps" / "Launcher").is_dir())
        self.assertTrue((Path(install.INSTALLER) / "index.html").is_file())
        self.assertFalse((EXPERIMENTAL.parent / "install.py").exists())


class IpValidationTests(unittest.TestCase):
    def test_accepts_local_ipv4(self):
        for value in ("192.168.1.20", "10.0.0.5", "172.16.4.9", "127.0.0.1", "100.64.0.1"):
            self.assertEqual(install.validate_ip(value), value)

    def test_rejects_public_ipv4(self):
        with self.assertRaises(ValueError):
            install.validate_ip("8.8.8.8")

    def test_rejects_injection_strings(self):
        for value in (
            "192.168.1.1; touch /tmp/pwned",
            "192.168.1.1 && id",
            "$(id)",
            "192.168.1.1\nid",
        ):
            with self.assertRaises(ValueError):
                install.validate_ip(value)

    def test_rejects_ipv6_and_garbage(self):
        for value in ("::1", "999.1.1.1", "", "not-an-ip"):
            with self.assertRaises(ValueError):
                install.validate_ip(value)


class ProfileValidationTests(unittest.TestCase):
    def test_accepts_enumerated_profile(self):
        with mock.patch.object(install, "certificates", return_value=["peregrine-samsung"]):
            self.assertEqual(install.validate_profile("peregrine-samsung"), "peregrine-samsung")

    def test_rejects_unknown_profile(self):
        with mock.patch.object(install, "certificates", return_value=["peregrine-samsung"]):
            for value in ("x; id", "other-profile", ""):
                with self.assertRaises(ValueError):
                    install.validate_profile(value)

    def test_regex_fallback_when_no_profiles(self):
        with mock.patch.object(install, "certificates", return_value=[]):
            self.assertEqual(install.validate_profile("peregrine-samsung"), "peregrine-samsung")
            with self.assertRaises(ValueError):
                install.validate_profile("x; id")


class FamilyDirTests(unittest.TestCase):
    def test_accepts_existing_directory(self):
        with tempfile.TemporaryDirectory() as directory:
            self.assertEqual(install.validate_family_dir(directory), directory)

    def test_rejects_missing_directory(self):
        with self.assertRaises(ValueError):
            install.validate_family_dir("/definitely/not/here")


class XmlTests(unittest.TestCase):
    def test_escapes_all_xml_text_characters(self):
        self.assertEqual(
            install._xml_text('A&B<C>"D"\'E\''),
            "A&amp;B&lt;C&gt;&quot;D&quot;&apos;E&apos;",
        )


class IconValidationTests(unittest.TestCase):
    def test_rejects_non_image_data_url(self):
        with self.assertRaises(ValueError):
            install.set_app_icon("data:text/plain;base64,aGVsbG8=")

    def test_rejects_invalid_base64(self):
        with self.assertRaises(Exception):
            install.set_app_icon("data:image/png;base64,not-base64!!")


if __name__ == "__main__":
    unittest.main()
