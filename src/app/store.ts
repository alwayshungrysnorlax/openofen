/** App state. Connects the oven core with settings and the screen. No DOM access here. */
import { batch, computed, signal } from '@preact/signals';
import type { Clock } from '../core/clock';
import type { Diagnostics } from '../core/diagnostics';
import { Oven } from '../core/oven';
import { LinkError } from '../core/link';
import type { Snapshot, StartResult } from '../core/oven';
import { PROGRAMMES } from '../core/programs';
import type { Programme, ProgrammeId } from '../core/programs';
import type { Transport } from '../core/transport';
import { SimulatedOven } from '../transport/simulator';
import { loadSettings, saveSettings } from './settings';
import type { KeyValue, Settings } from './settings';

export const REBAKE_WINDOW_MS = 5 * 60_000;
/** Nobody presses stop and wants to start again right away. A second barrier behind the start button. */
const START_LOCK_MS = 1000;
/** The oven greets us but never tells its status: most likely the pairing is no longer valid. */
const PAIRING_SUSPECT_AFTER = 2;
const RECONNECT_DELAYS_MS = [1500, 4000, 8000, 15_000];

/** What the app has to say apart from the plain oven state. Each is a text group in i18n. */
export type Notice =
  | 'stopped' | 'ended-early' | 'unseen' | 'learned'
  | Exclude<StartResult, 'started' | 'busy' | 'cancelled'>
  | 'connect-unavailable' | 'connect-switched-off' | 'connect-permission' | 'connect-no-device'
  | 'connect-failed' | 'connect-timeout' | 'connect-pairing';

/** What the main screen shows. Derived from the snapshot, never set by hand. */
export type Screen = 'offline' | 'connecting' | 'ready' | 'baking' | 'paused' | 'unknown' | 'done';

export interface RealTransport extends Transport {
  readonly knowsDevice: boolean;
  forget(): void;
}

const programmeById = (id: ProgrammeId): Programme => {
  const found = PROGRAMMES.find((p) => p.id === id);
  if (found === undefined) throw new Error('Unknown programme');
  return found;
};

export function screenOf(s: Snapshot, now: number, doneDismissedAt: number): Screen {
  if (s.status === null) return s.link === 'connecting' ? 'connecting' : 'offline';
  const { phase } = s.status;
  if (phase !== 'ready' && phase !== 'finished') return phase;
  // "Ready" is outdated: the oven may be heating, or a stop was never confirmed.
  if (s.startPending && (!s.starting || s.link !== 'connected')) return 'unknown';
  if (s.stopUnconfirmed && s.link !== 'connected') return 'unknown';
  if (s.link !== 'connected') return s.link === 'connecting' ? 'connecting' : 'offline';
  const recent = phase === 'finished' || now - s.endedAt < REBAKE_WINDOW_MS;
  const showDone = s.end === 'finished' && recent && s.endedAt > doneDismissedAt;
  return showDone ? 'done' : 'ready';
}

function noticeForConnectError(error: unknown): Notice {
  const code = error instanceof Error && 'code' in error ? String(error.code) : '';
  switch (code) {
    case 'unavailable': return 'connect-unavailable';
    case 'switched-off': return 'connect-switched-off';
    case 'permission': return 'connect-permission';
    case 'no-device': return 'connect-no-device';
    case 'timeout': return 'connect-timeout';
    default: return 'connect-failed';
  }
}

export class Store {
  readonly settings;
  readonly snapshot;
  readonly demo = signal(false);
  readonly notice = signal<Notice | null>(null);
  readonly selected;
  readonly now;
  readonly screen;

  readonly #clock: Clock;
  readonly #storage: KeyValue;
  readonly #diagnostics: Diagnostics;
  readonly #real: RealTransport;
  readonly #doneDismissedAt = signal(0);
  #oven: Oven;
  #simulator: SimulatedOven | null = null;
  #unsubscribe = (): void => undefined;
  #cancelReconnect = (): void => undefined;
  #reconnects = 0;
  #brokenHandshakes = 0;
  /** The person ended the link on purpose: do not bring it back. */
  #endedByPerson = false;
  #visible = true;
  #stopPressedAt = -Infinity;

  constructor(deps: { clock: Clock; storage: KeyValue; real: RealTransport; diagnostics: Diagnostics; settings?: Settings }) {
    this.#clock = deps.clock;
    this.#storage = deps.storage;
    this.#real = deps.real;
    this.#diagnostics = deps.diagnostics;
    this.settings = signal(deps.settings ?? loadSettings(deps.storage));
    this.selected = signal<ProgrammeId>(this.settings.value.lastProgramme);
    this.now = signal(deps.clock.now());
    this.#oven = this.#createOven(this.#real, true);
    this.snapshot = signal(this.#oven.snapshot);
    this.screen = computed(() => screenOf(this.snapshot.value, this.now.value, this.#doneDismissedAt.value));
    this.#use(this.#oven);
  }

  get diagnosticsText(): string {
    return this.#diagnostics.text();
  }

  get canReconnectSilently(): boolean {
    return this.#real.knowsDevice;
  }

  updateSettings(patch: Partial<Settings>): void {
    this.settings.value = { ...this.settings.value, ...patch };
    saveSettings(this.#storage, this.settings.value);
  }

  /** Call about four times a second while visible. */
  tick(): void {
    this.now.value = this.#clock.now();
  }

  // ---------- connection ----------

  /** App start. Reconnects to a known oven, which never starts anything. */
  async resume(): Promise<void> {
    if (this.#real.knowsDevice && this.settings.value.introduced) await this.connect();
  }

  async connect(): Promise<void> {
    if (this.demo.value) this.leaveDemo();
    this.#cancelReconnect();
    this.#endedByPerson = false;
    this.notice.value = null;
    const oven = this.#oven;
    try {
      await oven.connect();
      this.#reconnects = 0;
      this.#brokenHandshakes = 0;
      this.updateSettings({ introduced: true });
    } catch (error) {
      if (oven !== this.#oven) return;
      // May have changed while waiting, which the compiler cannot see.
      if (this.#endedByPerson as boolean) return;
      if (error instanceof LinkError) this.#brokenHandshakes++;
      const notice = this.#brokenHandshakes >= PAIRING_SUSPECT_AFTER ? 'connect-pairing' : noticeForConnectError(error);
      this.#diagnostics.event(notice);
      if (oven.snapshot.link === 'lost') this.#scheduleReconnect();
      else if (!(error instanceof Error && error.message.includes('cancelled'))) this.notice.value = notice;
    }
  }

  disconnect(): void {
    this.#cancelReconnect();
    this.#endedByPerson = true;
    this.#oven.disconnect();
  }

  forgetOven(): void {
    this.leaveDemo();
    this.disconnect();
    this.#real.forget();
    this.updateSettings({ introduced: false, learned: {}, deviceId: null });
    this.#use(this.#createOven(this.#real, true));
    this.notice.value = null;
  }

  setVisible(visible: boolean): void {
    this.#visible = visible;
    if (!visible) return this.#oven.cancelPendingStart();
    this.tick();
    const { link } = this.#oven.snapshot;
    if (link === 'connected') void this.#oven.refresh();
    else if (link === 'lost') {
      this.#reconnects = 0;
      this.#scheduleReconnect();
    }
  }

  // ---------- demo ----------

  startDemo(): void {
    this.disconnect();
    this.#simulator = new SimulatedOven(this.#clock);
    batch(() => {
      this.demo.value = true;
      this.notice.value = null;
      this.#use(this.#createOven(this.#simulator as SimulatedOven, false));
    });
    void this.#oven.connect();
  }

  leaveDemo(): void {
    if (!this.demo.value) return;
    this.#oven.disconnect();
    this.#simulator = null;
    batch(() => {
      this.demo.value = false;
      this.notice.value = null;
      this.#use(this.#createOven(this.#real, true));
    });
  }

  demoAction(action: 'skip' | 'open-door' | 'close-door'): void {
    if (this.#simulator === null) return;
    if (action === 'skip') this.#simulator.skipAhead(6);
    if (action === 'open-door') this.#simulator.openDoor();
    if (action === 'close-door') this.#simulator.closeDoor();
    void this.#oven.refresh();
  }

  // ---------- baking ----------

  select(id: ProgrammeId): void {
    this.selected.value = id;
    this.notice.value = null;
  }

  /** Only called by the hold button or its confirmation step. */
  async start(id: ProgrammeId): Promise<void> {
    if (Math.abs(this.#clock.now() - this.#stopPressedAt) < START_LOCK_MS) return;
    this.notice.value = null;
    const oven = this.#oven;
    const result = await oven.start(programmeById(id));
    if (oven !== this.#oven) return;
    this.#diagnostics.event(`start ${id}: ${result}`);
    if (result === 'started') {
      // Re-baking is the exception. Next time the usual programme is chosen again.
      if (id === 'rebake') this.selected.value = this.settings.value.lastProgramme;
      else if (!this.demo.value) this.updateSettings({ lastProgramme: id });
    } else if (result !== 'busy' && result !== 'cancelled') {
      this.notice.value = result;
    }
  }

  async stop(): Promise<void> {
    this.#stopPressedAt = this.#clock.now();
    const oven = this.#oven;
    const result = await oven.stop();
    if (oven !== this.#oven) return;
    this.#diagnostics.event(`stop: ${result}`);
    // The unconfirmed case is shown from the snapshot, already after the first failed attempt.
    if (result === 'stopped') this.notice.value = 'stopped';
  }

  dismissDone(): void {
    this.#doneDismissedAt.value = this.#clock.now();
  }

  dismissNotice(): void {
    this.notice.value = null;
  }

  learn(id: ProgrammeId | null): void {
    this.notice.value = null;
    this.#oven.learn(id === null ? null : programmeById(id));
  }

  // ---------- internals ----------

  #createOven(transport: Transport, real: boolean): Oven {
    return new Oven(transport, this.#clock, real ? this.settings.value.learned : {}, (direction, bytes) => {
      if (real) this.#diagnostics.frame(direction, bytes);
    });
  }

  #use(oven: Oven): void {
    this.#unsubscribe();
    this.#oven = oven;
    this.snapshot.value = oven.snapshot;
    this.#unsubscribe = oven.subscribe((s) => this.#onSnapshot(s));
  }

  #onSnapshot(s: Snapshot): void {
    const before = this.snapshot.value;
    batch(() => {
      this.now.value = this.#clock.now();
      this.snapshot.value = s;
      if (s.end !== before.end && (s.end === 'ended-early' || s.end === 'unseen')) this.notice.value = s.end;
      if (s.status !== null && s.status.phase !== 'ready' && before.status?.phase === 'ready') this.notice.value = null;
      if (s.learned !== before.learned && !this.demo.value) {
        this.updateSettings({ learned: s.learned });
        this.notice.value = 'learned';
      }
    });
    if (s.link !== before.link) this.#diagnostics.event(s.link);
    if (s.link === 'lost' && before.link === 'connected') {
      this.#reconnects = 0;
      this.#scheduleReconnect();
    }
  }

  /** Only restores the view of a baking oven. After a few tries the person has to tap. */
  #scheduleReconnect(): void {
    this.#cancelReconnect();
    const delay = RECONNECT_DELAYS_MS[this.#reconnects];
    if (delay === undefined || this.#endedByPerson || !this.#visible || this.demo.value || !this.#real.knowsDevice) return;
    this.#reconnects++;
    this.#cancelReconnect = this.#clock.after(delay, () => {
      if (this.#oven.snapshot.link === 'lost') void this.connect();
    });
  }
}
