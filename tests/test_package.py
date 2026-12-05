"""Tests for the .wgt package inspector. No Tizen tools required."""
import base64
import tempfile
import unittest
import zipfile
from pathlib import Path

# Load the hyphenated script by path; this works from the repository root
# without requiring tools/ to be a Python package.
import importlib.util

SPEC = importlib.util.spec_from_file_location(
    "check_package", Path(__file__).resolve().parent.parent / "tools" / "check-package.py"
)
check_package = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(check_package)

# A real 1x1 PNG: the package check only cares that it parses and is square.
TINY_PNG = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=="
)

BASE = {
    "index.html": '<meta http-equiv="Content-Security-Policy" content="default-src \'self\'">',
    "main.js": "var answer = 42;",
    "style.css": "body { color: white; }",
    "config.xml": "<widget><name>Clean Home</name></widget>",
    "icon.png": TINY_PNG,
}


def fake_png(width: int, height: int) -> bytes:
    return (b"\x89PNG\r\n\x1a\n" + b"\x00\x00\x00\r" + b"IHDR"
            + width.to_bytes(4, "big") + height.to_bytes(4, "big")
            + b"\x08\x06\x00\x00\x00")


def build(tmp: Path, extra: dict | None = None) -> Path:
    contents = dict(BASE)
    contents.update(extra or {})
    path = tmp / "CleanHome.wgt"
    with zipfile.ZipFile(path, "w") as archive:
        for name, data in contents.items():
            archive.writestr(name, data)
    return path


class PackageCheckTests(unittest.TestCase):
    def test_clean_package_passes(self):
        with tempfile.TemporaryDirectory() as directory:
            self.assertEqual(check_package.check(str(build(Path(directory)))), [])

    def test_local_config_is_rejected(self):
        with tempfile.TemporaryDirectory() as directory:
            errors = check_package.check(str(build(Path(directory), {"config.js": "x"})))
            self.assertTrue(any("config.js" in error for error in errors))

    def test_family_media_is_rejected_by_default(self):
        with tempfile.TemporaryDirectory() as directory:
            path = build(Path(directory), {"wallpapers/family/a.jpg": "x"})
            self.assertTrue(check_package.check(str(path)))
            self.assertEqual(check_package.check(str(path), allow_family=True), [])

    def test_remote_url_is_rejected(self):
        with tempfile.TemporaryDirectory() as directory:
            path = build(Path(directory), {"main.js": 'fetch("https://example.test/x")'})
            self.assertTrue(any("outbound URL" in error for error in check_package.check(str(path))))

    def test_network_privilege_is_rejected(self):
        with tempfile.TemporaryDirectory() as directory:
            manifest = '<widget><tizen:privilege name="http://tizen.org/privilege/internet"/></widget>'
            path = build(Path(directory), {"config.xml": manifest})
            self.assertTrue(any("internet privilege" in error for error in check_package.check(str(path))))

    def test_zero_byte_file_is_rejected(self):
        with tempfile.TemporaryDirectory() as directory:
            path = build(Path(directory), {"icons/unused.svg": ""})
            errors = check_package.check(str(path))
            self.assertTrue(any("zero-byte" in error for error in errors))

    def test_editor_and_readme_files_are_rejected(self):
        with tempfile.TemporaryDirectory() as directory:
            path = build(Path(directory), {".tproject": "x", "wallpapers/README.md": "x"})
            errors = check_package.check(str(path))
            self.assertTrue(any(".tproject" in error for error in errors))
            self.assertTrue(any("README.md" in error for error in errors))

    def test_svg_remote_reference_is_rejected(self):
        with tempfile.TemporaryDirectory() as directory:
            path = build(Path(directory), {"icons/bad.svg": '<image href="https://example.test/x.png"/>'})
            errors = check_package.check(str(path))
            self.assertTrue(any("outbound URL" in error for error in errors))

    def test_access_element_on_multiple_lines_is_rejected(self):
        manifest = '<widget>\n<access\n origin="*"/>\n</widget>'
        with tempfile.TemporaryDirectory() as directory:
            path = build(Path(directory), {"config.xml": manifest})
            errors = check_package.check(str(path))
            self.assertTrue(any("network origin" in error for error in errors))

    def test_csp_wildcard_is_rejected(self):
        html = '<meta http-equiv="Content-Security-Policy" content="default-src *">'
        with tempfile.TemporaryDirectory() as directory:
            path = build(Path(directory), {"index.html": html})
            errors = check_package.check(str(path))
            self.assertTrue(any("wildcard" in error for error in errors))

    def test_missing_required_file_is_rejected(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "CleanHome.wgt"
            with zipfile.ZipFile(path, "w") as archive:
                archive.writestr("index.html", BASE["index.html"])
            errors = check_package.check(str(path))
            self.assertTrue(any("missing required file" in error for error in errors))

    def test_real_launcher_payload_passes(self):
        root = Path(__file__).resolve().parent.parent / "apps" / "Launcher"
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "real.wgt"
            with zipfile.ZipFile(path, "w") as archive:
                for source in root.rglob("*"):
                    if not source.is_file() or "__pycache__" in source.parts:
                        continue
                    if source.name in {".tproject", "README.md"} or source.stat().st_size == 0:
                        continue
                    archive.write(source, source.relative_to(root).as_posix())
            self.assertEqual(check_package.check(str(path)), [])

    def test_not_a_zip_is_rejected(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "bad.wgt"
            path.write_text("nope", encoding="utf-8")
            self.assertTrue(check_package.check(str(path)))


class IconAssetTests(unittest.TestCase):
    def test_non_square_icon_is_rejected(self):
        with tempfile.TemporaryDirectory() as directory:
            path = build(Path(directory), {"icon.png": fake_png(128, 96)})
            errors = check_package.check(str(path))
            self.assertTrue(any("square" in error for error in errors), errors)

    def test_oversized_icon_is_rejected(self):
        with tempfile.TemporaryDirectory() as directory:
            path = build(Path(directory), {"icon.png": fake_png(1254, 1254)})
            errors = check_package.check(str(path))
            self.assertTrue(any("max 512px" in error for error in errors), errors)

    def test_non_png_icon_is_rejected(self):
        with tempfile.TemporaryDirectory() as directory:
            path = build(Path(directory), {"icon.png": b"not-a-png"})
            errors = check_package.check(str(path))
            self.assertTrue(any("valid PNG" in error for error in errors), errors)

    def test_shipped_icon_is_512_and_compact(self):
        icon = Path(__file__).resolve().parent.parent / "apps" / "Launcher" / "icon.png"
        data = icon.read_bytes()
        self.assertEqual(check_package.png_size(data), (512, 512))
        self.assertLessEqual(len(data), check_package.MAX_ICON_BYTES)


if __name__ == "__main__":
    unittest.main()
