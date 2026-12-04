# Home Replacement — Development Plan

**Status:** proposed, not approved. No TV writes have been made.
**Base:** `hardening/standalone-offline` @ `3cdcf1b`
**Related:** `HARDENING-PLAN.md`, `experimental/docs/HOME-BUTTON.md`,
`experimental/docs/CLEANMYSAMSUNGTV.md`, `experimental/tools/tv_home_db.py`

**Target TV (owner-supplied):**

| | |
|---|---|
| Model | `QN85Q70AAFXZA` — 2021 Q70A QLED, 85", US (`AFXZA`) |
| Platform generation | 2021, **Tizen 6.0** |
| Firmware | `T-NKM2AKUC-2310.0` |
| Home-button proof | `UA65AU8000UXKE`, Tizen 6.0, `T-NKLAUABC-2310.0` |
| Status | **Probed read-only on 2026-12-03. No writes. Home route is `key_filter`.** |

This document plans the move from **Option A (standalone app)** to a gated
**Home takeover**. It does not authorise touching the TV. Every write phase has
an explicit owner gate.

## Implementation status (host-side)

- [x] H0 read-only probe: `home/probe.py`, `home/sdb.py`, `python -m home probe`.
- [x] H1 offline transformer: `home/transform.py`, `home/guards.py`,
      `home/baseline.py`, synthetic fixture tests.
- [x] H0 analysis: `home/preflight.py`, `python -m home preflight` (go/no-go,
      route choice, cold-boot status).
- [x] H2 host side: `home/backup.py`, `python -m home backup` /
      `check-backup` (verified offline bundle, two-copy workflow).
- [x] Certificate and recovery docs: `docs/CERTIFICATE.md`,
      `docs/RECOVERY.md`, `docs/HOME-REPLACEMENT.md`,
      `docs/EMERGENCY-CARD.md`.
- [x] Tizen bootstrap script: `tools/setup-tizen.ps1` (run elevated).
- [x] H0 capture on the real `QN85Q70AAFXZA` (`snapshots/q70a-first`).
- [x] H2 two offline recovery copies: `%USERPROFILE%\Backups\cleanhome\q70a-first-a`
      and `E:\cleanhome-backups\q70a-first-b` (USB-DRIVE); both verify `clean`
      and their `SHA256SUMS` are identical.
- [ ] H2 no-op restore drill (push the unchanged stock DB, power-cycle) — needs
      the owner and a proven write path.
- [ ] H3 apply Home key, H4 wake keys, H5 guards/productisation.

Current test count: 105 (27 existing + 78 host-side Home tests). The TV has been
probed read-only; no system state has been written.

### First real capture — `2026-12-03`

- Model and firmware match the allowlist.
- `developerMode` is on and `developerIP` is this PC (`192.168.4.38`).
- `/opt/dbspace/.app-context.db` pulls directly (57,344 bytes, SHA-256
  `5a5fdb1c…2ec44`), with an inactive `-journal` sidecar.
- The DB has **two** `XF86Home` rows: the normal
  `com.samsung.tv.csfs` → `package:com.samsung.tv.csfs` rule
  (`entry_point:smarthub_key`, no selector), plus a conditional
  `org.tizen.remote-management` long-press rule. Only the first is the route.
- The sdb shell is allowlisted: `vd_applist` works (43 apps), but `id`, `duid`,
  and `vconftool` are refused with `closed`. So vconf could not be read; the
  snapshot records `vconf_status: unavailable`. **This also means the UID-901
  `appinstall` write trick from the AU8000 is not available as-is.**
- The certificate DUID is not in `api/v2` (that only exposes a UUID); it must be
  read from the TV's Support → Contact Samsung screen.

---

## 1. What "full home replacement" can actually mean on this TV

The physical Home key is not the app. It is a routing row in a system database.
Samsung's Smart Hub remains installed and is still the fallback for cold boot.
So the honest target is:

| Behaviour | Achievable? | Mechanism |
|---|---|---|
| Home key opens Clean Home | **Proven on the AU8000; expected here, pending H0** | `.app-context.db` `key_filter` row |
| Return from a streaming app to Clean Home | Same condition | same |
| Wake from standby into Clean Home | **Unverified here** — vconf is unreadable on this firmware | `db/appfw/home_appid`, `booting_appid_backup`, `first_screen/type` |
| Cold boot (wall power) into Clean Home | **Unknown on `T-NKM2AKUC`** — check `startup_appid` | `db/appfw/startup_appid`; absent on the AU8000 |
| Remove or replace Samsung's system UI | **No** | would require root or a Samsung system/partner signature |
| Survive a firmware update | **No** | update may restore stock DB and keys |

**Practical result:** you press Home and get your app; you never see Smart Hub
unless you ask for it. If the AU8000 behaviour holds, a cold boot still starts
on the TV viewer. That is the ceiling without root. It is a large improvement
and it is reversible.

> **Evidence transfer — read this first.** The working proof was on a
> `UA65AU8000UXKE` (AU8000, Kenya) with firmware `T-NKLAUABC-2310.0`. The target
> is a `QN85Q70AAFXZA` (Q70A, US) on `T-NKM2AKUC-2310.0`. Both are 2021 Tizen
> 6.0, but they are different model/firmware branches. The `key_filter` schema,
> the stock Home rule, the vconf keys, and the UID-901 transport can all differ.
> **H0 is a go/no-go for this specific TV, not a formality.**
>
> There is also a documentation conflict to reconcile:
> `CLEANMYSAMSUNGTV.md` says the Home button was "deliberately not attempted"
> and probably cannot be ported. The later `HOME-BUTTON.md` records a working
> result on the AU8000 using `key_filter`, not the CleanFrame native helper.
> Treat the later document as the current technical claim, and verify it
> read-only on the Q70A before relying on it.

---

## 2. The mechanism (what is actually changed)

### 2.1 Home key routing

File: `/opt/dbspace/.app-context.db`

```sql
-- register the app as a full-screen app (ui_type NULL, like the TV viewer)
INSERT OR IGNORE INTO managed_app(appid, ui_type, source)
  VALUES('tvunlock02.Launcher', NULL, NULL);

-- route the Home key to the app id, not the package name
UPDATE key_filter
  SET target_selector='package:tvunlock02.Launcher', args=NULL
  WHERE key='XF86Home' AND appid='com.samsung.tv.csfs';
```

Key details that already cost debugging time:

- `package:` takes the **application id** (`tvunlock02.Launcher`), not the
  package (`tvunlock02`). The wrong value made the Home key dead.
- The app must exist in `managed_app` with `ui_type = NULL`.
- The router reads the file at boot, so a power cycle is required.
- The replacement file inherits the directory's SMACK label (`User::Home`)
  instead of the stock `_`; this was accepted on the reference firmware.

This SQL is the **AU8000 reference**, not a universal contract. On the Q70A the
`key_filter` columns, the exact `appid`, the `args` value, or the table itself
may differ. The transformer must be generated from the observed H0 schema, not
copied blind. If there is no `XF86Home` row, stop and investigate — do not
invent one to satisfy the tool.

### 2.2 Wake / first screen

Existing keys only; `sdk` cannot create a missing system key:

```text
db/appfw/home_appid              stock org.tizen.tv-viewer
db/appfw/booting_appid_backup    stock org.tizen.tv-viewer
db/first_screen/type             stock com.samsung.tv.csfs
```

### 2.3 Transport

Writing these paths needs a UID-901 (`sdk`) command channel. The known method is
the installer package-name workaround:

```text
sdb shell 0 'appinstall tpk x.tpk`<command>`.tpk'
```

This is an **undocumented installer behaviour**, not a supported API. It may be
patched. It is also the most dangerous code in the project: it turns a package
name into command execution. Any implementation must treat it as a fixed,
audited primitive — never a general shell, never string-interpolated with user
input.

### 2.4 Risk class

This is **Tier 2** in the project's own safety model: it changes boot/Home
behaviour, not just an app. Realistic failure modes:

- Home key points at a missing app → Home does nothing.
- Interrupted `rm`/`cp` of the DB → corruption or boot loop.
- Wrong firmware/schema → router rejects or TV misbehaves.
- Firmware update silently restores stock state (not harmful, just undone).
- If the TV will not boot and `sdb` is unreachable, recovery may require service.

It is **not** firmware flashing or root. It does not touch read-only
partitions. But it is not "just an app" either.

### 2.5 Which route will this TV use?

Do not assume the AU8000 route. H0 must answer three questions:

1. **Does `key_filter` contain the Home rule?** Dump the table. The AU8000 uses
   `key='XF86Home'` with `target_selector='package:com.samsung.tv.csfs'`.
2. **Or is Home routed by vconf?** Some firmware opens
   `db/appfw/home_appid` directly. Read it; do not write it.
3. **Does the manifest-carrier route fit better?** A signed package can register
   an `app-context` rule through the package manager instead of editing the live
   SQLite file (see Path A2 below). It avoids live DB corruption, but it takes
   ownership of the rule and has its own uninstall hazard.

Pick the route **after** the facts, and only one route at a time.

---

## 3. Which development path to take

| Path | Gets you | Risk | Verdict |
|---|---|---|---|
| **A1. Live DB Home takeover** — edit `.app-context.db` `key_filter` + vconf | Home key, warm wake, return from apps | High but bounded; proven on the sibling AU8000, not on the Q70A | **Recommended primary** |
| **A2. Signed manifest rule carrier** — package registers the `app-context` rule | Home key without live SQLite editing | Medium-high; rule ownership/uninstall hazard; unproven on Tizen 6.0 | **Fallback if A1 is blocked** |
| B. CleanFrame native helper | Same, maybe cold boot | Very high; needs .NET/native ARMv7 + UWP bypass on Tizen 6.0 | No — superseded here |
| C. Root (`samsung-tv-root`) | Full control, cold boot, system UI | Extreme; model-specific payloads, warranty, possible brick | No |
| D. No system change: Autorun Last App + remote launch | Cold boot back into last app; Home stays Samsung | None | **Fallback and parallel safety net** |
| E. Samsung partner/system app | True replacement | Requires Samsung signing/partnership | Unavailable |

**Recommendation: Path A1 first, A2 as the fallback, Path D kept working at all
times.**

Why A1 first: it is the route the project already proved on a 2021 Tizen 6.0
set, and it can be backed up and reverted as a single database file. A2 is
conceptually cleaner (no live DB edit) but is only documented on a 2019 Tizen
5.0 set, it needs a native ARMv7 carrier, and uninstalling the carrier can remove
the system rule it owns. Do not start with A2; keep it as the plan B if H0 shows
the live DB is unreadable or the write path is blocked on `T-NKM2AKUC`.

Concretely:

- Keep `hardening/standalone-offline` as the safe, shippable release.
- Do the work on `feature/home-replacement`.
- Put the takeover in a new, opt-in `home/` toolchain. It is **never** bundled
  into the `.wgt` and never runs automatically.
- The launcher stays offline and unchanged in behaviour; only the routing
  changes.
- The first release of this path is a **host-side tool with a verified backup
  and a tested restore**, not a one-click "make it Home" button.

---

## 4. Prerequisites — the read-only gate (H0)

Do not write anything until every item below is answered from the actual TV.

- [ ] Confirm `QN85Q70AAFXZA` and firmware `T-NKM2AKUC-2310.0` from
      `/api/v2/` **and** Settings → Support → About This TV. If either differs,
      stop and re-plan.
- [ ] `sdb connect <ip>:26101` works; `sdb devices` shows the TV.
- [ ] Developer mode is on and the Host PC IP is correct.
- [ ] Record `sdb capability` and whether `sdb shell 0 vd_applist` works. An app
      list is **not** a Home-rule baseline.
- [ ] UID-901 transport works for a **benign** command (`id`, `uname -m`,
      `cat /etc/tizen-release`). If it returns empty, A1 is blocked.
- [ ] `/opt/dbspace/.app-context.db` is readable. Record permissions, size,
      owner, SHA-256, and whether `-journal`/`-wal`/`-shm` exist.
- [ ] Dump the actual schema and rows for `key_filter` and `managed_app`. Confirm
      whether an `XF86Home` rule exists and what it targets. Do **not** assume
      the AU8000 values.
- [ ] Read `db/appfw/home_appid`, `booting_appid_backup`, `first_screen/type`,
      and `startup_appid`. Record which exist and their exact values. `T-NKM2`
      may differ from `T-NKLAU`; the cold-boot limit is **unknown** until this
      is checked.
- [ ] Determine which mechanism actually routes Home on this set (DB rule vs
      vconf). Do not apply both.
- [ ] The launcher (`tvunlock02.Launcher`) is installed and launches as an
      ordinary app under the Q70A's DUID-bound certificate.
- [ ] The stock DB can be pulled twice with matching hashes and passes
      `PRAGMA integrity_check`.
- [ ] A second offline copy of the stock DB exists on another machine/device.

**Stop rule:** any empty value, schema mismatch, missing row, or failed pull
means stop. An empty baseline is indistinguishable from "no value", and a
restore would silently write nothing.

---

## 5. Backup and restore design (the part that must exist first)

The old `experimental/tools/backup-tv.sh` is **not** this. It never copied
`.app-context.db` and its own restore note says there is no baseline.

### 5.1 What to capture

| Item | Source | Why |
|---|---|---|
| `.app-context.db` + `-journal`/`-wal`/`-shm` if present | `sdb pull` from `/opt/dbspace/` | byte-exact rollback |
| SHA-256 of every file | host | prove the copy |
| `PRAGMA integrity_check`, schema hash | host `sqlite3` | prove it is a valid DB |
| `key_filter` / `managed_app` rows as JSON | host query | human-readable baseline + surgical revert |
| Model / firmware / DUID / sdb version | `/api/v2/`, `sdb version` | guards |
| vconf values (every existing Home/wake key; three on the AU8000) | `vconftool get`, read 3× | exact rollback |
| Installed app list | `tizen`/launcher | know what existed |
| Certificate profile | PC, `~/SamsungCertificate/` | re-sign later |

Store under `%USERPROFILE%\Backups\cleanhome\<timestamp>\` (Windows) or
`~/Backups/cleanhome/<timestamp>/` — **outside the repo**, restrictive ACL,
never committed. Keep a second copy on another device.

### 5.2 Verify the backup

- Pull twice, compare hashes.
- Open read-only and run `PRAGMA integrity_check`.
- Read each vconf key from two sessions, then again after a reboot; compare.
- Record everything in a `MANIFEST.json` with a `SHA256SUMS`.

### 5.3 The restore drill (mandatory before any intentional change)

1. Push the captured stock DB back unchanged through the **same** transport.
2. Power-cycle at the wall.
3. Verify: TV boots, Home still opens Samsung Smart Hub, `sdb` still works.
4. Only then proceed to modify anything.

If the unchanged round-trip fails, the path is not safe on this TV. Abort.

### 5.4 Two kinds of revert

- **Surgical revert (default):** restore the exact previous `key_filter` row
  values and delete the `managed_app` row we added. This preserves unrelated
  changes made after the takeover (new apps, firmware updates).
- **Full-file restore (fallback):** push the captured stock DB. Use only if the
  DB is corrupt or the surgical path cannot run. A stale full DB can undo
  unrelated state.

### 5.5 Order matters

Always **restore Home before uninstalling the launcher**. An uninstalled Home
target leaves the TV pointing at nothing. The apply/revert tool must enforce
this ordering; a plain `tizen uninstall` must not be the documented first step.

---

## 6. Phases, gates, and deliverables

### H0 — Recon and snapshot (read-only)

**Deliverable:** `home/probe.py` + `tests/test_home_probe.py`

- Connect, validate IPv4, discover `sdb`/`tizen` (same logic as `install.py` /
  `build-windows.ps1`).
- Capture model/firmware/DUID, `sdb capability`, app list, DB
  path/permissions/size/hash, full `key_filter`/`managed_app` schema + rows,
  and every relevant vconf value.
- Decide and record **which route this firmware uses** (DB rule, vconf, or
  manifest carrier). The probe writes nothing.
- Emit `snapshots/<stamp>/` + `MANIFEST.json` + `SHA256SUMS`.
- No system-state writes. If a direct pull is denied, a temporary copy may be
  staged under the TV's SDK staging directory and removed after the pull.
- No secrets or certificate copy.

**Gate:** owner reviews the facts and confirms the device matches the plan.
**Evidence:** snapshot JSON, hashes, `sqlite3` output.

### H1 — Offline DB transformer (no TV)

**Deliverable:** `home/transform.py` + `home/guards.py` + tests + synthetic
fixture DB.

- Input: a copy of the DB. Output: candidate DB + a diff report.
- Schema-adaptive: column names and expected values come from the H0 snapshot,
  never from the AU8000 constants. Refuse if the live row does not match the
  captured baseline.
- Refuse if: schema hash differs from H0, `XF86Home` row missing/duplicated,
  current target is not the expected stock value, app id is not registered, or
  the DB is not a valid SQLite file.
- Exactly two changes; no other bytes/rows differ.
- Idempotent: applying twice yields the same hash.
- Deterministic output (stable hash for the same input).

**Gate:** diff shows only the intended rows; `integrity_check` passes; tests
green. No TV contact.

### H2 — Verified backup + restore drill (first TV writes)

**Deliverable:** `home/backup.py`, `home/sdb.py` (single audited transport
module), `tests/test_home_backup.py`.

**Host-side status:** the verified bundle, two-copy workflow, and manifest are
implemented and tested. The push/restore half is deliberately not written until
the owner is present, because it is the first real TV write.

- Pull, hash, integrity-check, two-copy verification.
- Push the **unchanged** stock DB back; power-cycle; verify stock behaviour.
- This is the first time the write path is exercised, and it carries no intended
  change. That is deliberate.

**Gate:** TV boots normally, Home still Samsung, sdb still works. Owner present.
**If this fails:** stop the whole path and restore from the second copy.

### H3 — Apply the Home key only

**Deliverable:** `home/apply.py` with `--dry-run`, `--apply`, `--revert`,
`--verify`.

- Guard → backup → transform → push → pull back → diff → power-cycle prompt →
  physical verification.
- Verify Home from Smart Hub, from a streaming app, and from TV input.
- Immediately test surgical revert and verify stock Home returns.

**Gate:** apply and revert both proven on the device, twice.
**Evidence:** before/after `key_filter` rows, hashes, physical checklist.

### H4 — Wake / first-screen keys

**Deliverable:** same tool, `--wake` subcommand.

- Set the three existing vconf keys, read back, power-cycle.
- Test standby/wake, cold boot, and a firmware-update note.
- Test whether Samsung's *Autorun Last App* closes the cold-boot gap.
- Document the cold-boot limitation as a product fact, not a bug.

**Gate:** warm wake works; cold-boot behaviour is recorded; revert proven.

### H5 — Productise and guard

**Deliverable:** one CLI (`home/cli.py`) and `docs/HOME-REPLACEMENT.md` +
`docs/RECOVERY.md`.

- Model/firmware allowlist; refuse anything else.
- Baseline-drift detection (someone else changed the DB/keys).
- Idempotent apply/revert; refuse if the current state is not what we last wrote.
- Uninstall guard: refuse to remove the app while Home points at it, or run
  revert first.
- Firmware-update detection and a "re-apply" path.
- A "safe mode" that only reads and reports.

**Gate:** full round-trip on the device, including a deliberate drift test.

### H6 — Release split

- `main` / `hardening/standalone-offline`: safe app, no Home changes.
- `feature/home-replacement`: opt-in `home/` tool, clearly labelled advanced.
- Docs state the cold-boot limit, the firmware-update caveat, and the recovery
  runbook up front.

**Gate:** owner sign-off and a written "what to do if it will not boot" card.

---

## 7. Proposed layout

```text
home/
  __init__.py
  sdb.py          # one audited transport; fixed commands, no user shell
  probe.py        # read-only facts
  guards.py       # model/firmware/schema/current-value checks
  transform.py    # pure DB edit, no TV I/O
  backup.py       # pull, hash, verify, restore drill
  apply.py        # orchestrate apply/revert/verify
  cli.py          # argparse entry point
tests/
  test_home_probe.py
  test_home_transform.py
  test_home_guards.py
  test_home_backup.py
docs/
  HOME-REPLACEMENT.md
  RECOVERY.md
```

`sdb.py` exposes only fixed operations (`pull`, `push`, `vconf_get`,
`vconf_set`, `copy_remote`, `remove_remote`, `stat`), with fixed paths and
timeouts. It never accepts a command string from the caller.

---

## 8. Test plan

- **Transform:** synthetic SQLite DB with `key_filter` and `managed_app`.
  Assert exactly one row updated, one inserted, everything else identical;
  reject wrong schema, missing row, duplicate row, wrong current value;
  idempotency; stable output hash.
- **Guards:** model/firmware mismatch, empty vconf baseline, DB hash drift.
- **Backup:** mocked `sdb` output; hash mismatch, truncated pull, missing
  journal, integrity failure.
- **Orchestration:** dry-run performs no writes; apply refuses without a
  verified backup; revert runs before uninstall.
- **No real device DB, certificate, token, or personal data in the repo.**

---

## 9. Recovery runbook (draft)

1. **Home key dead, TV otherwise fine:** reinstall the launcher (same app id and
   certificate), or run `home revert` from the host.
2. **Revert:** surgical row restore → power cycle → confirm stock Home → then
   uninstall.
3. **DB corrupt:** push the captured stock DB + journal → power cycle.
4. **TV boots but `sdb` is unreachable:** check developer mode/Host PC IP; try
   Ethernet; do not factory-reset as a first move.
5. **TV will not boot:** unplug 10 s, retry; if still dead and `sdb` is
   unreachable, service is the only path. This is why H2 exists.
6. **Firmware update:** assume stock routing returns; run `probe`, then re-apply
   only if the schema still matches.

---

## 10. Risks and mitigations

| Risk | Mitigation |
|---|---|
| DB write interrupted → corrupt/boot loop | verified backup, restore drill, power-cycle test, second copy |
| Home points at missing app | revert-before-uninstall guard; reinstall path |
| Wrong firmware/schema | hard allowlist by model + firmware + schema hash |
| Transport patched by Samsung | fail closed; read-only probe first; no fallback to root |
| Firmware update resets state | detect drift; document re-apply |
| Stale full-DB restore undoes unrelated changes | surgical revert by default |
| Secret leakage | no certs/tokens in snapshots; backups outside git |
| Warranty/ToS | owner accepts explicitly before H2 |

---

## 11. Open questions for the owner

1. ~~Confirm the TV~~ **Answered:** `QN85Q70AAFXZA`, Tizen 6.0,
   `T-NKM2AKUC-2310.0`, US model. H0 still must confirm this from the device
   and capture the DUID.
2. The cold-boot behaviour on `T-NKM2AKUC` is **unknown**. Is "cold boot reaches
   the TV viewer, Home reaches Clean Home" acceptable if that is what H0 finds?
3. Accept the Tier-2 risk and the warranty implications for this specific TV?
4. Separate `feature/home-replacement` branch and an opt-in `home/` tool — yes?
5. Who holds the second offline copy of the stock DB?
6. Do you want Path D (*Autorun Last App*) enabled now as a no-risk improvement
   while the takeover is built?
7. Is a Samsung certificate already created for this TV's DUID, or does that
   need to be set up first?

---

## 12. Definition of done

- H0 confirms `QN85Q70AAFXZA` / `T-NKM2AKUC-2310.0` and records which Home
  mechanism this firmware actually uses.
- A verified, byte-exact stock backup exists in two offline locations.
- The unchanged restore drill has passed on the actual TV.
- Home key and warm wake can be applied and reverted, repeatedly, with
  read-back verification.
- Uninstall is guarded and documented.
- The cold-boot limit and firmware-update behaviour are stated plainly.
- The standalone release remains unchanged and safe.
- The tool refuses unknown models, firmware, schemas, and drifted state.
