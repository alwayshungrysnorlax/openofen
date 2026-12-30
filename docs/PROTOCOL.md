# Bluetooth LE protocol of the BZO 3.0

Observed on the author's own oven in December 2026 and confirmed by controlling that oven. One unit only. *Assumed* marks interpretations that still need a check on hardware. Recorded frames: [`tests/fixtures/fixtures.json`](../tests/fixtures/fixtures.json).

## Connection

- Advertised name `Backs3`; the GATT device name is `Backs3.0`.
- Service `01FF0100-BA5E-F4EE-5CA1-EB1E5E4B1CE0`, the documented "Wireless UART" service by NXP.

| Characteristic | Properties | Use |
|---|---|---|
| `01FF0101-…` | write without response | commands |
| `01FF0102-…` | read, notify | replies |
| `01FF0103-…` | read, notify | unused, meaning unknown |
| `01FF0104-…` | read | unused, meaning unknown |

- Pairing uses bonding and a passkey: the oven displays a code that is typed in on the phone or computer.
- Without a valid pairing the oven still acknowledges hello and set time, but does not answer the status request, or it drops the link. Seen once on the real oven, right after it was switched on.
- Order: connect → enable notifications on `0102` → hello → set time → read status.
- The oven never reports anything by itself. The status has to be polled.

## Commands

`seq(1) op(1) group(1) 00 00 id(1) 00 00 length(2, LE) data`

`seq` starts at 0 on every connection and increases by one. `op` is `19` for write and `18` for read. A write is acknowledged with `seq 01`.

| Purpose | Bytes (hex) |
|---|---|
| Hello | `00 08`, answered by `00 01` |
| Set time | `seq 19 01 00 00 8E 00 00 04 00` + uint32 LE, seconds since 2000-01-01 in local time |
| Read status | `seq 18 00 00 00 14 00 00 00 00` |
| Select programme | `seq 19 00 00 00 84 00 00 01 00` + index |
| Start | `seq 19 00 00 00 87 00 00 00 00` |
| Stop | `seq 19 00 00 00 89 00 00 00 00` |

After a stop the state is `00` and the remaining time is reset. Stop also works while paused.

When the door is opened while baking and closed again, the oven goes on by itself, without a button press or a command (seen on the real oven).

OpenOfen sends nothing but these six commands.

## Programmes

| Index | Programme | Seconds | Evidence |
|---|---|---|---|
| 0 | re-bake | 60 | started from an app |
| 1 | 00 | 360 | started from an app |
| 2 | 01 | 390 | started from an app |
| 3 | 02 | 510 | started from an app |
| 4 | 03 | 790 | index assumed, time from the manual |
| 5 | 04 | 1170 | index assumed, time from the manual |
| 7 | 06 | 1620 | index assumed, time from the manual |
| 8 | 07 | 2700 | started from an app |
| 9 | 12 | 750 | seen in the status |

Index 6 would be programme 05, which the manual does not list. It is never used. When a programme is chosen on the oven, the status shows its index and time, so an app can learn indices.

## Status reply, 38 bytes

`seq 18`, uptime in ms (uint32 LE), `00 00`, payload length `1C 00`, then 28 bytes:

| Offset | Meaning |
|---|---|
| 0 | State: `00` ready, `16` baking, `10` programme finished (remaining time 0, seen after a full bake), `30` paused (remaining time stands still; door open is assumed) |
| 6–7 | uint16 LE × 0.1 °C, chamber temperature assumed |
| 18–19, 20–21 | uint16 LE, about 377 and 329 on a warm oven, 251 and 191 on a cold one, so probably temperatures × 0.1 °C |
| 22–23 | uint16 LE, remaining seconds |
| 25 | selected programme index |
| 26–27 | uint16 LE, total seconds |

The other bytes are unknown.

## Not verified on hardware yet

- How state `10` ends by itself. Stop ends it: on 2026-12-30 a re-bake right after the end worked on the real oven, and the app starts only after stop led to `00`
- What the state byte really says when the door is opened, and after it was open for more than 30 seconds
- Reconnecting while baking
- `seq` after 255. The code assumes that it wraps to 0
- Starting programmes 03, 04 and 06 from an app
