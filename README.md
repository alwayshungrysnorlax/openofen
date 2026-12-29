# OpenOfen

**OpenOfen ist eine kostenlose Open-Source-App für den Backofen BZO 3.0.** Sie bedient ihn per Bluetooth: Programm wählen, starten, Restzeit sehen, stoppen, nachbacken. Ohne Konto, ohne Werbung, ohne Internet.

> Inoffizielle App für den Backofen BZO 3.0. Kein Produkt des Herstellers, keine Verbindung zu ihm.

**Stand:** in Entwicklung. Die Android-App wurde an einem echten Ofen getestet, die iPhone-App noch nicht. Es gibt noch keine Downloads.

- **Welche Öfen?** Der BZO 3.0. Der BZO-A07 hat laut Anleitung kein Bluetooth und geht deshalb nicht. Andere Modelle sind unbekannt.
- **Welche Geräte?** Android ab Version 8, iPhone ab iOS 16.4, am Computer Chrome oder Edge. Safari und Firefox können kein Bluetooth.
- **Sicherheit:** Gestartet wird nur durch Gedrückthalten neben dem Ofen. Kein Fernstart, keine Zeitschaltung. Bleib beim Ofen, solange er läuft, und lies die [Hinweise](DISCLAIMER.md).
- **Datenschutz:** Keine Daten verlassen dein Gerät. [Mehr dazu](PRIVACY.md)
- **Dein Ofen wird nicht erkannt?** Melde ihn über die [Issues](../../issues), gern auf Deutsch.

---

**In English:** OpenOfen is a free, open-source app that controls the BZO 3.0 household oven over Bluetooth LE. One codebase for the browser (Chrome/Edge), Android and iPhone. The rest of this page is for developers.

> Unofficial app for the BZO 3.0 oven. Not a product of the manufacturer and not affiliated with it.

## Supported ovens

| Oven | Status |
|---|---|
| BZO 3.0 | Protocol verified on one unit |
| BZO-A07 | Not possible: its manual mentions no wireless connection |
| Others | Unknown |

## Principles

- The app can only say hello, set the clock, read the status, and select, start and stop a programme. [Everything else is blocked in one place.](src/core/protocol.ts)
- It starts only after the oven itself confirmed programme and time, and only by a deliberate action next to the oven. No remote start, no schedule.
- It says "stopped" only when the oven reports it.
- No account, no server, no tracking, no ads. See [PRIVACY.md](PRIVACY.md).

Please read the [disclaimer](DISCLAIMER.md) before use.

## Development

Needs Node 24.

```sh
npm ci
npm run dev        # the app; "Ohne Ofen ausprobieren" runs the simulated oven
npm test           # unit tests and replay of recorded frames
npx playwright install --only-shell chromium
npm run e2e        # production build in a real browser
npm run typecheck && npm run lint && npm run licences
```

Native apps are built with [Capacitor](https://capacitorjs.com) from the same code:

```sh
npm run build:android                          # needs JDK 21 and the Android SDK for the next step
cd native/android && ./gradlew assembleDebug

npx vite build --mode native && npx cap sync ios   # on a Mac, then open native/ios/App/App.xcodeproj
```

- [Protocol](docs/PROTOCOL.md)
- [Threat model](docs/THREAT-MODEL.md)
- [Hardware test](docs/HARDWARE-TEST.md)
- [Release process](docs/RELEASE.md)
- [Reporting a vulnerability](SECURITY.md)

## Licence

[MIT](LICENSE)
