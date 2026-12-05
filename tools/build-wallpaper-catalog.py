#!/usr/bin/env python3
"""Generate wallpapers.json + wallpapers.js from the media present in a staged app.

The repository ships no third-party wallpaper art. Dropping owned files into
apps/Launcher/wallpapers/ (or a staged copy) is enough for the build to list
them. Entries with an existing thumbnail get a thumb; images are marked still.

The launcher loads wallpapers.js as a normal script, which works under file://
where fetch() of a local JSON file is unreliable. wallpapers.json remains for
inspection and for the browser-preview fallback.

    python tools/build-wallpaper-catalog.py --launcher build/stage/Launcher
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

# Make the sibling helper importable when this file is loaded by path in tests
# as well as when it is executed as a script.
_TOOLS = Path(__file__).resolve().parent
if str(_TOOLS) not in sys.path:
    sys.path.insert(0, str(_TOOLS))
from wallpaper_catalog import write_catalog  # noqa: E402

IMAGE_SUFFIXES = {".jpg", ".jpeg", ".png", ".webp"}
VIDEO_SUFFIXES = {".mp4", ".webm", ".m4v"}


def humanize(stem: str) -> str:
    return stem.replace("-", " ").replace("_", " ").strip().title() or stem


def existing_entries(catalog: Path) -> dict[str, dict]:
    try:
        data = json.loads(catalog.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    if not isinstance(data, list):
        return {}
    return {item["id"]: item for item in data
            if isinstance(item, dict) and isinstance(item.get("id"), str)}


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--launcher", required=True, type=Path)
    args = parser.parse_args()

    launcher = args.launcher
    wallpapers = launcher / "wallpapers"
    thumbs = wallpapers / "thumbs"
    catalog = launcher / "wallpapers.json"
    previous = existing_entries(catalog)

    entries = []
    seen = set()
    if wallpapers.is_dir():
        for path in sorted(wallpapers.iterdir()):
            if not path.is_file():
                continue
            suffix = path.suffix.lower()
            if suffix not in IMAGE_SUFFIXES and suffix not in VIDEO_SUFFIXES:
                continue
            wallpaper_id = path.stem
            if wallpaper_id in seen:
                print("wallpaper catalog: skip duplicate id %r" % wallpaper_id)
                continue
            seen.add(wallpaper_id)
            thumb = thumbs / (path.stem + ".jpg")
            old = previous.get(wallpaper_id, {})
            if old and Path(str(old.get("file", ""))).suffix.lower() != suffix:
                old = {}
            entry = {
                "id": wallpaper_id,
                "name": old.get("name") or humanize(path.stem),
                "category": old.get("category") or "local",
                "file": "wallpapers/" + path.name,
            }
            if thumb.is_file():
                entry["thumb"] = "wallpapers/thumbs/" + thumb.name
            if suffix in IMAGE_SUFFIXES:
                entry["still"] = True
            entries.append(entry)

    write_catalog(launcher, entries)
    print("wallpaper catalog: %d entries" % len(entries))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
