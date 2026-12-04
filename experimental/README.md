# Experimental / quarantined tooling

**Status: unsupported. Not part of the standalone Clean Home release.**

These files are quarantined here. They are kept for reference and future
research only. They are not wired into the supported build or the release
package.

Do **not** run these on a household TV or home network without a separate,
device-specific review and an explicit recovery plan:

- `tools/backup-tv.sh` — collects certificates, remote-control tokens, and Spotify tokens by default.
- `tools/revert.py`, `tools/revert.sh` — use an unsupported command-injection technique and write live system databases/vconf.
- `tools/tv_home_db.py` — overwrites the live app service database.
- `tools/spotify_service.py`, `tools/install-spotify-service.sh` — the bridge binds `0.0.0.0`, has no authentication, and uses wildcard CORS; the service installer also auto-starts it.
- `tools/dump-server.py` — the collector for the launcher's old `/perf`, `/caps`, and `/dump` beacons.
- `tools/bridge_stub.py`, `agent/`, `tools/deploy.py` — an unauthenticated remote command channel for the old TV agent.
- `install.py`, `installer/` — the old guided installer. It shells out to `tools/deploy-launcher.sh`, so it is not Windows-ready.
- `docs/HOME-BUTTON.md` — the unsupported Home-key/system-database procedure.
- `docs/spotify.md`, `docs/SETUP-full.md`, `docs/findings.md`, `docs/CLEANMYSAMSUNGTV.md` — original full-scope documentation and probe notes.

Paths inside the moved scripts may be stale after the move. That is intentional:
they are not maintained or supported.

The supported standalone path is:

- `apps/Launcher/` — the launcher itself
- `tools/preview.sh` — local browser preview
- `tools/deploy-launcher.sh` — build and install the signed WGT
- `tools/prepare-family-wallpapers.py` — local family-photo staging

See [`../docs/TVR-FIX-PLAN.md`](../docs/TVR-FIX-PLAN.md) for current status and
[`../docs/archive/HARDENING-PLAN.md`](../docs/archive/HARDENING-PLAN.md) for the historical
hardening record.
