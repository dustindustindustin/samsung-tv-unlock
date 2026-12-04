#!/usr/bin/env python3
"""Fail if the working tree contains obvious credentials.

Scans tracked and untracked (non-ignored) files, plus the ignored
apps/Launcher/config.js if it exists. This is a guardrail, not a full secret
scanner: run gitleaks/trufflehog as a second signal when available.
"""
from __future__ import annotations

import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

PATTERNS = [
    ("private key", re.compile(r"-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----")),
    ("AWS access key", re.compile(r"\bAKIA[0-9A-Z]{16}\b")),
    ("GitHub token", re.compile(r"\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{36}\b")),
    ("Slack token", re.compile(r"\bxox[baprs]-[A-Za-z0-9-]{10,}\b")),
    ("OpenAI-style key", re.compile(r"\bsk-[A-Za-z0-9]{20,}\b")),
    ("Spotify refresh token", re.compile(
        r"spotifyRefreshToken\s*[:=]\s*[\"'](?!YOUR_|xxxx|<|\.\.\.)[^\"']{20,}")),
    ("secret assignment", re.compile(
        r"(?i)\b(?:client_secret|refresh_token|access_token)\b\s*[:=]\s*"
        r"[\"'](?!YOUR_|xxxx|<|\.\.\.)[^\"']{20,}")),
]


def candidate_files() -> tuple[list[Path], bool]:
    names: list[str] = []
    git_ok = False
    for args in (["ls-files", "-z"], ["ls-files", "--others", "--exclude-standard", "-z"]):
        try:
            raw = subprocess.run(["git", *args], cwd=ROOT, capture_output=True, check=True).stdout
            git_ok = True
        except (OSError, subprocess.CalledProcessError):
            continue
        names.extend(part.decode("utf-8", "replace") for part in raw.split(b"\0") if part)
    paths = [ROOT / name for name in sorted(set(names))]
    config = ROOT / "apps" / "Launcher" / "config.js"
    if config.exists() and config not in paths:
        paths.append(config)
    return paths, git_ok


def scan(path: Path) -> list[tuple[int, str, str]]:
    try:
        raw = path.read_bytes()
    except OSError:
        return []
    if b"\0" in raw[:1024]:
        return []
    text = raw.decode("utf-8", "replace")
    hits = []
    for number, line in enumerate(text.splitlines(), 1):
        for label, pattern in PATTERNS:
            if pattern.search(line):
                hits.append((number, label, line.strip()[:160]))
    return hits


def main() -> int:
    paths, git_ok = candidate_files()
    if not git_ok:
        print("secret scan: git is unavailable; refusing to report clean", file=sys.stderr)
        return 1
    findings = 0
    for path in paths:
        for number, label, _line in scan(path):
            findings += 1
            # Never echo the matched value: it may be the secret itself.
            print("%s:%d: possible %s" % (path.relative_to(ROOT), number, label))
    if findings:
        print("\n%d possible secret(s) found. Do not commit or upload these files." % findings)
        return 1
    print("secret scan: clean")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
