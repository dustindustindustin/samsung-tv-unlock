"""Regression tests for the supported build/deploy/scan tooling."""
import contextlib
import importlib.util
import io
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parent.parent
TOOLS = ROOT / "tools"
sys.path.insert(0, str(ROOT / "experimental"))


def load_script(name):
    spec = importlib.util.spec_from_file_location(name.replace("-", "_"), TOOLS / (name + ".py"))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class DeployCommandTests(unittest.TestCase):
    def test_tizen_run_uses_package_id(self):
        build = (TOOLS / "build-windows.ps1").read_text(encoding="utf-8")
        deploy = (TOOLS / "deploy-launcher.sh").read_text(encoding="utf-8")
        install = (ROOT / "experimental" / "install.py").read_text(encoding="utf-8")
        self.assertIn('run -p "tvunlock02"', build)
        self.assertIn('run -p "$PACKAGE_ID"', deploy)
        self.assertIn('run", "-p", PACKAGE_ID', install)
        self.assertNotIn('run -p "tvunlock02.Launcher"', build)
        self.assertNotIn('run -p "$APP_ID"', deploy)
        self.assertNotIn('run", "-p", APP_ID', install)

    def test_build_checks_run_exit_code(self):
        build = (TOOLS / "build-windows.ps1").read_text(encoding="utf-8")
        self.assertIn('tizen run failed', build)

    def test_launch_has_sdb_was_execute_fallback(self):
        # The Tizen 6.1 run CLI can NPE after a clean install; both supported
        # deploy paths must fall back to the TV's fixed was_execute command.
        build = (TOOLS / "build-windows.ps1").read_text(encoding="utf-8")
        deploy = (TOOLS / "deploy-launcher.sh").read_text(encoding="utf-8")
        self.assertIn('was_execute "tvunlock02.Launcher"', build)
        self.assertIn('was_execute "$APP_ID"', deploy)
        self.assertIn('launched|launch app', build)
        self.assertIn('*launched*|*"launch app"*', deploy)

    def test_preview_quotes_paths(self):
        preview = (TOOLS / "preview-windows.ps1").read_text(encoding="utf-8")
        self.assertIn("$arguments = '\"{0}\" \"{1}\" {2}'", preview)
        self.assertIn("$server = Start-Process -FilePath $Python -ArgumentList $arguments", preview)

    def test_setup_checks_package_manager_after_install(self):
        setup = (TOOLS / "setup-tizen.ps1").read_text(encoding="utf-8")
        install_at = setup.index("& $Installer --accept-license")
        detect_at = setup.index("$PackageManager = @(")
        self.assertGreater(detect_at, install_at)


class FamilyOptInTests(unittest.TestCase):
    def test_install_defaults_to_no_family_import(self):
        import install
        self.assertEqual(install.family_dir_or_default(""), "")

    def test_unix_deploy_has_no_implicit_family_dir(self):
        deploy = (TOOLS / "deploy-launcher.sh").read_text(encoding="utf-8")
        self.assertIn('FAMILY_DIR="${CLEANHOME_FAMILY_DIR:-}"', deploy)
        self.assertNotIn('Pictures/Clean Home/Family', deploy)
        self.assertIn('if [ -n "$FAMILY_DIR" ]', deploy)

    def test_gitignore_covers_supported_wallpaper_media(self):
        ignore = (ROOT / ".gitignore").read_text(encoding="utf-8")
        self.assertIn("apps/Launcher/wallpapers/*", ignore)
        self.assertIn("!apps/Launcher/wallpapers/README.md", ignore)
        self.assertIn("SamsungCertificate/", ignore)


class InstallerLocationTests(unittest.TestCase):
    def test_installer_is_quarantined_under_experimental(self):
        self.assertFalse((ROOT / "install.py").exists())
        self.assertFalse((ROOT / "installer").exists())
        self.assertTrue((ROOT / "experimental" / "install.py").is_file())
        self.assertTrue((ROOT / "experimental" / "installer" / "index.html").is_file())


class SecretScanTests(unittest.TestCase):
    def test_fails_closed_when_git_is_unavailable(self):
        scan = load_script("secret-scan")
        with mock.patch.object(scan.subprocess, "run", side_effect=OSError("no git")):
            paths, git_ok = scan.candidate_files()
        self.assertFalse(git_ok)

    def test_output_redacts_the_matched_value(self):
        scan = load_script("secret-scan")
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            secret_file = root / "secret.txt"
            fake_key = "AKIA" + "ABCDEFGHIJKLMNOP"
            secret_file.write_text("key = " + fake_key + "\n", encoding="utf-8")
            with mock.patch.object(scan, "ROOT", root), \
                 mock.patch.object(scan, "candidate_files", return_value=([secret_file], True)), \
                 contextlib.redirect_stdout(io.StringIO()) as output:
                code = scan.main()
            self.assertEqual(code, 1)
            self.assertIn("possible AWS access key", output.getvalue())
            self.assertNotIn(fake_key, output.getvalue())


if __name__ == "__main__":
    unittest.main()
