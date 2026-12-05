# Recovery runbook

This is the document to keep open during any Home-routing change. It describes
what is recoverable, what is not, and the order that keeps the TV usable.

Print [`EMERGENCY-CARD.md`](EMERGENCY-CARD.md) before the change; it is the
one-page version for use at the TV.

**Current state (2026-12-05):** a byte-exact stock capture exists at
`snapshots/q70a-first`, with a second post-install capture at
`snapshots/q70a-post-install-2026-12-05` (`verify` clean, `preflight` `GO`).
Both have two hash-checked bundles: stock and post-install, one on the PC and
one on USB. Bundles created before the `checksum_version: 2` change still verify
against their file list, but they do not cover `BACKUP.json` itself; recreate
them for the stronger check. The DB SHA-256 is
`5a5fdb1c270243733010da9b209fde1e170b080bb97141d106c67ff0be42ec44`.
No write to `/opt/dbspace` has been attempted, and the transport that would do it
is **unproven** — the AU8000 shell-based method is closed on this firmware. Do not
start a restore until a harmless write and the no-op drill have passed.

## The two tiers

| Tier | Change | Undo |
|---|---|---|
| 0 | Install / launch / uninstall the launcher | `tizen uninstall -p tvunlock02` |
| 2 | Home routing in `.app-context.db`; wake keys in vconf | Restore the captured DB (and exact vconf values only if they were changed), **then** uninstall |

Tier 0 is routine. Tier 2 is the risky one. Do not start Tier 2 without a
verified baseline and a restore path that has actually been tested.

## Before any write

1. Capture a read-only snapshot:
   ```powershell
   python -m home probe --ip <TV-IP> --out snapshots\<stamp> [--firmware <string>]
   python -m home verify --snapshot snapshots\<stamp>
   python -m home preflight --snapshot snapshots\<stamp> --json-out snapshots\<stamp>-preflight.json
   ```
2. Confirm the preflight says `GO` and the snapshot contains:
   - `db/app-context.db` and any `-journal`/`-wal`/`-shm`;
   - `baseline.json` with exactly one **unconditional** `XF86Home` rule
     (conditional long-press rules are expected and reported separately);
     rebuild it with `home baseline --snapshot <dir>` so it carries verified
     provenance (preflight warns when the field is missing);
   - non-empty `home_appid`, `booting_appid_backup`, and `first_screen/type`,
     or `vconf_status: unavailable` if the firmware closes the shell channel;
   - the exact model and firmware.
3. Create the recovery bundle and copy it to a **second offline location**
   (another machine or USB). The repository is not a backup: `snapshots/` is
   gitignored.
   ```powershell
   python -m home backup --snapshot snapshots\<stamp> --out "%USERPROFILE%\Backups\cleanhome\<stamp>-a"
   python -m home backup --snapshot snapshots\<stamp> --out E:\cleanhome-backups\<stamp>-b
   python -m home check-backup --backup "%USERPROFILE%\Backups\cleanhome\<stamp>-a"
   ```
4. Record the SHA-256 of the database and the `SHA256SUMS` file.
5. **Restore drill:** push the unchanged stock DB back through the same
   transport, power-cycle, and verify that the TV boots and Samsung Home still
   works. If this cannot be done, do not proceed.

First prove the transport itself with a harmless write (create a test file and
delete it) while the owner is present. On `T-NKM2AKUC` the shell-based UID-901
method is closed, so the write path is the open question. If a harmless write
fails, stop: H3 is not possible on this firmware without a new transport.

A backup you have not restored is a hypothesis, not a backup.

## Apply order

> **No apply/restore command is implemented yet.** `home/` can snapshot,
  transform, and verify bundles, but it cannot push a database or vconf value.
  The steps below are the gate for the future `home/apply.py`, not something to
  improvise with sdb.

1. Install the signed launcher and verify it launches from the TV's app list.
2. Capture a fresh snapshot (the app installation changes `managed_app`).
3. Build and inspect the candidate DB offline.
4. Apply the candidate, read the file back, and compare the two rows.
5. Power-cycle at the wall.
6. Verify physically: Home from Smart Hub, Home from a streaming app, Home from
   a TV input. Then revert and verify the stock route returns before re-applying.

## Revert order — this order is mandatory

1. Restore the Home routing:
   - surgical: put the original `key_filter` row back and remove the
     `managed_app` row we added; or
   - full-file: push the captured stock DB and its sidecars.
2. Restore the original vconf values **only if H4 changed them**. H4 has not
   run, and vconf is unreadable on this firmware, so there is nothing to restore
   yet. Do not guess values.
3. Power-cycle at the wall (not standby).
4. Press Home from an app and from a TV input; both must reach Samsung Smart Hub.
5. Only then uninstall the launcher:

   ```powershell
   tizen uninstall -p tvunlock02
   ```

Never uninstall first. An uninstalled Home target can leave the Home key
pointing at nothing.

## Failure matrix

| Symptom | What to do |
|---|---|
| Home key does nothing; TV otherwise works | Reinstall the launcher, or restore the stock DB. Do not factory-reset. |
| Home key opens Smart Hub instead | The change did not take; check the row and power-cycle. |
| TV boots, but `sdb` is unreachable | Check developer mode and Host PC IP; try Ethernet; power-cycle. |
| TV boot-loops or will not boot | Unplug for 10 seconds and retry. If `sdb` is still unreachable, service is the only remaining path. |
| Firmware update restores stock Home | Expected. Re-run the read-only probe; re-apply only if the schema still matches. |
| Candidate DB is corrupt or wrong | Discard it; re-run the transformer from the captured stock DB. |
| Someone else changed the DB since capture | Stop. The baseline is no longer true. Capture a new one. |

## What this cannot restore

There is no public full-image export on Samsung TVs. The following are **not**
in the backup and cannot be restored by this project:

- picture and sound settings;
- channel list and tuner state;
- Samsung account state;
- installed-app data and login sessions;
- the stock firmware itself.

Tier 2 only changes the Home routing rows and the wake keys. Everything else
should remain untouched, which is exactly why the transformer proves that every
other table and row is unchanged.

## Do not use

Do **not** run anything under `experimental/` on this TV:

- `backup-tv.sh` never captured the routing database and collects tokens;
- `revert.py` and `tv_home_db.py` use an unverified command-injection path and
  write live system databases;
- the old Home-button notes do not include this Q70A's baseline.

Use only `home/` and the commands in `docs/HOME-REPLACEMENT.md`.
