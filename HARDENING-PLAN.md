# Clean Home — Verified Hardening Plan

**Baseline commit:** `a453362f58acdf13a23e09e47ed15efc3f025dd9` (`main`, 2026-12-02)
**Review source:** `CLEAN_HOME_SECURITY_REVIEW.md` (CH-01 … CH-09)
**Purpose:** Turn the preliminary review into a verified, phased hardening effort that ends with a standalone, offline launcher that is safe to run on this computer and safe to test on the TV.
**Rule:** No TV connection, package install, system-database write, or secret access happens without explicit owner approval. This plan starts with read-only work.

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

The release artifact is the signed offline launcher plus the browser preview. The Python installer is kept only as an optional developer tool and is not part of the trusted release. Spotify, the agent/bridge, backup/restore, and Home/DB tooling are quarantined under `experimental/` and are not supported. Option B work is deferred.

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

### Phase 1 — Make host-side tools safe to run (P0)

**Goal:** Running `install.py`, the preview server, and any optional helper on this computer cannot execute injected commands or leak credentials.

#### 1A. Installer: no shell, validate inputs
Files: `install.py`, `installer/installer.js`.

- [ ] Replace `run_job(["bash", "-lc", script])` at `install.py:275` with structured calls. Either run `run_job([SDB, "connect", f"{ip}:26101"])` first and then `run_job(["bash", os.path.join(ROOT, "tools", "deploy-launcher.sh")], env={"PROFILE": profile, "CLEANHOME_FAMILY_DIR": family_dir})`, or teach `deploy-launcher.sh` to read `TV_IP` and connect itself. Remove the interpolated `script` entirely.
- [ ] Cap `Content-Length` on POST bodies (e.g. 4 MB) and reject oversized requests; cap the per-job log buffer so a noisy process cannot exhaust memory.
- [ ] Replace the `re.sub` name write at `install.py:70` with a function replacement or an XML parser; a name containing `\1` must not be interpreted as a regex group reference.
- [ ] Validate `ip` with `ipaddress.ip_address`; accept only private/link-local IPv4, reject anything else with HTTP 400. Apply the same validation to `/api/connect`.
- [ ] Validate `profile` against the list returned by `certificates()`; reject unknown values. Do not accept a profile name from the request unless it matches an enumerated entry.
- [ ] Validate `family_dir` is an existing directory; pass it only through the environment, never through a shell string.
- [ ] Add `timeout=` to every `subprocess.run`/`Popen`; check return codes; never return `ok: true` unless the process exited 0.
- [ ] Keep the loopback bind; add `Origin`/`Host` checks to state-changing POSTs; accept the token from `X-Token` only for POSTs (query token only for the initial GET); use `hmac.compare_digest`; do not log the token.
- [ ] Harden `set_app_icon`: require `data:image/png` or `data:image/jpeg`, cap decoded size (e.g. 2 MB), verify magic bytes, write to a temp file and replace atomically.
- [ ] Harden `set_app_name`: escape `& < > " '`, enforce length, write atomically.
- [ ] Make `write_settings` atomic and `0o600`; do not store secrets in it.
- [ ] Remove or gate `/api/backup` for the standalone edition (see 1C).
- [ ] Add tests with mocked `subprocess` that send `ip = "1.2.3.4; touch /tmp/pwned"`, `profile = "x; id"`, and unusual Unicode; assert HTTP 400 and no process launch.
- [ ] Remove the "Home button" step from `installer/installer.js:179-192` and its `backup` wiring.

**Acceptance:** `grep -R "bash.*-lc" install.py` returns nothing; injection tests pass; no success on failure; installer still builds/installs with valid inputs.

#### 1B. Quarantine privileged and system-modification tooling
- [ ] Move `tools/revert.py`, `tools/revert.sh`, `tools/tv_home_db.py`, `docs/HOME-BUTTON.md`, and any Home/DB references into `tools/experimental/` with a prominent warning, or remove them from the branch.
- [ ] Ensure `deploy-launcher.sh` and the build only package `apps/Launcher`; it must not copy `tools/`, backups, certificates, or `config.js` with secrets.
- [ ] Make the README and installer state that Home/DB/boot changes are out of scope for this release. Remove or rewrite the README claims "every step is reversible", "One-command backup and restore", "Home button → Clean Home", and "diagnostics" (`README.md:4,9-15,64-78`) so they match the shipped scope.
- [ ] Test whether "instant switching / stays resident" (`README.md:11`) actually depends on `background-support="enable"`; if it does not, disable it. If it does, document the trade-off and keep it only with owner approval.

**Acceptance:** no supported path references `revert`, `tv_home_db`, `.app-context.db`, `vconftool`, or `appsvc.db`.

#### 1C. Backup/export hygiene
Files: `tools/backup-tv.sh`, `.gitignore`, docs.

- [ ] Default to non-secret configuration only. Exclude certificates, `~/.samsung_tv_remote`, and Spotify tokens unless `--include-secrets` is passed explicitly.
- [ ] Stop tarring the whole working tree by default; exclude `.cleanhome`, `config.js`, `wallpapers/family`, backups, and build output.
- [ ] Redact device identifiers/network data from `api-v2.json`, or mark the file sensitive.
- [ ] Add `Backups/`, `*.wgt`, `.cleanhome/`, `apps/Launcher/wallpapers/family/`, and token/cert patterns to `.gitignore`.
- [ ] Add a secret-scan step to the build/test workflow.
- [ ] Update `RESTORE.md` so it does not promise system recovery that was never captured.

**Acceptance:** a default backup contains no tokens, keys, certificates, or private media; a test asserts the forbidden names are absent.

#### 1D. Spotify, agent, and bridge quarantine
- [ ] Move `tools/spotify_service.py`, `tools/install-spotify-service.sh`, `agent/`, and `tools/bridge_stub.py` into `experimental/` (or delete) for the standalone edition.
- [ ] Remove Spotify/agent references from the installer, README, `docs/SETUP.md`, and `docs/spotify.md` for the shipped path.
- [ ] If any are kept: bind `127.0.0.1` by default, require an auth token, restrict CORS to the TV origin, drop `user-read-email`/`user-read-private`, and store tokens in the OS keychain or an encrypted file.
- [ ] Ensure the launcher works with every PC powered off.

**Acceptance:** no Spotify/agent/bridge code, endpoint, token, or background dependency in the standalone package.

**Phase 1 gate:** all P0 host-side findings closed; tests pass; owner can run `install.py` (if Option B) or the Tizen CLI (Option A) without a shell-injection path.

---

### Phase 2 — Offline launcher hardening (P0/P1)

**Goal:** The launcher makes no outbound requests, requests only necessary privileges, and treats TV metadata as untrusted.

#### 2A. Remove telemetry and development instrumentation
File: `apps/Launcher/main.js`.

- [ ] Remove `sendPerf()` and its call at `:1761-1767`; remove the `/perf` beacon at `:1915-1917`.
- [ ] Remove `reportCaps()` (`:2025-2080`), `report()` (`:2082-2093`), `probeSystem()` (`:2013-2023`), `sampleFrames()` (`:1991-2011`), `benchFocus()` (`:1922-1989`), and the `DIAGNOSTICS` flag.
- [ ] Remove the `192.168.100.24` literals and the `bench=` URL-parameter path.
- [ ] Remove or convert dev-only controls (`probeEme`, `testTone`, `diag` control) to a local, opt-in, no-network diagnostic if still wanted.
- [ ] Confirm no `sendBeacon`, `XMLHttpRequest`, `WebSocket`, `fetch` to a non-local URL, or `new Image().src` remains.

#### 2B. Remove weather, Spotify, and remote SDK
- [ ] Remove `WX_CFG`/`loadWeather()` (`:1833-1861`) and the weather config from `config.example.js`; the offline edition has no cloud weather.
- [ ] Remove `SPOTIFY_URL`, `SPOTIFY_CLIENT_ID`, `SPOTIFY_REFRESH`, `spotifyRefreshToken()`, `spotifyApi()`, `initSpotifySdk()`, `pollSpotify`, the music panel wiring, and the `https://sdk.scdn.co/spotify-player.js` loader (`:191-194,1343-1550,2356-2366`).
- [ ] Remove the `forceIframeAutoplay` monkey-patch (`:14-47`), which only existed for the Spotify SDK and mutates every iframe.
- [ ] Remove the Spotify refresh-token guidance from docs; never place a token in `config.js`.
- [ ] Keep the local app-launch and remote-navigation behavior intact.

#### 2C. Manifest and CSP
File: `apps/Launcher/config.xml`, `apps/Launcher/index.html`.

- [ ] Remove `<tizen:privilege name="…/internet"/>` unless a documented local feature needs it.
- [ ] Replace `<access origin="*" subdomains="true"/>` with the narrowest local origin(s), or remove it.
- [ ] Set `background-support="disable"`; review `hwkey-event` and `screen-orientation`.
- [ ] Add a restrictive CSP `<meta http-equiv="Content-Security-Policy" …>` that allows local scripts/styles/images/fonts and blocks remote connections. Test on Tizen 6.0; if inline styles/scripts block it, refactor rather than weakening the policy.
- [ ] Keep `application.launch`, `application.info`, and `tv.inputdevice` only if each is used.

#### 2D. Untrusted metadata and DOM safety
- [ ] At `main.js:892-913`, accept `app.iconPath` only if it is a relative path or `file://` URL inside the app; otherwise use a bundled icon or initial. Do not fetch remote icons.
- [ ] Keep using `textContent` for app names/labels (already true); do not introduce `innerHTML` with TV data.
- [ ] Validate `wallpapers.json` entries to local paths only.
- [ ] Add a small platform adapter around `tizen.*` calls so the launcher can run in preview/mock mode and be tested without a TV.

#### 2E. Preview and mock mode
- [ ] Make `tools/preview_server.py` the only supported browser path; it already binds loopback.
- [ ] Ensure the preview works with no `config.js`, no Tizen APIs, and no network.

**Acceptance:** static scan of `apps/Launcher` finds no remote URL, beacon, WebSocket, dynamic script, or remote image path; the launcher starts, navigates, changes settings/wallpaper, and launches apps with the network disconnected; manifest diff shows only necessary privileges.

**Phase 2 gate:** owner reviews the manifest diff and the network scan; preview passes offline.

---

### Phase 3 — Build, package, and supply chain (P1)

**Goal:** A reproducible package that contains only reviewed code and licensed assets.

- [ ] Add a Windows-friendly build entry point (or document the exact Tizen Studio CLI steps) that pins prerequisites and does not depend on a developer's home directory. On Windows, detect `sdb.exe`/`tizen.bat`, use an explicit bash (Git Bash/WSL) for the `.sh` scripts, and avoid `chmod` assumptions.
- [ ] Generate `config.js` deterministically, or remove the dependency (NEW-09). Never include tokens or machine-specific IPs.
- [ ] Add a package allowlist test: build the WGT, list its contents, and fail if it contains `tools/`, `backup`, `cert`, `token`, `config.js` with secrets, family photos, `.git`, or system scripts.
- [ ] Inspect the unsigned payload and record `SHA-256`; document the commit and inputs. Compare hashes across two clean builds where feasible.
- [ ] Review `apps/Launcher/wallpapers.json` against the actual packaged files; either ship owned/generic assets or make missing entries degrade gracefully.
- [ ] Add license/third-party notices; verify the right to redistribute every bundled icon, font, and wallpaper.
- [ ] Add `.gitattributes` for line endings and a `.gitignore` review for build output.

**Acceptance:** two clean builds produce the expected payload; package inspection passes; every asset has a license note; hash recorded.

---

### Phase 4 — Verification and first device test (P1)

**Goal:** Evidence that the reviewed package is safe and removable, with no unexplained traffic.

- [ ] Static network audit: parse `apps/Launcher` and the built WGT for URLs, `fetch`, `sendBeacon`, `WebSocket`, `XMLHttpRequest`, dynamic `<script>`, and remote images.
- [ ] Runtime offline test: start with the network disconnected; exercise startup, navigation, settings, wallpaper, app launch, and exit.
- [ ] Network capture: document that the TV/OS and launched streaming apps have their own traffic; attribute only launcher-originated requests.
- [ ] Device checklist from the review §7: manifest/package, static audit, offline runtime, remote input (D-pad/OK/Back/Home), app launch (Tessel/Jellyfin/known apps), return from apps, reboot/power cycle, Autorun Last App, uninstall/reinstall, long idle/resume, installer input tests, backup/export tests, update regression.
- [ ] Prove ordinary uninstall: remove the app through Tizen app management, confirm the stock UI and Home still work, then reinstall only if desired.
- [ ] Record residual risks and evidence in this document.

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

| Do not run | Why | Safe after |
|---|---|---|
| `python install.py` with the current `/api/install` | Shell injection via `ip`/`profile` | Phase 1A |
| `tools/backup-tv.sh` | Copies certificates and tokens by default | Phase 1C |
| `tools/spotify_service.py`, `tools/install-spotify-service.sh` | `0.0.0.0`, no auth, wildcard CORS, auto-start | Phase 1D |
| `tools/revert.py`, `tools/revert.sh`, `tools/tv_home_db.py` | Live DB/vconf writes, ignored failures | Quarantined/removed |
| `docs/HOME-BUTTON.md` steps | Unsupported system-database replacement | Out of scope |
| The launcher on the TV | First keypress posts `/perf` to `192.168.100.24` | Phase 2A |
| Any TV install/deploy | Changes the TV | Phase 4 gate + owner approval |

---

## 7. Test harness to add

- **Installer unit tests** (`unittest`, no network): valid/invalid IPs, profile enumeration, injection strings, oversized/invalid icon, atomic settings writes, token/Origin checks, mocked subprocess assertions.
- **Launcher static test** (Python or Node): scan `apps/Launcher` and the built WGT for forbidden patterns (`sendBeacon`, `http://`, `https://`, `WebSocket`, `XMLHttpRequest`, `sdk.scdn.co`, `192.168.`, remote `<script>`), with an allowlist for local asset references.
- **Launcher behavior test**: a tiny Tizen mock (`getAppsInfo`, `launch`, `tvinputdevice`, `systeminfo`) and a headless/browser preview that exercises navigation, focus, settings persistence, missing-app handling, and wallpaper fallback.
- **Package test**: unzip the WGT and assert the contents allowlist; fail on secrets, private media, tools, or system scripts.
- **Secret scan**: run on every commit and on `git log -p`.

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

1. **Scope:** Option A (standalone only), B (standalone + hardened installer), or C (full original)?
2. **Music/weather UI:** remove entirely, or keep the UI and hide it when no local backend is configured?
3. **Privileged tooling:** delete from this branch, or move to `experimental/` with warnings?
4. **Wallpapers:** do you have redistribution rights for the movie/car art, or should the public build use a small owned/generic set?
5. **First device test:** confirm the TV model/firmware and that you will keep the stock Home available and avoid the Home-button/DB path for this release.

---

## 10. Definition of done

**Safe to run on this computer:**
- Phase 1 gate passed: no shell execution from HTTP input, validated inputs, no secret-collecting default backup, no exposed Spotify/agent service, no privileged system tool in the supported path.

**Safe to test on the TV:**
- Phase 2–4 gates passed: no outbound launcher requests, minimal manifest/CSP, untrusted metadata handled, package inspected and hashed, offline and uninstall tests pass, and the owner has approved the first install.
