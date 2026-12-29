# Release process

Outline. The workflows are added in milestone 3. **Nothing is pushed, published or submitted without the owner's explicit OK.**

1. CI on `main` is green and `HARDWARE-TEST.md` was completed for this build.
2. German and English texts are complete, the changelog is written.
3. The owner creates a protected tag `vX.Y.Z`.
4. CI builds from the tag with `npm ci`, never a personal computer. It attaches an SBOM, SHA-256 checksums and a build provenance attestation.
5. Signing keys live only in a protected CI environment that needs the owner's approval, with an offline backup. Never in the repository.
6. The owner installs the build from the release page, checks the checksum and starts and stops one programme on the real oven.
7. The owner publishes the release or submits it to the store.

## Before the first public release

- [ ] Imprint details, GitHub organisation, funding account
- [ ] App id `app.openofen` (`capacitor.config.ts`, Android, iOS): final decision, it can never be changed after the first store upload
- [ ] Imprint text in `src/i18n/*.json` (`about.imprintPending`)
- [ ] Trademark check of the name
- [ ] Repository settings: protected `main` and tags, required CI checks, private vulnerability reporting, secret scanning
- [ ] `notes/`, Bluetooth logs and the old app are not in the history

## Android

- `package.json` is the only place for the version; the version code is derived from it.
- Signing reads `OPENOFEN_KEYSTORE`, `OPENOFEN_KEYSTORE_PASSWORD`, `OPENOFEN_KEY_ALIAS` and `OPENOFEN_KEY_PASSWORD`. Without them the release build is unsigned.
- The app has no INTERNET permission. Verify on a real phone that it still loads.
- Notifications use inexact alarms on purpose, see `src/app/effects.ts`.

## iPhone

- Needs a Mac or the macOS runner. Run `npx cap sync ios` there: it cannot create the package links on Windows without developer mode.
- `testflight.yml` builds and uploads. It runs only when started by hand, takes the version from `package.json` and the build number from the run.
- It needs an App Store Connect API key with the Admin role, because Apple's cloud signing refuses lesser roles. They belong into the protected environment `testflight`, limited to the branch `main` and to the owner's approval, never into the repository secrets. Secrets: `ASC_KEY_ID`, `ASC_ISSUER_ID`, `ASC_KEY_P8` (the whole file). Variable: `APPLE_TEAM_ID`. Revoke the key at Apple if it may have leaked.
- The environment `testflight` exists since 2026-12-29: only the branch `main`, every run waits for the approval of the owner, administrators cannot skip it. Keep the repository public, or check first that these rules survive on the account in use.
- The bundle id and the app entry in App Store Connect are created by hand before the first upload.
- An "internal only" build can never go to the App Store. Untick the box for the release candidate.
- Apple is expected to demand the iOS 27 SDK from April 2027, check its "Upcoming Requirements" page. Then change the runner from `macos-26` to an image with Xcode 27.
- Privacy answers: no data collected.
- Review notes: see `STORE.md`.

## Web

`pages.yml` publishes to GitHub Pages and only runs when started by hand.

## Before 1.0

- [ ] Self-check against the relevant parts of OWASP MASVS
- [ ] Review by at least one person who knows BLE or mobile apps, and a second look at the fixes from the AI review. See `docs/AUDIT-1.0.md`
