/**
 * Simulated oven for tests, demo mode and app review. Answers byte for byte in the format
 * recorded from a real BZO 3.0. Behaviour marked "assumed" was not seen on a real oven yet.
 */
import type { Clock } from '../core/clock';
import { PROGRAMMES } from '../core/programs';
import { assertAllowedFrame, classifyFrame } from '../core/protocol';
import type { Connection, ConnectionEvents, Transport } from '../core/transport';

const REPLY_DELAY_MS = 50;
const DOOR_ABORT_MS = 30_000;

export interface SimulatorFaults {
  /** The oven receives commands but no reply arrives. */
  mute: boolean;
  /** The oven acknowledges stop but keeps baking. */
  ignoreStop: boolean;
  /** The oven acknowledges start but does nothing. */
  ignoreStart: boolean;
  /** The oven acknowledges a selection but keeps its old programme. */
  ignoreSelect: boolean;
  /** Report this state byte instead of the real one. */
  stateByte: number | null;
  /** Report this total time instead of the real one. */
  totalSeconds: number | null;
}

export class SimulatedOven implements Transport {
  readonly faults: SimulatorFaults = {
    mute: false, ignoreStop: false, ignoreStart: false, ignoreSelect: false, stateByte: null, totalSeconds: null,
  };
  readonly #clock: Clock;
  readonly #bootedAt: number;
  #index = 1;
  /** Baking when set. The bake survives a lost link, like on the real oven. */
  #endsAt: number | null = null;
  #paused: { at: number; leftMs: number } | null = null;
  #doorOpen = false;
  /** Set at the end of a programme until someone touches the oven. */
  #finished = false;
  #drop: (() => void) | null = null;

  constructor(clock: Clock) {
    this.#clock = clock;
    this.#bootedAt = clock.now();
  }

  async connect(events: ConnectionEvents): Promise<Connection> {
    if (this.#drop !== null) throw new Error('Simulated oven already has a connection');
    let open = true;
    const end = (): void => {
      open = false;
      this.#drop = null;
    };
    this.#drop = () => {
      end();
      events.onLost();
    };
    return {
      write: async (frame) => {
        assertAllowedFrame(frame);
        if (!open) throw new Error('Not connected');
        const reply = this.#handle(frame);
        if (this.faults.mute) return;
        this.#clock.after(REPLY_DELAY_MS, () => {
          if (open) events.onReply(reply);
        });
      },
      close: () => {
        if (open) end();
      },
    };
  }

  // ---------- what a person can do at the oven ----------

  selectOnOven(index: number): void {
    this.#advance();
    this.#finished = false; // assumed
    if (this.#stateByte() === 0x00) this.#index = index;
  }

  openDoor(): void {
    this.#advance();
    this.#doorOpen = true;
    this.#finished = false; // assumed
    if (this.#endsAt === null) return;
    const now = this.#clock.now();
    this.#paused = { at: now, leftMs: this.#endsAt - now };
    this.#endsAt = null;
  }

  /** The real oven goes on baking by itself as soon as the door is closed. */
  closeDoor(): void {
    this.#advance();
    this.#doorOpen = false;
    if (this.#paused === null) return;
    this.#endsAt = this.#clock.now() + this.#paused.leftMs;
    this.#paused = null;
  }

  /** Demo only: jump close to the end, so nobody has to wait for minutes. */
  skipAhead(secondsLeft: number): void {
    this.#advance();
    if (this.#endsAt === null) return;
    this.#endsAt = Math.min(this.#endsAt, this.#clock.now() + secondsLeft * 1000);
  }

  /** Walk out of range. */
  dropLink(): void {
    this.#drop?.();
  }

  // ---------- inside the oven ----------

  #handle(frame: Uint8Array): Uint8Array {
    this.#advance();
    const seq = frame[0] ?? 0;
    switch (classifyFrame(frame)) {
      case 'readStatus':
        return this.#statusReply(seq);
      case 'select':
        if (this.#stateByte() === 0x00 && !this.faults.ignoreSelect) this.#index = frame[10] ?? this.#index;
        break;
      case 'start':
        // Assumed: nothing happens while the door is open.
        if (this.#stateByte() === 0x00 && !this.#doorOpen && !this.faults.ignoreStart) {
          this.#endsAt = this.#clock.now() + this.#total() * 1000;
        }
        break;
      case 'stop':
        if (!this.faults.ignoreStop) {
          this.#toReady();
          this.#finished = false; // assumed for a finished programme
        }
        break;
      default:
        break;
    }
    return Uint8Array.of(seq, 0x01);
  }

  #advance(): void {
    const now = this.#clock.now();
    if (this.#endsAt !== null && now >= this.#endsAt) {
      this.#toReady();
      this.#finished = true;
    }
    // Assumed: state 0x00 follows after the door timeout.
    if (this.#paused !== null && now - this.#paused.at >= DOOR_ABORT_MS) this.#toReady();
  }

  #toReady(): void {
    this.#endsAt = null;
    this.#paused = null;
  }

  #stateByte(): number {
    return this.#endsAt !== null ? 0x16 : this.#paused !== null ? 0x30 : this.#finished ? 0x10 : 0x00;
  }

  #total(): number {
    return PROGRAMMES.find((p) => p.index === this.#index)?.seconds ?? 0;
  }

  #remaining(): number {
    if (this.#finished) return 0;
    const leftMs = this.#endsAt !== null ? this.#endsAt - this.#clock.now() : this.#paused?.leftMs;
    // The real oven already shows one second less in the first status after start.
    return leftMs === undefined ? this.#total() : Math.max(0, Math.ceil(leftMs / 1000) - 1);
  }

  #statusReply(seq: number): Uint8Array {
    const bytes = new Uint8Array(38);
    const view = new DataView(bytes.buffer);
    const active = this.#endsAt !== null || this.#paused !== null;
    const p = 10;
    view.setUint8(0, seq);
    view.setUint8(1, 0x18);
    view.setUint32(2, (this.#clock.now() - this.#bootedAt) >>> 0, true);
    view.setUint16(8, 0x1c, true);
    view.setUint8(p, this.faults.stateByte ?? this.#stateByte());
    view.setUint8(p + 1, active ? 0x01 : 0x00);
    view.setUint8(p + 2, active ? 0x05 : 0x01);
    const elapsed = active ? this.#total() - this.#remaining() : 0;
    view.setUint16(p + 6, Math.min(2300, 500 + elapsed * 8), true);
    view.setUint16(p + 18, 377, true);
    view.setUint16(p + 20, 329, true);
    view.setUint16(p + 22, this.#remaining(), true);
    view.setUint8(p + 25, this.#index);
    view.setUint16(p + 26, this.faults.totalSeconds ?? this.#total(), true);
    return bytes;
  }
}
