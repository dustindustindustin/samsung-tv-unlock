# Clean Home — Verified Hardening Plan

> **Historical baseline record.** This plan records the 2026-12-02/03 hardening
> pass and its original evidence. Current status lives in
> [`TVR-FIX-PLAN.md`](TVR-FIX-PLAN.md),
> [`QUALITY-REVIEW-2026-12-04.md`](QUALITY-REVIEW-2026-12-04.md), and
> [`IMPLEMENTATION-PLAN-2026-12-04.md`](IMPLEMENTATION-PLAN-2026-12-04.md).
> Items below marked “Confirmed” are baseline findings, not live blockers.

**Baseline commit:** `a453362f58acdf13a23e09e47ed15efc3f025dd9` (`main`, 2026-12-02)
**Hardened branch:** `hardening/standalone-offline` @ `3cdcf1b` (2026-12-03)
**Status:** Phases 1–2 complete; Phase 3 mostly complete; Phase 4 TV test pending; Phase 5 optional.
**Review source:** [`archive/SECURITY-REVIEW-2026-12.md`](archive/SECURITY-REVIEW-2026-12.md) (CH-01 … CH-09)
**Purpose:** Turn the preliminary review into a verified, phased hardening effort that ends with a standalone, offline launcher that is safe to run on this computer and safe to test on the TV.
**Rule:** No TV connection, package install, system-database write, or secret access happens without explicit owner approval. This plan starts with read-only work.

**Scope:** the standalone release. The opt-in Home-button path has its own
document and gates in [`HOME-REPLACEMENT.md`](HOME-REPLACEMENT.md); it does not
change the standalone release criteria below.

---

## 1. How to use this plan

1. Work top to bottom. Do not start a phase until the previous phase's gate passes.
2. Keep changes small and reviewable; one finding or one concern per commit.
3. After each phase, update the status column in §3 and record evidence (commands, output, test names).
4. Treat every "confirmed" item below as reproduced against the baseline commit, not against mutable upstream `main`.
5. The local Qwen model can be used for bounded second-opinion reviews and test scaffolding, but not for TV/system changes, secret handling, or final approval.

---

## 2. Scope decision (needed before Phase 1)

Pick one and write it into this file:

| Option | Shipped scope | Host risk | Recommendation |
|---|---|---|---|
| **A. Standalone only** | Signed WGT launcher + preview; no Python installer, no Spotify, no backup/restore | Lowest | **Recommended first release** |
| **B. Standalone + hardened installer** | A plus a loopback-only, no-shell installer for build/install | Medium; must finish Phase 1 | Good if you want one-click setup |
| **C. Full original** | Launcher + installer + Spotify bridge + Home/DB tooling | High | Not recommended |

**Decision:** **A — Standalone only** (owner, 2026-12-02).

The release artifact is the signed offline launcher plus the browser preview. The Python installer is kept only as an optional developer tool under `experimental/` and is not part of the trusted release. Spotify, the agent/bridge, backup/restore, and Home/DB tooling are quarantined under `experimental/` and are not supported. Option B work is deferred.

---

## 3. Verified findings register

Status values: **Confirmed** = reproduced in this checkout; **Adjusted** = real but different from the prior note; **Latent** = code exists but is not on the default runtime path; **Dead** = no call site found.

| ID | Sev. | Evidence (baseline) | Current status | Phase |
|---|---|---|---|---|
| CH-01 | P0 | `install.py:270-275` builds a `bash -lc` string with `ip` and `profile` interpolated; `install.py:254-262` accepts unvalidated IP; `install.py:122-128` reads profile names by regex | **Confirmed** — shell injection is reachable through `POST /api/install` | 1 |
| CH-02 | P0 | `tools/revert.py:34-45,68-85`; `tools/tv_home_db.py:23-32,62-71`; `docs/HOME-BUTTON.md:38-55` | **Confirmed** — live DB replacement and vconf writes remain in-tree | 1 |
| CH-03 | P0 | `tools/backup-tv.sh:52-55,57-72,74-81` — no `.app-context.db` copy; recovery text admits no baseline | **Confirmed** | 1 |
| CH-04 | P1 | `apps/Launcher/config.xml:5` `access origin="*"`; `:14` internet privilege; `:15` `background-support="enable"` | **Confirmed** | 2 |
| CH-05 | P1/P0 | `tools/spotify_service.py:32-35` scopes include email/private; `:148-164` wildcard CORS; `:166-233` unauthenticated endpoints; `:239-251` default `0.0.0.0` | **Confirmed** | 1/2 |
| CH-06 | P1 | `tools/backup-tv.sh:83-94` copies certs, remote token, Spotify token; `:105-111` documents it | **Confirmed** | 1 |
| CH-07 | P2 | `tools/prepare-family-wallpapers.py:49-87` local ffmpeg; `tools/deploy-launcher.sh:17-20` stages photos into the package | **Adjusted** — processing is local, but the staged package can contain private photos; `.gitignore` does not cover `wallpapers/family/` | 3 |
| CH-08 | P0 | `apps/Launcher/main.js:1761-1767` calls `sendPerf()` on first keypress **unconditionally**; `:1885-1920` beacons to `192.168.100.24:8792/perf`; `:2025-2080` caps beacon is gated; `:2082-2093` `report()` has no call site | **Adjusted and worse than "latent"** — the perf beacon is live even though `DIAGNOSTICS = false` at `:49` | 2 |
| CH-09 | P0 | `tools/revert.py:34-45` ignores exceptions; `:66-97` hardcodes stock values, picks newest backup without device check, does not verify uploads | **Confirmed** | 1 |

### Additional issues found during this review

| ID | Sev. | Evidence | Issue | Phase |
|---|---|---|---|---|
| NEW-01 | P1 | `apps/Launcher/main.js:912` `img.src = app.iconPath`; `:2233` copies `iconPath` from `getAppsInfo` | Installed-app metadata is untrusted. A crafted `iconPath` (`http://…`) makes the launcher issue an outbound image request and leak TV IP/UA. Restrict to local/`file://` paths or bundled icons only. | 2 |
| NEW-02 | P1 | `agent/main.js:15,104`; `tools/bridge_stub.py:60,104-115,123` | A second app polls a hard-coded bridge and accepts unauthenticated `launch`/`toast`/`reload` commands; the stub binds `0.0.0.0` with wildcard CORS. This is a remote command channel. Quarantine with the Spotify bridge. | 1 |
| NEW-03 | P1 | `apps/Launcher/config.example.js:4-5`; `docs/SETUP.md:47-63`; `docs/spotify.md:66-71` | The launcher supports a Spotify refresh token in `config.js`. If used, the token is packaged into the WGT and readable on the TV. Remove for the offline edition; never ship a real token. | 2 |
| NEW-04 | P1 | `install.py:194-197` | Token accepted from query string; comparison is not constant-time; no `Origin`/`Host` validation on state-changing POSTs. A malicious local web page or DNS-rebinding attempt gets a wider window than necessary. | 1 |
| NEW-05 | P2 | `install.py:75-82` | `set_app_icon` decodes arbitrary base64 and overwrites `icon.png` with no size/type validation or atomic write. | 1 |
| NEW-06 | P2 | `installer/installer.js:179-192` | The wizard's "Home button" step advertises a reversible database change and links to the unsupported procedure. Remove the step for the standalone edition. | 1 |
| NEW-07 | P2 | `apps/Launcher/wallpapers.json:1-296` | The catalog references ~40 `.mp4`/`.jpg` assets that are gitignored and absent from a fresh checkout, and many are third-party movie/car art. Build/package and licensing need review. | 3 |
| NEW-08 | P2 | `install.py:86-119` | Network scan of 254 hosts on port 8001 is automatic when the user clicks Scan. Expected, but make it explicit, bounded, and documented; it is a LAN scan, not telemetry. | 1 |
| NEW-09 | P3 | `apps/Launcher/index.html:128` | `config.js` is gitignored and not generated by `deploy-launcher.sh`; a fresh clone can 404 it. Harmless today but makes builds non-reproducible. | 3 |

### Local Qwen second-opinion (independent, read-only)

A local `Qwen3.8-27B` pass over `install.py` and `tools/spotify_service.py` confirmed CH-01 and CH-05 and added the following. It read only those two files; downstream shell-script behavior was marked "not confirmed."

| ID | Sev. | Evidence | Issue | Phase |
|---|---|---|---|---|
| NEW-10 | P2 | `tools/spotify_service.py:174,211,233` | Exception text returned to unauthenticated callers (`str(exc)`), leaking internal detail. Return generic errors; log server-side. | 1D |
| NEW-11 | P3 | `tools/spotify_service.py:57-60` | Token file is created with default permissions and chmod'd afterward; brief world-readable race and non-atomic write. | 1D |
| NEW-12 | P3 | `tools/spotify_service.py:184-204` | OAuth flow has no `state` parameter; `/callback` accepts any code for the stored verifier. | 1D |
| NEW-13 | P3 | `tools/spotify_service.py:168-169` | `/health` discloses whether credentials are stored, unauthenticated. | 1D |
| NEW-14 | P3 | `install.py:208-217` | Static installer assets are served before the token check. Loopback-only, so low impact. | 1 |
| NEW-15 | P3 | `install.py:291,297` | Token is embedded in the URL printed/opened; can persist in shell or browser history. | 1 |
| NEW-16 | P3 | `install.py:224-227` | `/api/job` returns full subprocess logs and exception text; token-gated on loopback. | 1 |
| NEW-17 | P3 | `install.py:258-260` | `ip` is one argv element to `sdb` (no shell), but a leading-dash value could be parsed as an option. Validation fixes it. | 1 |
| NEW-18 | P3 | `install.py:240-243` | `/api/settings` persists unvalidated `tvIp`/`profile`/`familyDir`; a poisoned settings file re-enters the install path. Validate at write time too. | 1 |

Qwen also confirmed: PKCE S256 and HTTPS outbound Spotify calls are correct; `os.path.basename` blocks traversal on `/installer/*`; `~/.cleanhome` is `0700`; `position_ms` is cast to `int`.

---

## 4. Corrections to the prior review

These matter because they change what is a release blocker:

1. **CH-08 is not just latent.** `DIAGNOSTICS` is `false`, but `sendPerf()` is called from the first-keypress handler at `main.js:1761-1767` without a guard. That posts UA, core count, device memory, paint/app/key timings, frame stats, cache info, and heap data to `http://192.168.100.24:8792/perf`. The `/caps` and `/dump` paths are gated/dead, but `/perf` is live. Remove the call, not just the flag.
2. **`report()` is dead code today.** No call site was found for `main.js:2082`. Still remove it so a future edit cannot re-enable it accidentally.
3. **The Spotify risk has two halves.** The bridge is network-exposed (`0.0.0.0`, no auth, wildcard CORS), and the launcher can also hold a refresh token in `config.js` and call Spotify directly. Removing only the bridge leaves the token path.
4. **The app icon path is an outbound-request vector.** `getAppsInfo` metadata is not trusted; `img.src = app.iconPath` can fetch a remote URL.
5. **The backup script does not back up the system database it is supposed to protect.** `backup-tv.sh` copies `/tmp` dumps and credentials, not `.app-context.db`; `tv_home_db.py` is a separate, privileged path. The recovery claim is therefore not supported.
6. **The installer is the main "run on my computer" risk.** It binds to loopback and uses a random token, which is good, but the install endpoint still passes user fields into a shell. A local malicious page, a mistyped value, or a hostile profile name is enough.
7. **The manifest is broader than the feature set.** `access origin="*"`, `internet`, and `background-support="enable"` are all unnecessary for the offline launcher.

---

## 5. Phased plan

### Phase 0 — Freeze, verify, and decide (read-only)

**Goal:** A stable baseline and a written scope before any edit.

- [ ] Create `hardening/standalone-offline` from `a453362`; commit the review doc and this plan there.
- [ ] Record `git rev-parse HEAD`, `git status --short`, and a file inventory in this document.
- [ ] Confirm no secrets/private data are tracked: `apps/Launcher/config.js`, `~/.cleanhome`, `~/.tv-unlock-spotify.json`, `~/.samsung_tv_remote`, `~/SamsungCertificate`, `~/Backups`, family photos.
- [ ] Run a secret scan over the working tree and `git log -p` (grep patterns plus `gitleaks`/`trufflehog` if installed).
- [ ] Choose scope A/B/C in §2.
- [ ] Re-run the evidence commands for §3 and mark each row Confirmed/Adjusted.

**Acceptance:** branch exists; no secrets tracked; scope written; every finding has a file:line reference.
**Gate:** owner signs off on scope.

---

### Phase 1 — Make host-side tools safe to run (P0) — **done in `hardening/standalone-offline`**

**Goal:** Running `experimental/install.py`, the preview server, and any optional helper on this computer cannot execute injected commands or leak credentials.

#### 1A. Installer: no shell, validate inputs — done
Files: `experimental/install.py`, `experimental/installer/installer.js`
(moved from the repository root; unsupported and non-Windows, per Q9/TVR-27).

- [x] Removed the interpolated `bash -lc` string. `/api/install` now runs `[SDB, "connect", "<ip>:26101"]` followed by `["bash", tools/deploy-launcher.sh]` with `PROFILE` and `CLEANHOME_FAMILY_DIR` passed only through the environment.
- [x] Capped POST bodies at 4 MB, icon payloads at 2 MB, job logs at 2,000 lines, and jobs at 900 seconds.
- [x] Replaced the regex name write with a function replacement and full XML escaping.
- [x] Validated IPv4 as private/link-local/CGNAT only; the same check is used by `/api/connect`.
- [x] Validated `profile` against `certificates()` with a strict fallback pattern.
- [x] Validated `family_dir` as an existing directory.
- [x] Added timeouts and return-code checks; `ok` is false on any failure.
- [x] Kept the loopback bind; added `Host`/`Origin` checks; removed the query-token path; used `hmac.compare_digest`.
- [x] Hardened `set_app_icon`: PNG/JPEG data URL only, 2 MB cap, magic-byte check, atomic replace.
- [x] Hardened `set_app_name`: escapes `& < > " '`, caps length, writes atomically.
- [x] Made `write_settings` atomic and `0o600`.
- [x] Removed `/api/backup` from the standalone installer (returns 410).
- [x] Added `tests/test_install.py` covering injection strings, invalid IPs/profiles, XML escaping, and icon validation.
- [x] Removed the Home-button step and backup wiring from `experimental/installer/installer.js`.

**Acceptance:** `grep -R "bash.*-lc" experimental/install.py` returns nothing; injection tests pass; no success on failure; installer still builds/installs with valid inputs.

#### 1B. Quarantine privileged and system-modification tooling — done
- [x] Moved `tools/revert.py`, `tools/revert.sh`, `tools/tv_home_db.py`, `docs/HOME-BUTTON.md`, and the full-scope docs into `experimental/` with warnings.
- [x] `deploy-launcher.sh` copies only `apps/Launcher` and removes `config.js`, backups, `.DS_Store`, and certificate files from staging.
- [x] Rewrote the README for the standalone edition and removed the Home/DB/backup claims.
- [x] Disabled `background-support`; the resume trade-off is recorded in Phase 2C.

**Acceptance:** no supported path references `revert`, `tv_home_db`, `.app-context.db`, `vconftool`, or `appsvc.db`.

#### 1C. Backup/export hygiene — done by quarantine
Files: `experimental/tools/backup-tv.sh`, `.gitignore`, docs.

- [x] Removed the supported backup script from the release path; the quarantined copy is explicitly marked unsafe.
- [x] Added `Backups/`, `*.wgt`, `.cleanhome/`, `apps/Launcher/wallpapers/family/`, `apps/Launcher/wallpapers/thumbs/`, and token/cert patterns to `.gitignore`.
- [x] Added `tools/secret-scan.py` and ran it clean.
- [x] The quarantined restore note is no longer presented as a supported recovery promise.

**Acceptance:** the supported tree contains no backup script that collects tokens, keys, certificates, or private media.

#### 1D. Spotify, agent, and bridge quarantine — done
- [x] Moved `tools/spotify_service.py`, `tools/install-spotify-service.sh`, `agent/`, `tools/bridge_stub.py`, `tools/deploy.py`, and `tools/dump-server.py` into `experimental/`.
- [x] Removed Spotify/agent references from the supported README, installer, and launcher.
- [x] The launcher works with every PC powered off; the Spotify integration is gone, not just disabled.

**Acceptance:** no Spotify/agent/bridge code, endpoint, token, or background dependency in the standalone package.

**Phase 1 gate:** all P0 host-side findings closed; tests pass; the supported path is the Tizen CLI (Option A) or the hardened installer (Option B).

---

### Phase 2 — Offline launcher hardening (P0/P1) — **done in `hardening/standalone-offline`**

**Goal:** The launcher makes no outbound requests, requests only necessary privileges, and treats TV metadata as untrusted.

#### 2A. Remove telemetry and development instrumentation
File: `apps/Launcher/main.js`.

- [x] Removed `sendPerf()`, its unconditional first-keypress call, the `/perf` beacon, and the `192.168.100.24` literals.
- [x] Removed `reportCaps()`, `report()`, `probeSystem()`, `sampleFrames()`, `benchFocus()`, the `DIAGNOSTICS` flag, and the `bench=` URL-parameter path.
- [x] Removed the dev-only `probeEme`, `testTone`, `sdkDiag`, `probeToast`, and the `diag` control.
- [x] Confirmed no `sendBeacon`, `XMLHttpRequest`, `WebSocket`, remote `fetch`, or remote `new Image().src` remains. The packaged catalog is generated as `wallpapers.js`; `fetch("wallpapers.json")` is only a same-origin preview fallback.

#### 2B. Remove weather, Spotify, and remote SDK
- [x] Removed `WX_CFG`, `weatherIcon()`, `loadWeather()`, the weather markup, and the weather config.
- [x] Removed `SPOTIFY_URL`, `SPOTIFY_CLIENT_ID`, `SPOTIFY_REFRESH`, `spotifyRefreshToken()`, `spotifyApi()`, `initSpotifySdk()`, `pollSpotify`, the now-playing card, the music panel, and the `https://sdk.scdn.co/spotify-player.js` loader.
- [x] Removed the `forceIframeAutoplay` monkey-patch.
- [x] Removed `config.example.js` and the `config.js` script tag; the launcher no longer reads `TV_CONFIG`.
- [x] Kept local app-launch, dock, grid, rail, controls, and remote-navigation behavior.
- [x] Removed the personal `family-david-liz-2` first-run default.

#### 2C. Manifest and CSP
File: `apps/Launcher/config.xml`, `apps/Launcher/index.html`.

- [x] Removed `<tizen:privilege name="…/internet"/>`.
- [x] Removed `<access origin="*" subdomains="true"/>`.
- [x] Set `background-support="disable"`. **Trade-off to verify on the TV:** if the app now reloads on resume, the owner must decide whether keeping it resident is worth re-enabling background support.
- [x] Added CSP: `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' file: data:; media-src 'self'; connect-src 'self'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'`.
- [x] Kept `application.launch`, `application.info`, and `tv.inputdevice`; each is used by the launcher.

#### 2D. Untrusted metadata and DOM safety
- [x] Added `safeIconPath()`; `app.iconPath` is accepted only when it is a local relative path or an absolute path under a known Tizen app root. Remote/data/javascript URLs and traversal fall back to a bundled icon or initial.
- [x] App names/labels still use `textContent`; no TV data goes through `innerHTML`.
- [x] Added `safeLocalAsset()` so catalog entries with any scheme, absolute path, or traversal are ignored.
- [x] Wallpaper entries are probed by their real media file; missing assets are dropped instead of showing broken tiles.
- [ ] Optional platform adapter around `tizen.*` for deeper mock-mode tests (deferred; preview already uses the `hasTizen()` fallback).

#### 2E. Preview and mock mode
- [x] `tools/preview_server.py` remains the only supported browser path and binds loopback.
- [x] The preview works with no `config.js`, no Tizen APIs, and no network.

**Evidence:** the standalone subset (27 tests) passes, including `tests/test_launcher_offline.py`, `tests/test_package.py`, and `tests/test_wallpapers.py`. The full repository suite was 107 tests at this baseline (153 today; see `TVR-FIX-PLAN.md`). The offline test scans the shipped files for beacons, remote URLs, remote scripts, and network privileges; the package test zips the real launcher payload and inspects it; the wallpaper test covers catalog generation. `node --check apps/Launcher/main.js` passes.

**Acceptance:** static scan of `apps/Launcher` finds no remote URL, beacon, WebSocket, dynamic script, or remote image path; the launcher starts, navigates, changes settings/wallpaper, and launches apps with the network disconnected; manifest diff shows only necessary privileges.

**Phase 2 gate:** owner reviews the manifest diff and the network scan; preview passes offline.

---

### Phase 3 — Build, package, and supply chain (P1) — **mostly done**

**Goal:** A reproducible package that contains only reviewed code and licensed assets.

- [x] Added a Windows-friendly build entry point (`tools/build-windows.ps1`). It finds `tizen.bat`/`sdb.exe`, stages `apps/Launcher`, removes local config/backups/certificates, signs the WGT, checks the package, and only installs with an explicit `-Install -TvIp`. The Unix path (`tools/deploy-launcher.sh`) now uses `python3` or `python` and runs the same package check.
- [x] Removed the `config.js` dependency entirely (NEW-09); no token or machine-specific IP is packaged.
- [x] Added `tools/check-package.py` and `tests/test_package.py`. The check fails on `tools/`, `agent/`, `experimental/`, `.git`, `config.js`, certificate/token patterns, private family media, network privileges, and outbound URLs. Both build scripts run it automatically and print the SHA-256.
- [ ] Compare hashes across two clean builds and record the commit/inputs. The build currently records a hash but determinism is not yet proven.
- [x] Removed the third-party wallpaper catalog. `tools/build-wallpaper-catalog.py` generates `wallpapers.json` and `wallpapers.js` from the media actually present in the staged app; the source tree ships no movie/car art. Missing media is dropped, and the picker shows **Off** until you add owned files.
- [x] Added license/third-party notices and verified the right to redistribute the bundled icons and fonts (wallpapers are user-supplied). See [`NOTICE.md`](../NOTICE.md) and owner decision Q8.
- [x] Added `.gitattributes` (LF for scripts/source) and reviewed `.gitignore` for build output, secrets, backups, and private media.

**Acceptance:** two clean builds produce the expected payload; package inspection passes; every asset has a license note; hash recorded.

---

### Phase 4 — Verification and first device test (P1) — **host-side checks done; TV test pending owner approval**

> **Current state (2026-12-03):** the TV is reachable at `192.168.4.32`, developer
> mode is on, and `developerIP` is this PC. Tizen Studio 6.1, the TV packages,
> and the `cleanhome-q70a` certificate profile are installed. A signed
> `build/CleanHome.wgt` exists (SHA-256 `f9d330ef…bce230`), but it has **not** been
> installed or run on the TV.

**Goal:** Evidence that the reviewed package is safe and removable, with no unexplained traffic.

- [x] Static network audit: `tests/test_launcher_offline.py`, `tests/test_package.py`, and `tools/check-package.py` scan the source and a zip of the real launcher payload. They find no beacon, WebSocket, remote script, remote image, network privilege, or outbound URL.
- [x] Preview runtime test (Chromium, loopback): the launcher loads with no JavaScript errors, opens **All apps**, navigates the rail and controls, opens the wallpaper picker, and shows the preview app-launch toast. The network log contains only same-origin assets; the only 404s were absent wallpaper thumbnails, which are now removed from the catalog.
- [ ] TV runtime offline test: start with the TV's network disconnected; exercise startup, navigation, settings, wallpaper, app launch, and exit.
- [ ] Network capture on the TV: document that the TV/OS and launched streaming apps have their own traffic; attribute only launcher-originated requests.
- [ ] Device checklist from the review §7: manifest/package, static audit, offline runtime, remote input (D-pad/OK/Back/Home), app launch (Tessel/Jellyfin/known apps), return from apps, reboot/power cycle, Autorun Last App, uninstall/reinstall, long idle/resume, installer input tests, backup/export tests, update regression.
- [ ] Prove ordinary uninstall: remove the app through Tizen app management, confirm the stock UI and Home still work, then reinstall only if desired.
- [x] Record residual risks in this document (below).

**Residual risks before the first TV test:**
- `background-support="disable"` is a deliberate change; the app may reload on resume instead of staying resident. Decide after the first device test.
- The TV may reject the restrictive CSP or the removed `<access>` element. If the app fails to start, capture the Tizen console log before weakening anything; prefer narrowing the policy over restoring `origin="*"`.
- Bundled icons and fonts still need a redistribution review; wallpapers are now user-supplied.
- The package hash is recorded, but two-build determinism has not been proven.
- The installer (`experimental/install.py`) is hardened but remains a developer tool, not part of the trusted release.

**Acceptance / go-no-go:** no unresolved P0/P1 in the shipped scope; no unexplained launcher traffic; no privileged modifications; normal uninstall succeeds; stock behavior preserved.

**Gate:** explicit owner approval before the first TV connection/install. Do not automate this step.

---

### Phase 5 — Optional improvements (P2, after the gate)

- Opt-in, local-only diagnostics with redaction and a clear off switch.
- Generic/public wallpaper set and optional USB import (separate permission review).
- UI/accessibility polish at TV distance: focus visibility, empty states, readable type.
- Supported Home integration research as a separate project with its own recovery plan. Not a release requirement.

---

## 6. Do-not-run list (until the named phase passes)

| Do not run | Why | Status |
|---|---|---|
| `python experimental/install.py` | Developer-only tool; not part of the trusted release | Moved to `experimental/`; hardened in Phase 1A; still not release-supported and not Windows-ready |
| `experimental/tools/backup-tv.sh` | Copies certificates and tokens by default | Quarantined |
| `experimental/tools/spotify_service.py`, `experimental/tools/install-spotify-service.sh` | `0.0.0.0`, no auth, wildcard CORS, auto-start | Quarantined |
| `experimental/tools/revert.py`, `revert.sh`, `tv_home_db.py` | Live DB/vconf writes, ignored failures | Quarantined |
| `experimental/docs/HOME-BUTTON.md` steps | Unsupported system-database replacement | Out of scope |
| The launcher on the TV | Not yet device-tested; `background-support` trade-off unverified | Phase 4 gate + owner approval |
| Any TV install/deploy | Changes the TV | Phase 4 gate + owner approval |

---

## 7. Test harness

- **Installer unit tests** (`tests/test_install.py`, no network): valid/invalid IPs, profile enumeration, injection strings, oversized/invalid icon, atomic settings writes, XML escaping. **Implemented.**
- **Launcher static test** (`tests/test_launcher_offline.py`): scans `apps/Launcher` for beacons, remote URLs, remote scripts, `sdk.scdn.co`, `192.168.`, and network privileges. **Implemented.**
- **Launcher behavior test**: implemented as `tests/launcher_behavior_harness.js` + `tests/test_launcher_behavior.py` (real `main.js`, fake clock/DOM/Tizen, scenarios A–R at the time; the harness now runs A–N and R). It covers modal OK, dock bootstrap, reorder, Edit Home view state, cold-boot failure, grid clamping, repeat-less keys, icon-path safety, catalog filtering/probing, and the Settings-only device poll.
- **Package test**: unzip the WGT and assert the contents allowlist; fail on secrets, private media, tools, or system scripts. **Phase 3.**
- **Secret scan**: `tools/secret-scan.py`, run on every commit and on `git log -p`. **Implemented.**

---

## 8. Suggested commit sequence

1. `docs: add verified hardening plan and finding register`
2. `fix(installer): remove shell execution and validate ip/profile`
3. `fix(installer): harden token, origin, icon, and settings writes`
4. `test(installer): cover injection and invalid input`
5. `chore: quarantine privileged Home/DB/revert tooling`
6. `fix(backup): exclude secrets and private media by default`
7. `chore: quarantine Spotify, agent, and bridge for standalone build`
8. `fix(launcher): remove telemetry and dev diagnostics`
9. `fix(launcher): remove weather, Spotify, and remote SDK`
10. `fix(manifest): minimize privileges and add CSP`
11. `fix(launcher): treat app metadata as untrusted`
12. `test: add static network and package-content checks`
13. `build: make the package reproducible and inspectable`
14. `docs: record evidence and release gate`

---

## 9. Open questions for the owner

1. **First device test:** confirm the TV model/firmware and approve the first install. Keep the stock Home available; this branch does not touch the Home button or system databases.
2. **Resume behavior:** after the first test, decide whether `background-support="disable"` is acceptable or whether staying resident is worth re-enabling it.
3. **Icons and fonts:** confirm the right to redistribute the bundled brand marks and Outfit font, or replace them before a public release.
4. **Quarantine:** keep `experimental/` as reference, or delete it from the public branch entirely?
5. **Installer:** keep the hardened `install.py` as a developer tool, or remove it from the standalone release path?

---

## 10. Definition of done

**Safe to run on this computer:**
- Phase 1 gate passed: no shell execution from HTTP input, validated inputs, no secret-collecting default backup, no exposed Spotify/agent service, no privileged system tool in the supported path.

**Safe to test on the TV:**
- Phase 2–4 gates passed: no outbound launcher requests, minimal manifest/CSP, untrusted metadata handled, package inspected and hashed, offline and uninstall tests pass, and the owner has approved the first install.
