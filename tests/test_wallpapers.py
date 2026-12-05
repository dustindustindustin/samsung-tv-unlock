"""Tests for the generated wallpaper catalog. No network or TV required."""
import contextlib
import importlib.util
import io
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parent.parent
SCRIPT = ROOT / "tools" / "build-wallpaper-catalog.py"
TOOLS = ROOT / "tools"


def load_tool(name):
    spec = importlib.util.spec_from_file_location(
        name.replace("-", "_"), TOOLS / (name + ".py")
    )
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class FamilyCatalogSyncTests(unittest.TestCase):
    def test_family_import_updates_both_catalogs(self):
        family = load_tool("prepare-family-wallpapers")
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            launcher = root / "Launcher"
            (launcher / "wallpapers").mkdir(parents=True)
            (launcher / "wallpapers.json").write_text("[]", encoding="utf-8")
            photos = root / "photos"
            photos.mkdir()
            (photos / "Beach Day.jpg").write_bytes(b"photo")

            def fake_run(args, **kwargs):
                if args[-1] == "-version":
                    return mock.Mock(returncode=0)
                output = Path(args[-1])
                output.parent.mkdir(parents=True, exist_ok=True)
                output.write_bytes(b"jpeg")
                return mock.Mock(returncode=0)

            argv = [
                "prepare-family-wallpapers.py",
                "--source", str(photos),
                "--launcher", str(launcher),
            ]
            with mock.patch.object(family.subprocess, "run", side_effect=fake_run), \
                 mock.patch.object(sys, "argv", argv), \
                 contextlib.redirect_stdout(io.StringIO()):
                self.assertEqual(family.main(), 0)

            catalog = json.loads((launcher / "wallpapers.json").read_text(encoding="utf-8"))
            self.assertEqual([entry["id"] for entry in catalog], ["family-beach-day"])
            self.assertEqual(catalog[0]["category"], "family")
            script = (launcher / "wallpapers.js").read_text(encoding="utf-8")
            self.assertIn('"id":"family-beach-day"', script)
            self.assertIn('"category":"family"', script)


class WallpaperCatalogTests(unittest.TestCase):
    def test_lists_only_present_media(self):
        with tempfile.TemporaryDirectory() as directory:
            launcher = Path(directory)
            (launcher / "wallpapers" / "thumbs").mkdir(parents=True)
            (launcher / "wallpapers" / "clip.mp4").write_bytes(b"video")
            (launcher / "wallpapers" / "photo.png").write_bytes(b"image")
            (launcher / "wallpapers" / "notes.txt").write_text("ignore", encoding="utf-8")
            (launcher / "wallpapers" / "thumbs" / "clip.jpg").write_bytes(b"thumb")
            (launcher / "wallpapers.json").write_text("[]", encoding="utf-8")

            result = subprocess.run(
                [sys.executable, str(SCRIPT), "--launcher", str(launcher)],
                capture_output=True, text=True, timeout=30,
            )
            self.assertEqual(result.returncode, 0, result.stderr)
            catalog = json.loads((launcher / "wallpapers.json").read_text(encoding="utf-8"))
            by_id = {entry["id"]: entry for entry in catalog}
            self.assertEqual(set(by_id), {"clip", "photo"})
            self.assertEqual(by_id["clip"]["file"], "wallpapers/clip.mp4")
            self.assertEqual(by_id["clip"]["thumb"], "wallpapers/thumbs/clip.jpg")
            self.assertTrue(by_id["photo"]["still"])
            self.assertNotIn("notes", by_id)
            script = (launcher / "wallpapers.js").read_text(encoding="utf-8")
            self.assertIn("window.CLEANHOME_WALLPAPERS", script)
            self.assertIn('"id":"clip"', script)
            self.assertNotIn("notes", script)

    def test_duplicate_stems_do_not_repeat_the_id(self):
        with tempfile.TemporaryDirectory() as directory:
            launcher = Path(directory)
            (launcher / "wallpapers").mkdir()
            (launcher / "wallpapers" / "clip.mp4").write_bytes(b"video")
            (launcher / "wallpapers" / "clip.jpg").write_bytes(b"image")
            (launcher / "wallpapers.json").write_text("[]", encoding="utf-8")
            result = subprocess.run(
                [sys.executable, str(SCRIPT), "--launcher", str(launcher)],
                capture_output=True, text=True, timeout=30,
            )
            self.assertEqual(result.returncode, 0, result.stderr)
            catalog = json.loads((launcher / "wallpapers.json").read_text(encoding="utf-8"))
            self.assertEqual(len(catalog), 1)
            self.assertIn("skip duplicate", result.stdout)
            script = (launcher / "wallpapers.js").read_text(encoding="utf-8")
            self.assertEqual(script.count('"id":"clip"'), 1)

    def test_empty_directory_produces_empty_catalog(self):
        with tempfile.TemporaryDirectory() as directory:
            launcher = Path(directory)
            (launcher / "wallpapers").mkdir()
            (launcher / "wallpapers.json").write_text("[]", encoding="utf-8")
            result = subprocess.run(
                [sys.executable, str(SCRIPT), "--launcher", str(launcher)],
                capture_output=True, text=True, timeout=30,
            )
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertEqual(json.loads((launcher / "wallpapers.json").read_text(encoding="utf-8")), [])
            script = (launcher / "wallpapers.js").read_text(encoding="utf-8")
            self.assertIn("window.CLEANHOME_WALLPAPERS = [];", script)


if __name__ == "__main__":
    unittest.main()
