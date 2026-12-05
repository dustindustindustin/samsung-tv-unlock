# Emergency card — keep this open at the TV

Print this page before any Tier-2 change. It assumes the Home routing may have
been changed and something is wrong. **Do not improvise.** Do not factory-reset
as a first move.

## First: what is actually broken?

| Symptom | First action |
|---|---|
| Home opens nothing; TV otherwise works | Reinstall the same signed launcher, or restore the stock Home rule. |
| Home still opens Smart Hub | The change did not take. Check the `XF86Home` row and power-cycle at the wall. |
| TV works, `sdb` is unreachable | Check developer mode and the Host PC IP. Try Ethernet. Power-cycle. |
| TV boot-loops or shows no picture | Unplug at the wall for 10 seconds. Retry once. If `sdb` is still unreachable, service is the remaining path. |

## Restore order (mandatory)

1. **Restore the Home routing before uninstalling anything.**
   - Surgical: put the original `key_filter` row back and remove the
     `managed_app` row that was added.
   - Full-file: push the captured stock database.
2. Restore the original vconf values, if they were changed.
3. Power-cycle at the wall — not standby.
4. Press Home from an app and from a TV input. Both must reach Samsung Smart Hub.
5. Only then uninstall the launcher.

Never uninstall first. An uninstalled Home target can leave the Home key
pointing at nothing.

## What you need on hand

- The recovery bundle: `BACKUP.json`, `SHA256SUMS`, `db/app-context.db`
  (and any sidecars).
- The second copy on a different device.
- The recorded stock database SHA-256.
- The original vconf values from `vconf.json` — or the note that vconf was
  unreadable (`null`), which means do **not** guess or rewrite it.
- `docs/RECOVERY.md` for the full failure matrix.

## If the write path is unproven

On this firmware the sdb shell is allowlisted and the AU8000 `appinstall`
transport does not run. Do not improvise a new privilege path while the TV is in
a bad state. Restore what you can, then stop and record exactly what failed.

## Verify a bundle before trusting it

```powershell
python -m home check-backup --backup <bundle-directory>
```

It must print `backup: clean`. A bundle that fails is not a backup.

## Do not

- Do not run anything under `experimental/` on this TV.
- Do not factory-reset to "start clean".
- Do not push a database from a different firmware or a different capture.
- Do not edit vconf and the database at the same time.
- Do not uninstall the launcher while Home still points at it.

## Stop conditions

Stop and restore the stock state if:

- the Home rule is missing or duplicated;
- the schema differs from the captured baseline;
- a required vconf value is empty or unavailable when the apply needs it;
- the database fails `PRAGMA integrity_check`;
- the write path cannot be proven;
- the TV boot-loops;
- `sdb` becomes unreachable.

## Where the facts live

```text
snapshots/<stamp>/MANIFEST.json     hashes and the captured Home rule
snapshots/<stamp>/baseline.json     the stock rule and managed_app rows
snapshots/<stamp>/vconf.json        the original wake/Home values
<backup>/BACKUP.json                the recovery bundle manifest
<backup>/SHA256SUMS                 every file in the bundle
```
