# Review notes before 1.0

This is not a certificate. It lists what was checked, by whom, and what was not. OpenOfen must not be called "audited" or "secure" beyond exactly this.

## Review 1: independent AI session, 2026-12-29

A separate AI session that had not seen the build read the code and git history at commit `e4a4f92` and attacked the core and the production web build with the simulator. No real oven, no phone.

| # | Severity | Finding | State |
|---|---|---|---|
| H1 | high | Tapping stop repeatedly could restart the oven: the start button replaces the stop button in the same place, and two taps opened a confirmation | fixed: taps never start anything, the start button is locked after it appears |
| H2 | high | Link lost right after start was sent: the app showed a plain "not connected" while the oven may have been heating | fixed: full-width warning until a status arrives |
| M1 | medium | A pending start had no expiry and could be sent after the phone woke up | fixed: 5 s limit, dropped when the app is hidden |
| M2 | medium | "Done" after the app had slept through an aborted bake | fixed: the app says that it did not see the end |
| M3 | medium | A failing poll closed the link while a stop was under way | fixed |
| M4 | medium | The TestFlight workflow used the Apple key in the same job as npm code | fixed: separate jobs, protected environment |
| L1 | low | A web update could leave a blank page because of the HTTP cache | fixed, not covered by an automatic test |
| L2 | low | The programme could change during a hold | fixed |
| L3 | low | The diagnostic log copied unreadable frames as they are | fixed: only length and type |
| L4 | low | A dead link looked live for up to 35 s | fixed: marked as an estimate after the first failed poll |

The fixes were made by the session that built the app and covered with tests. The reviewer has not checked them again.

Found in order: command allowlist, decoder with 500,000 random frames, start only after confirmation and "stopped" only with state `00` in 6,000 runs against a hostile fake oven, content security policy, Android permissions, no deep links, dependencies and pinned actions, no secrets in the repository.

Relevant OWASP MASVS groups: STORAGE, NETWORK and PRIVACY without open findings. PLATFORM and CODE had the findings above. CRYPTO, AUTH and RESILIENCE do not apply: no own cryptography, no accounts, nothing to hide.

## Not checked yet

- [ ] Real phones: what happens to a pending start or a running bake when the system suspends the app
- [ ] Hold and release with a real finger on Android and iPhone; VoiceOver and TalkBack
- [ ] The iPhone app and the signed Android release build
- [ ] CI on GitHub
- [ ] Sequence numbers after 255 and the strength of the oven's own pairing
- [ ] Review by a person who knows Bluetooth or mobile apps
