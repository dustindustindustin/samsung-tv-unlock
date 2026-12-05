"""Static checks that keep the launcher offline.

These tests read the shipped launcher files only. They do not start a server,
touch a TV, or need network access.
"""
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
LAUNCHER = ROOT / "apps" / "Launcher"

# Tizen XML namespaces and the app-control operation are identifiers, not
# outbound requests. Everything else that looks like a URL is forbidden.
ALLOWED_URLS = (
    "http://tizen.org/",
    "http://www.w3.org/",
    "https://tizen.org/",
)

FORBIDDEN = (
    "navigator.sendBeacon",
    "XMLHttpRequest",
    "WebSocket",
    "sdk.scdn.co",
    "api.spotify.com",
    "accounts.spotify.com",
    "api.open-meteo.com",
    "192.168.",
    "spotifyRefreshToken",
    "spotifyClientId",
)


def shipped_files():
    for pattern in ("*.js", "*.html", "*.css", "*.json", "*.xml", "*.svg"):
        yield from LAUNCHER.rglob(pattern)


class LauncherOfflineTests(unittest.TestCase):
    def test_no_forbidden_network_apis(self):
        for path in shipped_files():
            text = path.read_text(encoding="utf-8", errors="replace")
            for token in FORBIDDEN:
                self.assertNotIn(token, text, "%s contains %r" % (path.name, token))

    def test_no_unapproved_urls(self):
        url = re.compile(r"https?://[^\s\"'<>]+")
        for path in shipped_files():
            text = path.read_text(encoding="utf-8", errors="replace")
            for match in url.findall(text):
                self.assertTrue(
                    any(match.startswith(prefix) for prefix in ALLOWED_URLS),
                    "%s contains an outbound URL: %s" % (path.name, match),
                )

    def test_no_remote_script_or_config(self):
        html = (LAUNCHER / "index.html").read_text(encoding="utf-8")
        self.assertNotIn("config.js", html)
        self.assertNotRegex(html, r"<script[^>]+src=[\"']https?://")
        self.assertIn("Content-Security-Policy", html)

    def test_manifest_has_no_network_grant(self):
        manifest = (LAUNCHER / "config.xml").read_text(encoding="utf-8")
        self.assertNotIn("<access ", manifest)
        self.assertNotIn("privilege/internet", manifest)
        self.assertIn('background-support="disable"', manifest)

    def test_color_keys_are_registered(self):
        source = (LAUNCHER / "main.js").read_text(encoding="utf-8")
        self.assertIn("ColorF0Red", source)
        self.assertIn("registerKeyBatch", source)
        readme = (ROOT / "README.md").read_text(encoding="utf-8")
        self.assertNotIn("media keys", readme)

    def test_hdmi_uses_tvwindow_and_manifest_privilege(self):
        source = (LAUNCHER / "main.js").read_text(encoding="utf-8")
        manifest = (LAUNCHER / "config.xml").read_text(encoding="utf-8")
        self.assertIn("tvwindow.setSource", source)
        self.assertIn("org.tizen.tv-viewer", source)
        self.assertIn("http://tizen.org/privilege/tv.window", manifest)

    def test_icon_paths_are_local(self):
        source = (LAUNCHER / "main.js").read_text(encoding="utf-8")
        self.assertIn("function safeIconPath(", source)
        self.assertNotIn("img.src = app.iconPath", source)


if __name__ == "__main__":
    unittest.main()
