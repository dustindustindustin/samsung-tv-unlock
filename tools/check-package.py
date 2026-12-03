#!/usr/bin/env python3
"""Inspect a built Tizen .wgt before installing it.

Fails on local config, credentials, build/test tooling, private media, or any
outbound URL that slipped into the package. Run this on every build:

    python tools/check-package.py build/CleanHome.wgt
    python tools/check-package.py build/CleanHome.wgt --allow-family
"""
from __future__ import annotations

import argparse
import hashlib
import re
import sys
import zipfile
from pathlib import PurePosixPath

REQUIRED = ("index.html", "main.js", "style.css", "config.xml", "icon.png")

FORBIDDEN_NAMES = (
    "config.js",
    "config.example.js",
    ".DS_Store",
)

FORBIDDEN_SUFFIXES = (
    ".bak", ".pem", ".p12", ".key", ".jks", ".keystore", ".token", ".secret",
)

FORBIDDEN_PREFIXES = (
    ".git/", "tools/", "agent/", "experimental/", "Backups/", ".cleanhome/",
)

FORBIDDEN_PARTS = ("__pycache__",)

TEXT_SUFFIXES = (".js", ".html", ".css", ".json", ".xml", ".txt", ".md")

ALLOWED_URL_PREFIXES = (
    "http://tizen.org/",
    "https://tizen.org/",
    "http://www.w3.org/",
    "https://www.w3.org/",
)

URL_RE = re.compile(r"https?://[^\s\"'<>]+")
SECRET_PATTERNS = (
    ("private key", re.compile(r"-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----")),
    ("AWS access key", re.compile(r"\bAKIA[0-9A-Z]{16}\b")),
    ("Spotify refresh token", re.compile(r"spotifyRefreshToken\s*[:=]")),
)


def check(path: str, allow_family: bool = False) -> list[str]:
    errors: list[str] = []
    try:
        archive = zipfile.ZipFile(path)
    except (OSError, zipfile.BadZipFile) as exc:
        return ["cannot read %s as a .wgt: %s" % (path, exc)]

    with archive:
        names = [n for n in archive.namelist() if not n.endswith("/")]
        lowered = {n.lower() for n in names}

        for required in REQUIRED:
            if required.lower() not in lowered:
                errors.append("missing required file: %s" % required)

        for name in names:
            pure = PurePosixPath(name)
            base = pure.name
            if base in FORBIDDEN_NAMES:
                errors.append("forbidden file: %s" % name)
            if base.lower().endswith(FORBIDDEN_SUFFIXES):
                errors.append("forbidden file type: %s" % name)
            if name.startswith(FORBIDDEN_PREFIXES):
                errors.append("forbidden directory in package: %s" % name)
            if any(part in name for part in FORBIDDEN_PARTS):
                errors.append("build artifact in package: %s" % name)
            if not allow_family and (name.startswith("wallpapers/family/") or
                                     name.startswith("wallpapers/thumbs/family/")):
                errors.append("private family media in package (use --allow-family): %s" % name)

        for name in names:
            if not name.lower().endswith(TEXT_SUFFIXES):
                continue
            try:
                text = archive.read(name).decode("utf-8", "replace")
            except KeyError:
                continue
            for label, pattern in SECRET_PATTERNS:
                if pattern.search(text):
                    errors.append("%s contains a possible %s" % (name, label))
            for match in URL_RE.findall(text):
                if not match.startswith(ALLOWED_URL_PREFIXES):
                    errors.append("%s contains an outbound URL: %s" % (name, match))
            if name == "config.xml":
                if "<access " in text:
                    errors.append("config.xml still grants a network origin")
                if "privilege/internet" in text:
                    errors.append("config.xml still requests the internet privilege")
            if name == "index.html":
                if "config.js" in text:
                    errors.append("index.html still loads config.js")
                if "Content-Security-Policy" not in text:
                    errors.append("index.html is missing a Content-Security-Policy")

    return errors


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("wgt", help="path to the built .wgt")
    parser.add_argument("--allow-family", action="store_true",
                        help="allow wallpapers/family/* in this build")
    args = parser.parse_args()

    errors = check(args.wgt, allow_family=args.allow_family)
    if errors:
        for error in errors:
            print("FAIL:", error)
        print("\n%d package problem(s). Do not install this build." % len(errors))
        return 1
    digest = hashlib.sha256()
    with open(args.wgt, "rb") as handle:
        for block in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(block)
    print("package check: clean")
    print("sha256:", digest.hexdigest())
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
