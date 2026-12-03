# Home replacement — host-side workflow

**Status:** H0 (read-only probe) and H1 (offline transformer) are implemented.
Nothing here writes to a TV yet. H2 — the verified backup and no-op restore
drill — is the next gate and requires the TV.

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

Stop if any required vconf value is empty, the DB fails `integrity_check`, there
is not exactly one `XF86Home` rule, or the model/firmware is not the expected
Q70A.

## 2. Produce a candidate database offline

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

## 3. What is still missing

The candidate is **not** installed by this tool. Before any TV write:

- [ ] H2: capture the stock DB with a verified hash and a second offline copy.
- [ ] H2: push the **unchanged** stock DB back and power-cycle; prove the TV
      boots and Samsung Home still works.
- [ ] H3: apply the candidate with read-back verification, then revert and
      prove the stock Home returns.

Until those pass, `home/` is a read-only and offline tool.

## 4. Commands

```text
python -m home probe     --ip <TV-IP> --out <dir> [--firmware <string>]
python -m home baseline  --db <db> --out <json> --model <model> --firmware <string>
python -m home transform --source <db> --output <db> --baseline <json> [--dry-run]
python -m home verify    --snapshot <dir>
```

The tests use synthetic databases and a fake adapter; no TV is required:

```powershell
python -m unittest discover -s tests -t . -v
```
