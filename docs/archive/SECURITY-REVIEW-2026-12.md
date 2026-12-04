# Clean Home — Security Review and Hardening Roadmap

> **Archived 2026-12-03.** This is the December 2 preliminary review against
> upstream. It is kept for provenance. Current release gates and verified
> status live in [`../HARDENING-PLAN.md`](../HARDENING-PLAN.md); do not treat
> this file as current guidance.

**Review date:** December 2, 2026  
**Upstream:** https://github.com/DavidNgugi/samsung-tv-unlock  
**Target:** Samsung QN85Q70AAFXZA (2021 Q70A), Tizen 6.0, firmware 2310.0  
**Status:** Preliminary static review; not a security certification.

## 1. Executive summary

Clean Home is an appealing alternative to Samsung Smart Hub, but the earlier source spot check identified weaknesses that should be addressed before installation. The safest first milestone is a standalone, offline launcher installed through the normal Tizen developer mechanism, with no privileged modifications, background computer service, telemetry, or credential collection. Preserve the original Samsung interface and remote Home behavior initially.

No deliberate malicious intent was identified in the reviewed material. This does not establish that the application or distributed packages are safe. The findings below consolidate the preceding review, rather than constitute a new audit of a pinned commit. Reproduce each observation against the fork's actual base commit before editing; upstream may have changed. Severity is qualitative and reflects the proposed household deployment rather than a formal CVSS score.

| Area | Preliminary risk | Recommended disposition |
|---|---|---|
| Standalone launcher | Moderate until hardened | Retain and simplify |
| Installation wizard | High-impact weakness, locally constrained | Repair or exclude |
| Home button/system database changes | High | Exclude from initial release |
| Boot configuration changes | High | Exclude |
| Spotify bridge | High if exposed/enabled | Remove from offline edition |
| Backup/recovery | High for system changes | Redesign before any privileged work |
| Photo wallpapers | Low | Retain local processing |
| Network diagnostics | High privacy concern | Remove |

## 2. Findings and remediation

### CH-01 — Installer command injection
- **Priority:** P0. **Severity:** High potential host impact; exploitability depends on access to the local installer.
- **Source:** [install.py](https://github.com/DavidNgugi/samsung-tv-unlock/blob/main/install.py).
- **Prior observation:** The installation endpoint interpolates TV IP and certificate profile values into a shell command executed through Bash, without adequate escaping or validation. The installer binds to localhost and uses a random session token, mitigating direct remote access but not fixing the unsafe command construction.
- **Impact:** Unintended commands could run with the installing user's privileges if untrusted input reaches the endpoint. No exploitation was tested.
- **Remediation:** Use structured subprocess argument arrays with shell execution disabled. Validate IP addresses using a standard parser; select certificate profiles from enumerated, trusted values. Audit every subprocess call and any downstream scripts that interpret arguments. Use fixed executable paths, least privilege, timeouts, explicit error handling and no elevation. Keep loopback binding; validate session token, Origin and Host for state-changing requests; avoid logging tokens. Prefer ordinary Tizen tooling or Apps2Samsung for the initial installation instead of the wizard.
- **Acceptance:** Unit tests reject invalid inputs and demonstrate that unusual strings remain data, using mocked subprocess calls. No shell interpreter is invoked by installation endpoints. A failed operation never reports success.

### CH-02 — Live system database replacement and Home button changes
- **Priority:** P0 exclusion; separate future investigation. **Severity:** High device integrity/reliability risk.
- **Source:** [upstream repository and documentation](https://github.com/DavidNgugi/samsung-tv-unlock).
- **Prior observation:** The documented method replaces `/opt/dbspace/.app-context.db`, removes the live database and journal, and restarts the TV. The replacement was documented as having a different SMACK security label. An earlier developer attempt reportedly caused the Home button to stop working.
- **Impact:** Potential database corruption, loss of Home functionality, application launch failure, incompatibility with firmware updates, and difficult recovery. A matching Tizen version is not evidence of matching system internals. No root requirement does not make the operation safe.
- **Remediation:** Do not ship or invoke system modification scripts in the standalone edition. Do not overwrite system databases, change security labels, change boot configuration or bypass platform access controls. Keep ordinary app launch/uninstall behavior. Consider only supported platform mechanisms for deeper integration; treat unsupported mechanisms as a distinct research project, not a release requirement.
- **Acceptance:** Package inspection and code review show no privileged helper, database mutation, boot modification, or unsupported Home interception. Home and Back buttons continue to work normally and the stock launcher remains accessible.

### CH-03 — Backup does not establish a complete recovery baseline
- **Priority:** P0 for any system modifications. **Severity:** High.
- **Source:** [tools/backup-tv.sh](https://github.com/DavidNgugi/samsung-tv-unlock/blob/main/tools/backup-tv.sh).
- **Prior observation:** The backup collects app information, source, certificates, remote-control tokens and diagnostics but does not itself copy the original app-context database. Its generated recovery guidance warns against Home modifications when a verified recovery baseline is unavailable.
- **Impact:** The advertised restore may not restore the actual original system state. A backup existing on disk does not demonstrate that recovery works.
- **Remediation:** For standalone mode, back up only launcher preferences, if needed. For any future authorized system-level research, require device-specific, independently verified recovery coverage before changes; record firmware branch, device identity, integrity hashes and relevant metadata, and establish a supported recovery path. Fail closed if a baseline cannot be verified. Never test destructive recovery on the household TV.
- **Acceptance:** Documentation does not promise one-command system recovery without proof. Missing or mismatched recovery information prevents any advanced operation.

### CH-04 — Overbroad launcher permissions and background execution
- **Priority:** P1. **Severity:** Moderate.
- **Source:** [apps/Launcher/config.xml](https://github.com/DavidNgugi/samsung-tv-unlock/blob/main/apps/Launcher/config.xml), previously observed manifest version 0.6.16.
- **Prior observation:** Application launch, application information, TV input and internet privileges are declared; arbitrary origins are allowed and background support is enabled. No explicit microphone, camera, location, filesystem read/write or external storage privilege was observed.
- **Impact:** Unnecessary networking and background execution expand the attack surface. Absence of an explicit privilege does not prove absence of all access.
- **Remediation:** Retain only privileges required for application discovery/launch and remote navigation. Remove internet privilege and wildcard network access where supported; adopt a restrictive content security policy compatible with local assets. Disable background support unless a documented, tested feature requires it. Avoid remote scripts, dynamic evaluation and unsanitized HTML. Treat external app metadata as untrusted text.
- **Acceptance:** Compare manifest before/after; all core features work offline; no unnecessary privileges or remote assets remain. Test on target Tizen version rather than assuming modern browser features exist.

### CH-05 — Optional Spotify bridge lacks access controls
- **Priority:** P1 removal; P0 if distributing an enabled bridge. **Severity:** High conditional on network exposure.
- **Source:** [tools/spotify_service.py](https://github.com/DavidNgugi/samsung-tv-unlock/blob/main/tools/spotify_service.py).
- **Prior observation:** Default bind is `0.0.0.0`; playback control and now-playing endpoints lack authentication; wildcard CORS and unencrypted HTTP are used; OAuth tokens are stored in JSON; email/private profile scopes are requested. PKCE and restrictive Unix token-file permissions were positive findings.
- **Impact:** Reachable clients could potentially observe listening activity or control playback; token theft or unnecessary account access is possible. Actual reachability depends on firewall and network configuration. CORS is not authentication.
- **Remediation:** Remove bridge, associated UI, OAuth handling and credential backup from offline edition. If maintained separately, require authentication and authorization, narrowly scoped tokens, secure storage, restricted origins, encrypted transport, explicit opt-in and appropriate interface binding. Never expose it to the public internet.
- **Acceptance:** No Spotify service, endpoint, token, OAuth scope or background dependency in standalone build; launcher functions with all PCs turned off.

### CH-06 — Sensitive backup contents
- **Priority:** P1. **Severity:** Moderate.
- **Source:** [tools/backup-tv.sh](https://github.com/DavidNgugi/samsung-tv-unlock/blob/main/tools/backup-tv.sh).
- **Prior observation:** Backups can include application signing certificates, remote-control authentication tokens, Spotify refresh tokens, device identifiers/network data, source and packages. Restrictive Unix permissions are attempted; backups are not encrypted.
- **Impact:** Accidental disclosure through Git, cloud sync, support uploads or shared folders. Unix permissions do not automatically establish equivalent Windows ACLs.
- **Remediation:** Default to nonsecret configuration only. Exclude credentials from exports; store required secrets in OS-protected storage. Use encryption if secret backup is explicitly needed. Add ignore rules and secret scanning; redact logs and diagnostics. Rotate any credentials accidentally exposed.
- **Acceptance:** Export tests confirm no credentials or private keys; inspect Git history and release artifacts; no sensitive files are committed. Never upload actual backups to GitHub or AI tools.

### CH-07 — Personal photo wallpaper packaging
- **Priority:** P2. **Severity:** Low.
- **Source:** [tools/prepare-family-wallpapers.py](https://github.com/DavidNgugi/samsung-tv-unlock/blob/main/tools/prepare-family-wallpapers.py).
- **Prior observation:** FFmpeg processes images locally using structured arguments and produces images/thumbnails for packaging. No external upload path was identified in that script. Photos are embedded in the resulting WGT archive.
- **Impact:** A personalized package can disclose family photos when shared; source media processing also depends on FFmpeg safety.
- **Remediation:** Keep processing local; use maintained FFmpeg from a trusted distribution; strip unnecessary metadata; keep personalized artifacts outside tracked paths and public release workflows. Use generic sample wallpapers for public builds. USB wallpaper import is optional future work requiring separate permission review.
- **Acceptance:** Public package contains only intended generic assets; private photos and metadata are not committed; local processing works without network.

### CH-08 — Hardcoded diagnostic network requests
- **Priority:** P0. **Severity:** High privacy-design concern, actual exposure conditional.
- **Source:** [apps/Launcher/main.js](https://github.com/DavidNgugi/samsung-tv-unlock/blob/main/apps/Launcher/main.js).
- **Prior observation:** Calls using `navigator.sendBeacon()` target the private address `http://192.168.100.24:8792`. Reported endpoints and payload categories:

| Endpoint | Previously observed data categories |
|---|---|
| `/perf` | Performance, memory information, browser user agent |
| `/caps` | System capabilities, network and potentially playback information |
| `/dump` | Installed application inventory |
| `/ping` | Application count and timestamp |

- **Interpretation:** Likely leftover development instrumentation, not proof of malicious intent or successful exfiltration. A private address is not normally reachable across unrelated home networks, but a device at that address on the local network could receive requests. Confirm exact fields and call sites at the pinned revision.
- **Remediation:** Remove destinations, beacon calls, associated timers and payload collection. Search all code, assets and generated artifacts for external URLs, fetch/XHR, WebSocket, beacons, dynamically loaded scripts, image requests and service endpoints. Make any diagnostics local, minimal, explicitly enabled and redacted; avoid collecting app inventory unnecessarily.
- **Acceptance:** No hardcoded diagnostic address or beacon remains in source or package; network capture shows no launcher-originated outbound requests during startup, navigation, idle, suspend/resume and exit. Distinguish TV operating-system or launched-app traffic from launcher traffic.

### CH-09 — Restoration implementation is not reliably fail-safe
- **Priority:** P0 exclusion. **Severity:** High.
- **Source:** [tools/revert.py](https://github.com/DavidNgugi/samsung-tv-unlock/blob/main/tools/revert.py).
- **Prior observation:** The script uses an unsupported command-injection technique involving the TV installation mechanism for system changes. Some failures are ignored; success is not consistently independently verified; stock values are hardcoded; default backup selection chooses the newest matching file without verifying device identity; upload success is not checked before attempting replacement.
- **Impact:** Incorrect or incomplete recovery, potentially worsening device state. Cross-device backups and partial failures are especially concerning.
- **Remediation:** Exclude the script and its privileged paths from the standalone release. Do not rely on unsupported injection techniques. Any separately maintained recovery utility must use supported mechanisms, validate device identity and firmware, verify integrity and preconditions, stop on errors, and independently verify outcomes. Never advertise guaranteed reversal without testing.
- **Acceptance:** Initial launcher is removable through ordinary Tizen app management. No advanced restore tool is needed. Future recovery work has its own review and device-safe test plan.

## 3. Target compatibility

| Item | Upstream developer test device (previously reported) | Target device |
|---|---|---|
| Model | UA65AU8000UXKE | QN85Q70AAFXZA |
| Model year | 2021 | 2021 |
| Tizen generation | 6.0 | 6.0 |
| Firmware number | 2310.0 | 2310.0 (user confirmed) |
| Firmware branch | T-NKLAUABC | T-NKM2AKUC (previously inferred; verify on TV) |
| Home replacement | Reported by developer | Not verified |

Do not infer compatibility of system modifications from the firmware number. The target's exact branch and developer-device details should be reconfirmed before any compatibility claim. Ordinary WGT installation is the preferred test path.

## 4. Desired standalone edition

**Functional scope:** A clean, local-first launcher with app tiles, favorites/reordering, clock, locally stored preferences, bundled wallpapers, remote navigation, and a reliable route back to the original Samsung interface. Discover or launch Tessel and Jellyfin using supported APIs when permitted; validate actual application IDs on the device. HDMI and TV quick controls are optional and must use supported APIs. Do not assume every native Samsung app can be launched or every control accessed.

**Non-goals:** Replacing the remote Home button through unsupported changes, root, service-menu edits, custom firmware, privileged services, Spotify bridge, cloud weather, analytics, recommendations, automatic remote code updates, or full media-library scanning. No always-on computer requirement. A launcher does not remove advertisements from Samsung Smart Hub itself or other apps.

**Architecture:** Local HTML/CSS/JavaScript bundled into a signed WGT. Use a small platform adapter for Tizen APIs and an explicit offline asset set. Keep platform calls isolated and mockable. Prefer safe DOM APIs, predictable focus management, bounded local preferences, and graceful handling of missing or inaccessible apps. Use minimal privileges. Retain upstream license notices and verify licensing of artwork and third-party assets before redistribution.

## 5. Implementation backlog

| ID | Priority | Work | Done when |
|---|---|---|---|
| H01 | P0 | Pin upstream commit and reproduce findings | Record commit, source locations, evidence and status for CH-01–09 |
| H02 | P0 | Isolate standalone package | No system modification, revert, boot or privileged helper code in release |
| H03 | P0 | Remove telemetry | CH-08 static and runtime tests pass |
| H04 | P0 | Repair or exclude installer | CH-01 tests pass or installer absent from supported path |
| H05 | P1 | Remove Spotify/weather/network services | No external service dependency |
| H06 | P1 | Minimize permissions and CSP | Manifest audited; offline core tests pass |
| H07 | P1 | Sanitize exports, logs and assets | No secrets/private media in distributable artifacts |
| H08 | P1 | Add reproducible Windows-friendly build | Document prerequisites, pinned dependencies, signing and checksums |
| H09 | P1 | Validate app discovery and remote navigation | Tessel/Jellyfin and supported apps launch; Back/Home safe |
| H10 | P1 | Add offline and network regression tests | No launcher network requests; PCs can be powered off |
| H11 | P1 | Document ordinary install/uninstall | No system changes; stock UI works after removal |
| H12 | P2 | Local diagnostics and wallpapers | Opt-in, no secrets, generic public assets |
| H13 | P2 | UI polish and accessibility | Readable at TV distance, visible focus, sensible empty states |
| H14 | Deferred | Investigate supported Home integration | Separate compatibility/security review; not required for release |

P0 = release blocker; P1 = required for initial trusted release; P2 = improvement. Work in small commits with tests. Do not let a coding agent automatically execute TV system changes, run unknown scripts, access secrets or deploy without explicit human approval.

## 6. Build and supply-chain verification

1. Record the fork base with `git rev-parse HEAD`; work on a dedicated hardening branch.
2. Inventory dependencies, build scripts, workflows, downloaded assets and package contents. Pin versions and CI actions; review licenses and run suitable dependency/secret scanners. Treat scanner success as one signal, not proof of safety.
3. Separate build from deployment. Use an ordinary user account; avoid running unreviewed upstream installers. Keep signing keys outside the repository. Use trusted Samsung/Tizen signing tools or the already configured Apps2Samsung workflow where compatible.
4. Produce the standalone WGT from the reviewed source, inspect its archive contents, record SHA-256 (Windows: `Get-FileHash .\path\to\launcher.wgt -Algorithm SHA256`), and document the commit/build inputs. Signed packages may include nondeterministic metadata; compare unsigned payloads where feasible. A hash alone does not authenticate upstream.
5. Release only generic assets and reviewed code. Do not include backups, certificates, private wallpapers, tokens, local IPs, developer diagnostics or system tools.

## 7. Test matrix and release gates

| Test | Expected result |
|---|---|
| Manifest/package inspection | Only necessary privileges, local assets, no privileged tools |
| Static network audit | No hardcoded remote destinations or unapproved network paths |
| Runtime offline | Startup, navigation and local settings work with internet disconnected |
| Network capture | No launcher-originated traffic during normal use; document attribution limits |
| Remote input | D-pad, select, Back and Home behave predictably; no focus trap |
| App launch | Tessel, Jellyfin and other supported installed apps open; missing apps handled gracefully |
| Return from apps | Launcher or normal stock UI accessible without reboot |
| Reboot/power cycle | TV boots normally; preferences persist; original Home works |
| Autorun Last App | Test optional Samsung setting; behavior may vary by firmware |
| Uninstall/reinstall | Normal app removal succeeds; stock interface unaffected |
| Long idle/resume | No unexpected requests, repeated errors or runaway resource use |
| Host installer tests | Invalid input rejected; no shell injection; accurate failure status |
| Backup/export tests | No tokens, signing keys or private media |
| Update regression | Repeat core tests after changes to upstream, dependencies or TV firmware |

For first device test, use a trusted local network, disconnect the main USB media drive if practical, and install only the reviewed standalone package. No router port forwarding. Developer mode should be limited to the trusted development PC; test whether disabling it affects the installed app rather than assuming persistence. Keep the normal Samsung Home launcher available. The TV may make its own network requests independent of Clean Home, and launched streaming apps necessarily have separate networking behavior.

**Go/no-go:** No unresolved P0 or P1 findings in the shipped scope; no unexplained launcher traffic; no privileged modifications; successful normal uninstall; original TV behavior preserved. Record any residual risks and test evidence. Do not claim full security certification.

## 8. Prior qualitative assessment

The earlier review rated interface/concept 9/10, transparency 8/10, code security 4/10, privacy implementation 4/10, recovery reliability 3/10, confidence installing as-is 4/10, and potential after hardening 9/10. These were subjective impressions, not measured scores or assurance levels. Use the release gates above rather than trying to optimize a numerical rating.

## 9. Guidance for a coding agent

Begin by reading this document and the actual fork. Establish the exact revision and verify each reported observation before changing code. Produce a finding-to-file mapping with current line numbers, then implement H02–H07 in small, reviewable changes. Preserve existing useful interface behavior; avoid broad rewrites unless justified. Add tests, document all permission changes and report unresolved issues. Do not run or reproduce unsupported system exploitation, connect to the physical TV, modify its databases, install packages or change network/firewall settings without explicit owner approval. Use mocked Tizen APIs and isolated builds for initial work. Ask for review at the deployment boundary. Update this document with evidence and resolution status for each finding.

## 10. Review limitations and references

This document consolidates the prior static spot check in the conversation. It is not a fresh repository retrieval or audit. The earlier review used files retrieved from different main-branch snapshots; some files were inaccessible. No exact common commit, line-number evidence, complete dependency scan, binary/source equivalence check, live traffic capture, installer execution, recovery exercise or Q70A installation test was established. All previous source observations must be treated as provisional until reproduced in the fork. Links target mutable upstream main for navigation, not immutable evidence. Do not infer that absent findings mean absent vulnerabilities.

Primary references: [repository](https://github.com/DavidNgugi/samsung-tv-unlock), [installer](https://github.com/DavidNgugi/samsung-tv-unlock/blob/main/install.py), [manifest](https://github.com/DavidNgugi/samsung-tv-unlock/blob/main/apps/Launcher/config.xml), [launcher JavaScript](https://github.com/DavidNgugi/samsung-tv-unlock/blob/main/apps/Launcher/main.js), [backup](https://github.com/DavidNgugi/samsung-tv-unlock/blob/main/tools/backup-tv.sh), [restore](https://github.com/DavidNgugi/samsung-tv-unlock/blob/main/tools/revert.py), [Spotify bridge](https://github.com/DavidNgugi/samsung-tv-unlock/blob/main/tools/spotify_service.py), [wallpaper preparation](https://github.com/DavidNgugi/samsung-tv-unlock/blob/main/tools/prepare-family-wallpapers.py).

**Recommended first release:** Offline standalone Clean Home, with standard developer-mode installation, no telemetry or unnecessary networking, no privileged modifications, and a verified ordinary uninstall path.
