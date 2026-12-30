# Hardware test

To be done by the owner on the real oven in milestones 2 to 4. Stay next to the oven the whole time and keep the mains plug within reach. Close every other app that talks to the oven.

Date: ____ · Build: ____ · Phone/browser: ____ · Oven firmware (if shown): ____

| # | Test | Expected | Result |
|---|---|---|---|
| 1 | Pair with a new device | Oven displays a code; connected afterwards; clock on the oven is right | |
| 2 | Close and reopen the app | Reconnects (web: browser picker); nothing starts | |
| 3 | Start and stop each of the 9 programmes (re-bake, 00, 01, 02, 03, 04, 06, 07, 12) | Oven shows the chosen programme and time; "stopped" only when it really stopped | |
| 4 | Open the door while baking, close it after 10 s | App shows open door, countdown frozen until the oven goes on by itself. **Note the state byte after each step** | |
| 5 | Open the door for more than 30 s | **Note the state byte afterwards.** App does not say "done" | |
| 6 | Full bake to the end | App says done within 3 s. **Note every state byte until ready** | |
| 7 | Re-bake after done | One more minute, only after holding the button | |
| 8 | Walk out of range while baking, come back | "Last known", estimate, hint that the oven keeps baking; correct time after reconnecting | |
| 9 | Kill the app while baking, reopen | Oven keeps baking; app shows the right time | |
| 10 | Stop out of range | Full-width warning, never "stopped" | |
| 11 | Stay connected for more than 256 commands | Still connected and correct. **Note what happens after sequence number 255** | |
| 12 | Android and iPhone: lock the screen while baking | Notification at the end, on Android possibly a little late. Phone was not connected to the internet for this test | |
| 13 | Say no to Bluetooth, later no to notifications | Clear explanation; baking works without notifications | |
| 14 | Hold the start button and slide off, or lock the phone meanwhile | Nothing starts | |
| 15 | VoiceOver/TalkBack: choose, start, stop | Start through a confirmation, stop with one action | |
| 16 | Press Start/Stop on the oven while the app is connected | App follows at the next poll | |

## Results so far

- 2026-12-30, iPhone, TestFlight 0.1.0 (2): the owner reports that connecting, stop, re-bake right after the end, the notification on the locked phone, the open door and walking out of range all worked. No log or state bytes were noted. The other rows are open.

Attach the redacted log and transfer new findings to `PROTOCOL.md`, new frames to `tests/fixtures/`.
