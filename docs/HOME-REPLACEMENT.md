# Home replacement — host-side workflow

**Status:** H0 (read-only probe), H1 (offline transformer), and the host-side
half of H2 (preflight + offline recovery bundle) are implemented. Nothing here
writes to a TV yet. The H2 restore drill — pushing the unchanged stock DB and
power-cycling — is the next gate and requires the TV and the owner.

The standalone launcher remains the default release. This tooling is opt-in and
is never packaged into the `.wgt`.

## 1. Capture the TV without changing it

With Tizen Studio installed and the TV awake:

```powershell
python -m home probe --ip 192.168.4.32 --out snapshots\q70a-2026-12-03
```

If `api/v2` reports `firmwareVersion: "Unknown"`, read the firmware from
**Settings → Support → About This TV** and pass it:

```powershell
python -m home probe --ip 192.168.4.32 --out snapshots\q70a-2026-12-03 --firmware T-NKM2AKUC-2310.0
```

The snapshot is read-only toward system state. If a direct pull of the protected
database is denied, the adapter may stage a temporary copy under the TV's SDK
staging directory and removes it after the pull. It never edits the live
database.

The snapshot contains:

```text
device.json              model, firmware, DUID, Tizen, sdb version
db/app-context.db        the captured routing database
db/schema.json           the actual table/column schema
db/key_filter.json       the observed Home rules
db/managed_app.json      the observed managed apps
baseline.json            the report the transformer validates against
vconf.json               Home/wake key values (or null if absent)
tv/api-v2.json           the read-only device metadata
MANIFEST.json            hashes, integrity result, sidecar list
SHA256SUMS               every captured file
```

It does **not** collect certificates, remote tokens, Spotify tokens, or app
data. `snapshots/` is gitignored.

Verify it:

```powershell
python -m home verify --snapshot snapshots\q70a-2026-12-03
```

Stop if the DB fails `integrity_check`, there is not exactly one
**unconditional** `XF86Home` rule, or the model/firmware is not the expected
Q70A. A required vconf value that was *read* but is empty is also a stop. Stock
firmware may also carry conditional Home rules (for example a long-press
handler scoped to one package); those are reported, not treated as the route.

Some retail firmware closes the sdb shell channel. On that firmware
`vconftool` cannot be read at all; the probe records `vconf_status:
unavailable` and the preflight reports the gap as a warning while the route is
still proven from `key_filter`. Treat that as a known limit, not as a captured
value.

## 2. Preflight: the go/no-go report

`verify` proves the files were not altered. `preflight` turns the facts into the
decision:

```powershell
python -m home preflight --snapshot snapshots\q70a-2026-12-03 `
  --json-out snapshots\q70a-2026-12-03-preflight.json
```

It prints `verdict: GO` only when all of these hold:

- the model and firmware are on the allowlist;
- every recorded hash still matches and the DB passes `integrity_check`;
- the baseline schema hash matches the captured database;
- there is exactly one **unconditional** `XF86Home` rule, and it is owned by
  `com.samsung.tv.csfs`;
- every required vconf value that could be read is non-empty.

It also reports which mechanism the firmware appears to use (`key_filter` or
`unresolved`), whether the launcher package appears in the captured app list,
and the cold-boot status. A missing `startup_appid` is recorded as `unknown`,
not as success: it means a wall power cycle is expected to reach the stock
viewer. A launcher that is not installed yet is a warning, not a blocker, at H0.

When the firmware refuses the shell channel, `vconf` is recorded as
`unavailable` rather than guessed. The route is still proven from the database,
and the missing vconf values are listed as warnings so the owner can see exactly
what was not captured. They remain a hard blocker if the route is `unresolved`.

`GO` only clears the **backup gate**. It is not permission to apply anything.

## 3. Make the second offline copy

The snapshot is already a copy of the stock DB, but the recovery bundle is the
isolated, restore-ready artifact:

```powershell
python -m home backup --snapshot snapshots\q70a-2026-12-03 `
  --out "%USERPROFILE%\Backups\cleanhome\q70a-2026-12-03-a" --note "copy A"
python -m home backup --snapshot snapshots\q70a-2026-12-03 `
  --out "E:\cleanhome-backups\q70a-2026-12-03-b" --note "copy B"
python -m home check-backup --backup "%USERPROFILE%\Backups\cleanhome\q70a-2026-12-03-a"
```

The bundle copies the database, any sidecars, the baseline, vconf, and device
facts; it writes `BACKUP.json` and `SHA256SUMS`, and re-checks the DB integrity.
It refuses an unverified snapshot, an existing destination, or any hash
mismatch. It never includes certificates or tokens.

Keep copy B on a different device. A backup you have not verified and restored
is a hypothesis.

## 4. Produce a candidate database offline

```powershell
python -m home transform `
  --source snapshots\q70a-2026-12-03\db\app-context.db `
  --output build\home\app-context-candidate.db `
  --baseline snapshots\q70a-2026-12-03\baseline.json `
  --diff-out build\home\diff.json `
  --dry-run
```

The transformer:

- refuses a schema fingerprint that differs from the baseline;
- refuses a missing or duplicated `XF86Home` rule;
- refuses a Home target that is neither the captured stock value nor the
  already-applied value;
- updates exactly one `key_filter` row (`target_selector`, `args`);
- inserts exactly one `managed_app` row with `ui_type = NULL`;
- proves every other table and row is unchanged;
- is idempotent and deterministic for the same input;
- never opens the source read-write.

`--dry-run` proves the result and deletes the candidate. Remove `--dry-run` to
keep `build\home\app-context-candidate.db` for the H2 review.

## 5. What is still missing

The candidate is **not** installed by this tool. Before any TV write:

- [ ] H2: capture the stock DB with a verified hash and a second offline copy.
- [ ] H2: push the **unchanged** stock DB back and power-cycle; prove the TV
      boots and Samsung Home still works.
- [ ] H3: apply the candidate with read-back verification, then revert and
      prove the stock Home returns.

Until those pass, `home/` is a read-only and offline tool.

## 6. Commands

```text
python -m home probe        --ip <TV-IP> --out <dir> [--firmware <string>]
python -m home baseline     --db <db> --out <json> --model <model> --firmware <string>
python -m home transform    --source <db> --output <db> --baseline <json> [--dry-run]
python -m home verify       --snapshot <dir>
python -m home preflight    --snapshot <dir> [--json-out <json>]
python -m home backup       --snapshot <dir> --out <dir> [--note <text>]
python -m home check-backup --backup <dir>
```

The tests use synthetic databases and a fake adapter; no TV is required:

```powershell
python -m unittest discover -s tests -t . -v
```
