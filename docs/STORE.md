# Store listing (draft)

Nothing here has been submitted. The owner checks and approves every text first.

## German

**Name:** OpenOfen
**Kurzbeschreibung:** Backofen per Bluetooth bedienen. Kostenlos, ohne Konto, Open Source.

OpenOfen bedient den Backofen BZO 3.0 per Bluetooth: Programm wählen, starten, Restzeit sehen, stoppen, nachbacken.

- Große Restzeit, die du quer durch die Küche liest
- Mitteilung, wenn die Backzeit um ist
- Starten nur durch Gedrückthalten, Stoppen mit einem Tipp
- Kein Konto, keine Werbung, kein Tracking, keine Internetverbindung
- Ohne Ofen ausprobieren: Die Demo ist eingebaut

Inoffizielle App für den Backofen BZO 3.0. Kein Produkt des Herstellers, keine Verbindung zu ihm. Bleib beim Ofen, solange er läuft.

## English

**Name:** OpenOfen
**Short description:** Control your oven over Bluetooth. Free, no account, open source.

OpenOfen controls the BZO 3.0 oven over Bluetooth: choose a programme, start, see the remaining time, stop, re-bake.

- Remaining time you can read across the kitchen
- Notification when the baking time is over
- Start only by holding, stop with one tap
- No account, no ads, no tracking, no internet connection
- Try it without an oven: the demo is built in

Unofficial app for the BZO 3.0 oven. Not a product of the manufacturer and not affiliated with it. Stay with the oven while it is running.

## Notes for the reviewers

> The app starts in German, because the oven is sold in German-speaking countries. For English tap the sliders icon at the top right, then "English".
> The app controls a household oven over Bluetooth LE. No oven is needed for the review: tap "Ohne Ofen ausprobieren" / "Try without an oven" on the first screen. Hold the round button to start, tap "Vorspulen" / "Skip ahead" to reach the end. A video with the real oven is attached.
> The app is unofficial and says so. It names the oven model only to state what it works with. The Bluetooth protocol was observed on the developer's own oven; the app contains no code or assets of the manufacturer.

## App Store Connect

| Field | Entry |
|---|---|
| Version | 0.9.0. The entry created by Apple says 1.0 and has to be changed |
| Subtitle | German "Dein Ofen, per Bluetooth", English "Your oven, over Bluetooth" |
| Keywords, German | backofen,ofen,bzo,bzo3,bluetooth,brötchen,semmel,aufbacken,backen,restzeit,küche,timer |
| Keywords, English | oven,bzo,bzo3,bluetooth,rolls,bread,baking,kitchen,timer,open source |
| Description | The texts above |
| Category | Food & Drink, second Utilities |
| Support URL | https://s0urced.com/de/help/openofen/, English https://s0urced.com/help/openofen/ |
| Marketing URL | https://s0urced.com/de/openofen/, English https://s0urced.com/openofen/ |
| Privacy policy | https://s0urced.com/de/privacy/#openofen, English https://s0urced.com/privacy/#openofen |
| App privacy | Data not collected |
| Age rating | No to every question |
| Content rights | No third-party content |
| Price, availability | Free. Germany, Austria, Switzerland; not mainland China |
| Trader status (EU) | Decision of the owner |
| Sign-in for the review | Not required |
| Review notes | The text above, plus the video as attachment |
| Release | Manually, after the approval |

Pictures: `npm run store-images`, then `native/store/iphone/` for the 6.9 inch display. Never name the manufacturer in any field, the keywords included.

Before submitting: the pages above are online, the imprint in the app is complete, and the build was made with "internal only" unticked.

## Google Play forms

Answers for the Play Console. The wording there may differ a little.

| Form | Answer |
|---|---|
| App or game, price | App, free. Free can never be changed to paid |
| Category | House & Home |
| Default language | German (de-DE), plus English (en-GB) |
| Privacy policy | https://s0urced.com/de/privacy/#openofen |
| App access | All functions are available without a login. Add the reviewer notes above |
| Ads | None |
| Content rating | Category "All other app types"; every question no |
| Target audience | 18 and over: the app operates an oven. Not made for children |
| Data safety | See below |
| Government, finance, health, news | No to all |
| Advertising ID | Not used |

Pictures: `native/store/play-icon-512.png`, and per language `feature-graphic.png` and the screenshots in `native/store/android/`.

### Closed test

A new personal account needs at least 12 testers who stay opted in for 14 days in a row before Google allows the public release. Testers need an Android phone and a Google account, but no oven. Text for the invitation:

> Hallo! Ich habe eine kostenlose App gebaut, mit der man den Backofen BZO 3.0 per Bluetooth bedient. Damit Google sie im Play Store freigibt, brauche ich mindestens 12 Leute, die sie 14 Tage lang testen. Du brauchst ein Android-Handy, aber keinen Ofen.
>
> 1. Schick mir die E-Mail-Adresse deines Google-Kontos.
> 2. Du bekommst von mir einen Link. Öffne ihn am Handy, nimm am Test teil und installiere die App.
> 3. Tipp in der App auf „Ohne Ofen ausprobieren“ und probiere sie an ein paar Tagen aus.
> 4. Bleib bitte mindestens 14 Tage angemeldet und lass die App so lange installiert.
>
> Sag mir gern, was dir auffällt, auch Kleinigkeiten. Die App hat keine Werbung und sammelt keine Daten. Danke!

Write down what the testers report and what was changed because of it: Google asks for that in the application for the public release.

## Data safety

No data collected, no data shared. Android permissions: Bluetooth (find and connect to the oven), notifications (baking time is over), vibration. Location is requested only up to Android 11, where the system demands it for Bluetooth scanning.
