# Home replacement — advanced, opt-in

This is the complete record of the Home-button takeover: what it can do, what was
verified on this specific TV, the exact workflow, and what is still blocked.
The standalone launcher is unaffected and remains the default release.

**Status as of 2026-12-05:**

| Phase | State |
|---|---|
| H0 — read-only capture on the Q70A | **Done** (`snapshots/q70a-first`) |
| H1 — offline DB transformer | **Done**, validated against the real capture |
| H2 — verified backup + restore drill | Host side done, including a post-install capture and **two verified copies**; the no-op restore drill is **blocked** on an unproven write path |
| H3 — apply Home key | Not started |
| H4 — wake / first-screen keys | Not started; vconf is unreadable on this firmware |
| H5 — productise and guard | Not started |
| Launcher install | **Installed** on 2026-12-05 (v0.8.7); standalone checklist passed on v0.8.1 |

Nothing in `home/` is packaged into the `.wgt`, and nothing runs automatically.

---

## 1. What "Home replacement" can actually mean here

The physical Home key is not the app. It is a routing rule in a system database.
Samsung's Smart Hub stays installed and remains the fallback for cold boot.

| Behaviour | Achievable? | Mechanism |
|---|---|---|
| Home key opens Clean Home | **Proven on a sibling AU8000; route confirmed on this Q70A** | `.app-context.db` `key_filter` rule |
| Return from a streaming app to Clean Home | Same condition | same |
| Wake from standby into Clean Home | **Unverified** — vconf is unreadable on this firmware | `db/appfw/home_appid`, `booting_appid_backup`, `first_screen/type` |
| Cold boot (wall power) into Clean Home | **Unknown on `T-NKM2AKUC`** — `startup_appid` cannot be read | `db/appfw/startup_appid`; absent on the AU8000 |
| Remove or replace Samsung's system UI | **No** | needs root or a Samsung system/partner signature |
| Survive a firmware update | **No** | an update may restore the stock database and keys |

**Practical result:** press Home and get Clean Home; Smart Hub remains reachable
on a cold boot if the AU8000 behaviour holds. That is the ceiling without root,
and it is reversible.

> **Evidence transfer.** The working proof was on `UA65AU8000UXKE` (AU8000,
> Kenya), firmware `T-NKLAUABC-2310.0`. The target is `QN85Q70AAFXZA` (Q70A, US),
> firmware `T-NKM2AKUC-2310.0`. Both are 2021 Tizen 6.0, but they are different
> model/firmware branches. Schema, Home rule, vconf keys, and transport can
> differ. H0 on the actual TV is a go/no-go, not a formality.

---

## 2. The target TV

| | |
|---|---|
| Model | `QN85Q70AAFXZA` — 2021 Q70A QLED, 85", US |
| Platform | Tizen 6.0 |
| Firmware | `T-NKM2AKUC-2310.0` |
| LAN | `192.168.4.32`; this PC is `192.168.4.38` (`developerIP`) |
| Developer mode | On |
| Certificate profile | `cleanhome-q70a`, privilege **Public**, DUID-bound |
| Tizen Studio | 6.1, at `%USERPROFILE%\tizen-studio` |

### First real capture — `snapshots/q70a-first`

| Fact | Value |
|---|---|
| DB | `/opt/dbspace/.app-context.db`, 57,344 bytes |
| DB SHA-256 | `5a5fdb1c270243733010da9b209fde1e170b080bb97141d106c67ff0be42ec44` |
| Integrity | `ok` |
| Sidecar | `.app-context.db-journal` (inactive, zeroed header) |
| Schema hash | `cf2cf02fbb95b4b387689ca4eb637f957daa777a807acb98421e1593e1c524f2` |
| Route | `key_filter` |
| App list | 43 apps (`vd_applist`) |

Findings that differ from the reference firmware:

- **Two `XF86Home` rows are stock.** The normal
  `com.samsung.tv.csfs` → `package:com.samsung.tv.csfs` rule
  (`entry_point:smarthub_key`, no selector), plus a conditional
  `org.tizen.remote-management` long-press rule. Only the first is the route.
- **The sdb shell is allowlisted.** `vd_applist` works; `id`, `duid`, and
  `vconftool` are refused with `closed`. So vconf could not be read at all, and
  the snapshot records `vconf_status: unavailable` instead of guessing.
- **The AU8000 write trick is not available as-is.** The UID-901
  `appinstall` transport depends on the shell, which this firmware closes.
- **The certificate DUID is not in `api/v2`.** That endpoint exposes a UUID; the
  real 13-character Unique Device ID is on the TV under
  **Settings → Support → About This TV** (scroll to *Smart Hub Information*).
- **The DB pulls directly.** No staging or UID-901 copy is needed to read it.

---

## 3. The mechanism (reference, not a universal contract)

File: `/opt/dbspace/.app-context.db`

```sql
-- register the app as a full-screen app (ui_type NULL, like the TV viewer)
INSERT OR IGNORE INTO managed_app(appid, ui_type, source)
  VALUES('tvunlock02.Launcher', NULL, NULL);

-- route the unconditional Home rule to the app id, not the package name
UPDATE key_filter
  SET target_selector='package:tvunlock02.Launcher', args=NULL
  WHERE key='XF86Home' AND appid='com.samsung.tv.csfs' AND on_selector='';
```

Key details that already cost debugging time:

- `package:` takes the **application id** (`tvunlock02.Launcher`), not the
  package (`tvunlock02`). The wrong value makes the Home key dead.
- The app must exist in `managed_app` with `ui_type = NULL`.
- The router reads the file at boot, so a power cycle is required.
- The replacement file inherits the directory's SMACK label; accepted on the
  reference firmware, unverified here.
- The update above is generated from the observed schema. Do not copy it blind
  to another firmware.

### Transport

Writing this path needs a privileged (`sdk`, UID 901) command channel. The only
known method is the installer package-name workaround:

```text
sdb shell 0 'appinstall tpk x.tpk`<command>`.tpk'
```

On this TV the shell is allowlisted, so that primitive currently fails. It is
also the most dangerous code in the project: a package name becomes command
execution. Any implementation must be a fixed, audited primitive — never a
general shell, never string-interpolated with user input. If a write path is
found, test it first with a harmless file, with the owner present.

---

## 4. Risk and route choice

This is **Tier 2**: it changes boot/Home behaviour, not just an app.

- Home points at a missing app → Home does nothing.
- An interrupted `rm`/`cp` of the DB → corruption or boot loop.
- Wrong firmware/schema → router rejects or the TV misbehaves.
- A firmware update silently restores stock state (harmless, just undone).
- If the TV will not boot and `sdb` is unreachable, service may be the only path.

It is not firmware flashing or root, and it does not touch read-only partitions.
It is still not "just an app".

| Path | Gets you | Risk | Verdict |
|---|---|---|---|
| **A1. Live DB Home takeover** | Home key, warm wake, return from apps | High but bounded; proven on a sibling AU8000, not here | **Primary** |
| **A2. Signed manifest carrier** | Home key without live SQLite editing | Medium-high; rule ownership/uninstall hazard; unproven on Tizen 6.0 | Fallback if A1 is blocked |
| B. CleanFrame native helper | Same, maybe cold boot | Very high; needs native ARMv7 + UWP bypass | No |
| C. Root | Full control | Extreme; possible brick, warranty | No |
| D. Autorun Last App + remote launch | Cold boot back into the last app; Home stays Samsung | None | **Safety net** |
| E. Samsung partner app | True replacement | Needs Samsung signing | Unavailable |

Keep Path D working at all times. A2 is only worth revisiting if the live write
path stays blocked.

---

## 5. The read-only gate (H0) — results

| Check | Result |
|---|---|
| Model and firmware match the allowlist | Pass — `QN85Q70AAFXZA` / `T-NKM2AKUC-2310.0` |
| `sdb connect` and `sdb devices` | Pass |
| Developer mode / Host PC IP | Pass — `developerIP` is this PC |
| `sdb capability` recorded | Pass — shell, root, and appcmd are disabled/restricted |
| UID-901 transport (`id`, `uname`) | **Fail — shell closed** |
| `.app-context.db` readable | Pass — direct `pull` |
| Schema and `key_filter` / `managed_app` rows | Pass — captured in `baseline.json` |
| vconf Home/wake keys | **Fail — `vconftool` refused** |
| Home mechanism identified | Pass — `key_filter` |
| Launcher installed under this certificate | **Pass** — v0.8.7 installed 2026-12-05; launched via `sdb shell 0 was_execute` |
| Standalone app checklist | **Pass** — owner-verified 2026-12-05, including HDMI/source switching and resume |
| Post-install snapshot | **Pass** — `q70a-post-install-2026-12-05`; `verify` clean, `preflight` `GO` |
| Stock DB hash + integrity | Pass |
| Second offline copy | Pass — stock and post-install copies |

**Stop rule:** an empty required value, schema mismatch, missing rule, or failed
pull means stop. An empty baseline is indistinguishable from "no value".

---

## 6. Capture and verify (read-only)

With Tizen Studio installed and the TV awake:

```powershell
python -m home probe --ip 192.168.4.32 --out snapshots\q70a-first --firmware T-NKM2AKUC-2310.0
python -m home verify --snapshot snapshots\q70a-first
python -m home preflight --snapshot snapshots\q70a-first --json-out snapshots\q70a-first-preflight.json
```

`api/v2` reports `firmwareVersion: "Unknown"` on this TV, so `--firmware` is
required. The firmware is also on **Settings → Support → About This TV**.

`probe` refuses to overwrite an existing directory, so use a new stamp for a
fresh capture. `q70a-first` is the reviewed stock capture and must not be
replaced in place.

The snapshot is read-only toward system state. If a direct pull is denied, the
adapter may stage a temporary copy under the TV's SDK staging directory and
removes it after the pull.

Contents:

```text
device.json              model, firmware, DUID (if readable), Tizen, sdb version
db/app-context.db        the captured routing database (+ any sidecars)
db/schema.json           the actual table/column schema
db/key_filter.json       the observed Home rules
db/managed_app.json      the observed managed apps
baseline.json            the report the transformer validates against
vconf.json               Home/wake values (null when unreadable)
tv/api-v2.json           read-only device metadata
tv/app-list.txt          the captured app list, when the shell allows it
MANIFEST.json            hashes, integrity result, sidecar list
SHA256SUMS               every captured file
```

`snapshots/` is gitignored. No certificates, tokens, or app data are collected.

### Preflight

`verify` checks the `SHA256SUMS` file and the manifest hashes. It detects
accidental corruption and partial edits; it is **not** a cryptographic
signature, so a writer who can rewrite every hash on disk can still forge a
consistent snapshot. `preflight` turns the facts into a decision. It prints
`verdict: GO` only when:

- model and firmware are on the allowlist;
- every recorded hash matches and the DB passes `integrity_check`;
- the baseline schema hash matches the captured database;
- there is exactly one **unconditional** `XF86Home` rule owned by
  `com.samsung.tv.csfs`;
- every required vconf value that could be read is non-empty.

It also reports the route (`key_filter` / `unresolved`), whether the launcher is
in the app list, and the cold-boot status. Conditional long-press rules are
reported separately and are not treated as the route. When the shell is closed,
vconf is reported as `unavailable`: a warning while the route is `key_filter`, a
blocker if the route is `unresolved`.

`GO` clears only the **backup gate**. It is not permission to apply anything.

### Post-install capture — `snapshots/q70a-post-install-2026-12-05`

Captured read-only on 2026-12-05 after installing the launcher.

| Fact | Result |
|---|---|
| `verify` | `snapshot: clean` |
| `preflight` | `verdict: GO for the backup gate` |
| DB SHA-256 | `5a5fdb1c270243733010da9b209fde1e170b080bb97141d106c67ff0be42ec44` (unchanged from stock) |
| Schema hash | `cf2cf02fbb95b4b387689ca4eb637f957daa777a807acb98421e1593e1c524f2` (unchanged) |
| Launcher in app list | Yes — `tvunlock02.Launcher`, `app_installed: true` |
| `managed_app` | Launcher not present yet; the transformer inserts it |
| Sidecars | Active `-journal` captured (33,344 bytes); `-wal`/`-shm` absent |
| Warnings | Journal/WAL present; vconf unreadable; one conditional `XF86Home` rule |

The launcher install did not change the main `.app-context.db` file. The
subsequent v0.8.2–v0.8.7 app-only updates also leave this database unchanged, so
the capture remains the post-install baseline. A quiesced capture remains safer
for the eventual restore drill.

---

## 7. Recovery bundles (H2 host side)

The snapshot is a copy of the stock DB; the bundle is the isolated,
restore-ready artifact.

```powershell
python -m home backup --snapshot snapshots\q70a-first `
  --out "%USERPROFILE%\Backups\cleanhome\q70a-first-a" --note "copy A"
python -m home backup --snapshot snapshots\q70a-first `
  --out E:\cleanhome-backups\q70a-first-b --note "copy B"
python -m home check-backup --backup "%USERPROFILE%\Backups\cleanhome\q70a-first-a"
```

The bundle copies the database, any sidecars, the baseline, vconf, and device
facts; it writes `BACKUP.json` and `SHA256SUMS`, and re-checks integrity. New
bundles (`checksum_version: 2`) include `BACKUP.json` in `SHA256SUMS`, so
`check-backup` detects a deleted checksum file or a manifest-only edit. It
refuses an unverified snapshot, an existing destination, or a hash mismatch. It
never includes certificates or tokens. There is no signature; a writer who can
rewrite every hash can still forge a consistent bundle.

**Current copies (verified 2026-12-03 and 2026-12-05):**

| Copy | Location | Result |
|---|---|---|
| Stock A | `%USERPROFILE%\Backups\cleanhome\q70a-first-a` | `backup: clean` |
| Stock B | `E:\cleanhome-backups\q70a-first-b` (USB) | `backup: clean` |
| Post-install A | `%USERPROFILE%\Backups\cleanhome\q70a-post-install-2026-12-05-a` | `backup: clean` |
| Post-install B | `E:\cleanhome-backups\q70a-post-install-2026-12-05-b` (USB) | `backup: clean` |

Each bundle's `SHA256SUMS` now covers its own `BACKUP.json`; separately created
copies are not expected to be byte-identical (notes/timestamps differ). Keep
copy B on a different device. A backup you have not restored is a hypothesis.

---

## 8. Candidate database (H1, offline)

```powershell
python -m home baseline `
  --snapshot snapshots\q70a-post-install-2026-12-05 `
  --out build\home\baseline.json

python -m home transform `
  --source snapshots\q70a-post-install-2026-12-05\db\app-context.db `
  --output build\home\app-context-candidate.db `
  --baseline build\home\baseline.json `
  --diff-out build\home\diff.json `
  --dry-run
```

The baseline is bound to the capture: `home baseline --snapshot` verifies the
snapshot's checksums, rebuilds the report from the captured database, and
records `provenance` (database and manifest SHA-256). It does not accept
operator `--model`/`--firmware` flags in that mode. The transformer refuses a
baseline with no verified provenance unless
`--allow-unverified-baseline` is passed explicitly; `home baseline --db ...`
likewise requires `--allow-unverified`. Preflight additionally checks that the
baseline's model, firmware, schema hash, and `key_filter`/`managed_app` rows
match the captured database.

The older `snapshots/q70a-post-install-2026-12-05/baseline.json` predates the
provenance field, so preflight warns about it (the snapshot still reports GO).
Rebuild a verified baseline with the command above before the H3 apply.

The transformer:

- refuses a schema fingerprint that differs from the baseline;
- requires exactly one **unconditional** Home rule and leaves conditional ones
  untouched;
- refuses a Home target that is neither the captured stock value nor the
  already-applied value;
- updates exactly one `key_filter` row (`target_selector`, `args`);
- inserts exactly one `managed_app` row with `ui_type = NULL`;
- proves every other table and row is unchanged;
- is logically idempotent (byte-for-byte SQLite output can vary by build);
- recovers an inactive journal on its private copy and never touches the source.

On the real capture it produced one row update (`rowid 86`) and one insert
(`managed_app` rowid 91), with candidate SHA-256
`33cfc81057cb7e71021008e45980fe60111a1086b6ea852fde5982605fd51e92`.
The dry-run was repeated against `q70a-post-install-2026-12-05` and produced the
same candidate hash, one row update, and one insert. Dry-run deletes the
candidate; remove `--dry-run` to keep it for review.

`build/` is gitignored.

---

## 9. What is still missing before any write

- [ ] **A proven write path.** `sdb pull` works; writing to `/opt/dbspace` has
      not been tested. The UID-901 route is closed on this firmware.
- [ ] **The no-op restore drill.** Push the unchanged stock DB, power-cycle,
      and prove the TV boots and Samsung Home still works.
- [x] **The launcher install.** v0.8.7 installed 2026-12-05; launch confirmed
      with `sdb shell 0 was_execute tvunlock02.Launcher` after a Tizen CLI
      `tizen run` NPE.
- [x] **Physical standalone checklist.** Owner reports all on-device app
      behaviors passed on 2026-12-05, including HDMI/source switching and
      resume. Uninstall was not performed.
- [ ] **vconf / wake keys.** Unreadable on this firmware; H4 cannot proceed
      without a read path.
- [ ] **Owner acceptance of Tier-2 risk and warranty impact**, before the first
      intentional change.
- [x] **A fresh snapshot after the launcher install** —
      `snapshots/q70a-post-install-2026-12-05`; `verify` clean, `preflight`
      `GO`, two verified recovery bundles. The launcher install did not change
      the main DB.

Until those pass, `home/` is read-only toward the TV database. The probe may
create a temporary UID-901 staging copy and removes it in a `finally` block.

---

## 10. Phase gates and deliverables

### H3 — Apply the Home key only

Not implemented yet. The planned `home/apply.py` interface is
`--dry-run`, `--apply`, `--revert`, `--verify`: guard → backup → transform →
push → pull back → diff → power-cycle prompt → physical check. Verify Home from
Smart Hub, from a streaming app, and from a TV input. Then test surgical revert
immediately. Do not assume this command exists today.

**Gate:** apply and revert both proven on the device, twice.

### H4 — Wake / first-screen keys

Same tool, `--wake`. Set existing vconf keys, read back, power-cycle. Test
standby/wake, cold boot, and *Autorun Last App*. Document the cold-boot limit
as a product fact.

**Gate:** warm wake works or is declared unachievable; revert proven.

### H5 — Productise and guard

One CLI (`home/cli.py`): model/firmware allowlist, baseline-drift detection,
idempotent apply/revert, uninstall guard (refuse to uninstall while Home points
at the app), firmware-update detection, and a read-only safe mode.

### H6 — Release split

`hardening/standalone-offline` stays the safe app. `feature/home-replacement`
stays the opt-in tool. Docs state the cold-boot limit, the firmware-update
caveat, and the recovery runbook up front.

---

## 11. Commands

```text
python -m home probe        --ip <TV-IP> --out <dir> [--firmware <string>]
python -m home baseline     --snapshot <dir> --out <json>
python -m home baseline     --db <db> --out <json> --model <model> --firmware <string> --allow-unverified
python -m home transform    --source <db> --output <db> --baseline <json> [--dry-run] [--allow-unverified-baseline]
python -m home verify       --snapshot <dir>
python -m home preflight    --snapshot <dir> [--json-out <json>]
python -m home backup       --snapshot <dir> --out <dir> [--note <text>]
python -m home check-backup --backup <dir>
```

Host checks (tests, secret scan, compile, PowerShell syntax):

```powershell
powershell -ExecutionPolicy Bypass -File tools/test-home.ps1
```

The tests use synthetic databases and a fake adapter; no TV is required.

---

## 12. Layout

```text
home/
  __init__.py
  sdb.py          # the single place that talks to sdb; fixed, allowlisted reads
  probe.py        # read-only snapshot orchestration
  guards.py       # model/firmware/schema/Home-rule/drift checks
  baseline.py     # baseline report from a captured database
  transform.py    # offline candidate database; no TV I/O
  preflight.py    # host-side go/no-go analysis
  backup.py       # verified offline recovery bundle
  cli.py          # argparse entry point
docs/
  HOME-REPLACEMENT.md   # this document
  RECOVERY.md           # backup, revert order, failure matrix
  EMERGENCY-CARD.md     # one page for the TV
  CERTIFICATE.md        # Tizen Studio and Samsung certificate
  DEVICE-TEST.md        # device checklist, standalone + Home gate
```

`sdb.py` exposes fixed read templates (UID commands, allowlisted vconf/DB
paths, generated staging names) with timeouts. It has no public arbitrary shell
or push primitive; local subprocesses are argv lists, never `shell=True`.

---

## 13. Risks and mitigations

| Risk | Mitigation |
|---|---|
| DB write interrupted → corrupt/boot loop | verified backup, no-op restore drill, second copy |
| Home points at a missing app | revert-before-uninstall guard; reinstall path |
| Wrong firmware/schema | hard allowlist by model + firmware + schema hash |
| Transport patched or closed | fail closed; read-only probe first; no root fallback |
| Firmware update resets state | detect drift; document re-apply |
| Stale full-DB restore undoes unrelated changes | surgical revert by default |
| Secret leakage | no certs/tokens in snapshots; backups outside git |
| Warranty/ToS | owner accepts explicitly before H2 |

---

## 14. Open decisions

1. Cold boot: is "cold boot reaches the TV viewer, Home reaches Clean Home"
   acceptable if that is what the hardware allows?
2. Accept the Tier-2 risk and warranty implications for this TV?
3. Who holds the second offline copy? (USB copy B exists; confirm where it is
   stored between sessions.)
4. If the live write path stays blocked, is Path A2 (signed manifest carrier)
   worth researching, or is the project done at the standalone app?
5. Enable *Autorun Last App* now as a no-risk improvement while the takeover is
   gated?

---

## 15. Definition of done

- H0 confirms the device and the Home mechanism. **Done.**
- A verified, byte-exact stock backup exists in two offline locations. **Done.**
- The unchanged restore drill has passed on the actual TV.
- Home key and warm wake can be applied and reverted, repeatedly, with read-back
  verification.
- Uninstall is guarded and documented.
- The cold-boot limit and firmware-update behaviour are stated plainly.
- The standalone release remains unchanged and safe.
- The tool refuses unknown models, firmware, schemas, and drifted state.
