# Threat model

Status: tested on a real oven with Android, iPhone not built yet. "Planned" items are not built yet. This is a self-assessment, not an audit.

## Assets

1. **Starting heat**: nobody but a person next to the oven may start it.
2. **Stopping**: stop has to work, and the app must never claim a stop that did not happen.
3. **Bond keys and device identity**: kept by the operating system, never touched or logged by the app.

## Attackers and mitigations

| Attacker | Attack | Mitigation | State |
|---|---|---|---|
| Person in radio range | Connects to the oven directly | Outside the app's control. The oven requires pairing with a code it displays | oven |
| Person in radio range | Fake oven named `Backs3` | Service and status format are checked; an unconfirmed model is read-only plus stop. The app sends no secrets | done |
| Fake or faulty oven | Malformed, oversized or late replies | Exact length, type and header checks, matching by sequence number, 2.5 s timeout; the decoder never throws; fuzz test | done |
| Fake or faulty oven | Reports a different programme than chosen | Start only after index, total time and state `00` were confirmed | done |
| Malicious web page | Starts the oven through a link, frame or script | No URL parameter or message starts anything. Web Bluetooth needs a user gesture and the browser's device picker | done by design |
| Malicious web page | Clickjacking: embeds the web app in an invisible frame | A CSP in a `meta` tag cannot forbid framing, and GitHub Pages cannot send headers. The app therefore refuses to run inside a frame | done, checked in e2e |
| Script injection | Runs code in the app | Strict CSP without `unsafe-inline`, no remote code or fonts, no HTML from data | done, checked in e2e |
| Link to the privacy policy | The only address in the app. Opens in the browser of the phone after a tap, with `noopener noreferrer`; the page cannot reach the app | done, checked in e2e |
| Another app on the phone | Opens the app with a link or intent that starts the oven | No URL scheme, no deep links, no exported component of our own except the launcher. AndroidX adds a receiver that only the system may call | done |
| Malicious dependency | Ships code to users | Few runtime packages (Preact, Capacitor and its plugins), exact versions, lockfile, `npm ci`, dependency review, OSV, licence check, Dependabot with a delay | done |
| Any code in the app | Sends a firmware or unknown command | One allowlist; every transport checks each frame again before writing; the UI cannot import the protocol (lint rule); only `0101` is written to | done |
| Manipulated release | Users install a changed build | Protected tags, builds only in CI, SBOM, checksums, provenance attestation | planned, milestone 3 |
| Plugin update | Brings new Android permissions along | CI compares the permissions of the finished APK with a fixed list. INTERNET is removed, so the app cannot send anything | done, CI not run yet |
| Compromised CI action | Steals tokens or changes builds | Actions pinned to commit SHAs, read-only token, no stored credentials | done |

## Failure cases that matter as much as attackers

| Case | Behaviour |
|---|---|
| Hurried taps on stop land on the start button that replaces it | Taps never start anything, only holding does. The start button is locked for 1.5 s after it appears, longer while someone keeps tapping |
| Link lost right after start was sent | "The oven may be heating" in full width until a status arrives, never a plain "not connected" |
| The app sleeps while a start is pending | The start is dropped when the app is hidden and after 5 s |
| The app slept through the end of a bake | "I did not see the end" instead of "done" |
| Link lost while baking | Last known state, countdown marked as an estimate, no automatic start after reconnecting |
| Stop not confirmed | Three attempts; warning after the first failed one; only state `00` counts as stopped |
| Stop pressed while a start is under way | A start that was not sent yet is dropped; otherwise stop is sent next, ahead of everything else |
| Start sent but not acknowledged | The status is read instead of guessing; start is never repeated |
| Unknown state byte | Shown as unknown, only stop is offered |
| A system dialog covers the stop button | Permissions are asked for only while the oven is idle. The notification plugin would open a settings page for exact alarms after the start; this is switched off |
| Holding the button is interrupted by a call or another app | The hold is cancelled, nothing is started |

## Accepted risks

- A rooted or infected device can do anything the user can do.
- The security of the oven's own firmware and pairing is unknown and cannot be fixed here.
