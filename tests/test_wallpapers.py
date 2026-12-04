"""Tests for the generated wallpaper catalog. No network or TV required."""
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SCRIPT = ROOT / "tools" / "build-wallpaper-catalog.py"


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


if __name__ == "__main__":
    unittest.main()
