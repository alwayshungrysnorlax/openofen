/**
 * Oven state machine. Owns the safety rules around start and stop.
 * Pure: no DOM, no Bluetooth; time and transport are injected.
 */
import type { Clock } from './clock';
import { Link, LinkError } from './link';
import type { Trace } from './link';
import { indexOf, isSelectableIndex, learnIndex } from './programs';
import type { LearnedIndices, Programme, ProgrammeId } from './programs';
import { isRecognisedStatus } from './protocol';
import type { OvenStatus } from './protocol';
import type { Connection, Transport } from './transport';

export type LinkState = 'disconnected' | 'connecting' | 'connected' | 'lost';

/**
 * How the last bake ended. `unseen`: the oven was ready again after a lost link or after
 * the app slept, so nobody knows whether it finished or was stopped.
 */
export type BakeEnd = 'finished' | 'stopped' | 'ended-early' | 'unseen';

export type StartResult =
  | 'started'
  | 'not-connected'
  | 'busy'
  | 'unrecognised' // not the oven model we know: read-only
  | 'not-ready' // the oven is not in state 0x00
  | 'mismatch' // the oven reports another programme or time: offer re-learning
  | 'cancelled' // stop or disconnect came first
  | 'no-reply' // nothing was started
  | 'unconfirmed'; // start was sent, the oven did not confirm: look at the oven

export type StopResult = 'stopped' | 'unconfirmed';

export interface Snapshot {
  readonly link: LinkState;
  /** Last status the oven reported. While `link` is not `connected` this is only "last known". */
  readonly status: OvenStatus | null;
  readonly receivedAt: number;
  readonly recognised: boolean;
  readonly starting: boolean;
  readonly stopping: boolean;
  /** True from the first failed stop attempt until the oven reports ready. */
  readonly stopUnconfirmed: boolean;
  /** Start left this device and no status has arrived since: the oven may be heating. */
  readonly startPending: boolean;
  /** The last poll failed. The link may already be gone. */
  readonly stale: boolean;
  readonly end: BakeEnd | null;
  readonly endedAt: number;
  /** False if `endedAt` is only the moment when the app noticed. */
  readonly endWatched: boolean;
  readonly learning: ProgrammeId | null;
  readonly learned: LearnedIndices;
}

export const STOP_ATTEMPTS = 3;
const START_CONFIRM_READS = 3;
const START_CONFIRM_PAUSE_MS = 700;
/** A start that takes longer is dropped: the person may have walked away. */
const START_DEADLINE_MS = 5000;
/** Without a valid pairing the oven stays silent, and a person needs time to type the code. */
const FIRST_STATUS_MS = 40_000;
const LOST_AFTER_FAILED_POLLS = 3;
const FINISH_TOLERANCE_MS = 3000;
/** With a longer gap before the end nobody watched it, for example because the phone slept. */
const UNWATCHED_MS = 30_000;

const POLL_RELAXED_MS = 15_000;
const POLL_PAUSED_MS = 3000;
const POLL_FAST_MS = 1500;
const LAST_SECONDS = 15;

export function pollDelay(status: OvenStatus | null, learning: boolean): number {
  if (learning || status === null) return POLL_FAST_MS;
  switch (status.phase) {
    case 'ready': return POLL_RELAXED_MS;
    case 'baking': {
      const untilLastSeconds = (status.remainingSeconds - LAST_SECONDS) * 1000;
      return Math.min(POLL_RELAXED_MS, Math.max(POLL_FAST_MS, untilLastSeconds));
    }
    default: return POLL_PAUSED_MS;
  }
}

/** Countdown between two polls. `estimated` must be visible to the person. */
export function remaining(s: Snapshot, now: number): { seconds: number; estimated: boolean } | null {
  if (s.status === null) return null;
  const elapsed = s.status.phase === 'baking' ? Math.floor((now - s.receivedAt) / 1000) : 0;
  return {
    seconds: Math.max(0, s.status.remainingSeconds - Math.max(0, elapsed)),
    estimated: s.link !== 'connected' || s.stale,
  };
}

export const canStart = (s: Snapshot): boolean =>
  s.link === 'connected' && s.recognised && (s.status?.phase === 'ready' || s.status?.phase === 'finished') && !s.starting && !s.stopping && !s.startPending;

function sanitise(learned: LearnedIndices): LearnedIndices {
  return Object.fromEntries(
    Object.entries(learned).filter(([, index]) => isSelectableIndex(index)),
  );
}

export class Oven {
  readonly #transport: Transport;
  readonly #clock: Clock;
  readonly #trace: Trace | undefined;
  readonly #listeners = new Set<(s: Snapshot) => void>();
  #snapshot: Snapshot;
  #connection: Connection | null = null;
  #link: Link | null = null;
  /** Increases with every connect and disconnect; outdated callbacks compare against it. */
  #session = 0;
  /** Increases with every start, stop and disconnect; a pending start checks it before sending. */
  #intent = 0;
  #cancelPoll = (): void => {};
  #failedPolls = 0;
  #active = false;
  #deadline: number | null = null;
  #gap = false;
  #stop: Promise<StopResult> | null = null;
  #learnTarget: Programme | null = null;

  constructor(transport: Transport, clock: Clock, learned: LearnedIndices = {}, trace?: Trace) {
    this.#transport = transport;
    this.#clock = clock;
    this.#trace = trace;
    this.#snapshot = {
      link: 'disconnected', status: null, receivedAt: 0, recognised: false, starting: false,
      stopping: false, stopUnconfirmed: false, startPending: false, stale: false, end: null, endedAt: 0, endWatched: false, learning: null,
      learned: sanitise(learned),
    };
  }

  get snapshot(): Snapshot {
    return this.#snapshot;
  }

  subscribe(listener: (s: Snapshot) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /** Connects and reads the status. Never starts anything, also not after a lost link. */
  async connect(): Promise<void> {
    if (this.#snapshot.link === 'connecting' || this.#snapshot.link === 'connected') return;
    const session = ++this.#session;
    this.#set({ link: 'connecting' });
    try {
      let link: Link | null = null;
      const connection = await this.#transport.connect({
        onReply: (bytes) => link?.receive(bytes),
        onLost: () => {
          if (session === this.#session) this.#drop();
        },
      });
      if (session !== this.#session) {
        connection.close();
        throw new Error('Connection attempt was cancelled');
      }
      this.#connection = connection;
      this.#link = link = new Link(connection, this.#clock, this.#trace);
      await link.execute({ kind: 'hello' });
      await link.execute({ kind: 'setTime', at: new Date(this.#clock.now()) });
      const status = await this.#firstStatus(link);
      if (session !== this.#session) throw new Error('Connection attempt was cancelled');
      this.#failedPolls = 0;
      this.#accept(status, { link: 'connected' });
      this.#schedulePoll();
    } catch (error) {
      if (session === this.#session) this.#drop();
      throw error;
    }
  }

  /** Only ends the link. A baking oven keeps baking, so the last known state stays visible. */
  disconnect(): void {
    this.#drop();
  }

  /** Call when the app returns to the foreground. */
  async refresh(): Promise<void> {
    if (this.#snapshot.link === 'connected') await this.#poll();
  }

  /**
   * Must only be called from a deliberate action of a person next to the oven.
   * Sends start only after the oven itself confirmed index, total time and state 0x00.
   */
  async start(programme: Programme): Promise<StartResult> {
    const link = this.#link;
    if (link === null || this.#snapshot.link !== 'connected') return 'not-connected';
    if (this.#busy()) return 'busy';
    const intent = ++this.#intent;
    const pressedAt = this.#clock.now();
    const wanted = (): boolean => intent === this.#intent;
    const maySend = (): boolean => {
      const waited = this.#clock.now() - pressedAt;
      return wanted() && waited >= 0 && waited < START_DEADLINE_MS;
    };
    const index = indexOf(programme, this.#snapshot.learned);
    let sent = false as boolean;

    this.#cancelPoll();
    this.#set({ starting: true, learning: null });
    try {
      let before = await this.#read(link);
      if (!isRecognisedStatus(before)) return 'unrecognised';
      if (before.phase === 'finished') {
        // Like pressing the button after the end. Only state 0x00 allows a start.
        await link.execute({ kind: 'stop' }, maySend);
        before = await this.#read(link);
      }
      if (before.phase !== 'ready') return 'not-ready';

      await link.execute({ kind: 'select', index }, maySend);
      const selected = await this.#read(link);
      if (selected.phase !== 'ready') return 'not-ready';
      if (selected.programmeIndex !== index || selected.totalSeconds !== programme.seconds) return 'mismatch';

      await link.execute({ kind: 'start' }, () => {
        sent = maySend();
        if (sent) this.#set({ startPending: true, end: null });
        return sent;
      });
    } catch {
      if (!sent) return wanted() ? 'no-reply' : 'cancelled';
      // Start left this device but was not acknowledged. Ask the oven instead of guessing.
    } finally {
      if (!sent) this.#finishStart(link);
    }

    try {
      for (let read = 0; read < START_CONFIRM_READS && wanted(); read++) {
        if (read > 0) await this.#pause(START_CONFIRM_PAUSE_MS);
        try {
          const after = await this.#read(link);
          if (wanted() && after.phase === 'baking') return 'started';
        } catch {
          // Try again; the loop is bounded.
        }
      }
      return wanted() || this.#snapshot.startPending ? 'unconfirmed' : 'cancelled';
    } finally {
      this.#finishStart(link);
    }
  }

  /** The app is no longer in front of a person. A start that was not sent yet must not follow later. */
  cancelPendingStart(): void {
    if (this.#snapshot.starting && !this.#snapshot.startPending) this.#intent++;
  }

  /** Available in every connected state, including unknown ones. Overtakes a pending start. */
  stop(): Promise<StopResult> {
    this.#stop ??= this.#runStop().finally(() => {
      this.#stop = null;
    });
    return this.#stop;
  }

  /** Watch the oven while a person picks `programme` on its own buttons. Null ends learning. */
  learn(programme: Programme | null): void {
    this.#learnTarget = programme;
    this.#set({ learning: programme?.id ?? null });
    if (this.#snapshot.link === 'connected') this.#schedulePoll();
  }

  async #runStop(): Promise<StopResult> {
    this.#intent++;
    const link = this.#link;
    if (link === null) return 'unconfirmed';
    this.#cancelPoll();
    this.#set({ stopping: true });
    try {
      for (let attempt = 0; attempt < STOP_ATTEMPTS && this.#link === link; attempt++) {
        try {
          await link.execute({ kind: 'stop' });
        } catch {
          // The command may have arrived anyway. Only the state byte counts.
        }
        try {
          if ((await this.#read(link)).phase === 'ready') return 'stopped';
        } catch {
          // Next attempt.
        }
        this.#set({ stopUnconfirmed: true });
      }
      return 'unconfirmed';
    } finally {
      this.#set({ stopping: false });
      if (this.#link === link) this.#schedulePoll();
    }
  }

  /** Hanging up here would interrupt the pairing. Reading the status changes nothing on the oven. */
  async #firstStatus(link: Link): Promise<OvenStatus> {
    const until = this.#clock.now() + FIRST_STATUS_MS;
    for (;;) {
      try {
        return await link.readStatus();
      } catch (error) {
        const silent = error instanceof LinkError && error.code === 'timeout';
        if (!silent || this.#clock.now() >= until) throw error;
      }
    }
  }

  #finishStart(link: Link): void {
    this.#set({ starting: false });
    if (this.#link === link && !this.#snapshot.stopping) this.#schedulePoll();
  }

  #pause(ms: number): Promise<void> {
    return new Promise((resolve) => this.#clock.after(ms, resolve));
  }

  async #read(link: Link): Promise<OvenStatus> {
    const status = await link.readStatus();
    if (this.#link === link) {
      this.#failedPolls = 0;
      this.#accept(status);
    }
    return status;
  }

  #accept(status: OvenStatus, extra: Partial<Snapshot> = {}): void {
    const now = this.#clock.now();
    let end = this.#snapshot.end;
    let { endedAt, endWatched } = this.#snapshot;
    const watched = !this.#gap && (this.#deadline ?? now) - this.#snapshot.receivedAt <= UNWATCHED_MS;
    if (status.phase === 'ready') {
      if (this.#active || (this.#gap && this.#snapshot.startPending)) {
        const elapsed = this.#deadline !== null && now >= this.#deadline - FINISH_TOLERANCE_MS;
        if (this.#snapshot.stopping) end = 'stopped';
        else if (this.#gap || (!watched && (elapsed || this.#deadline === null))) end = 'unseen';
        else end = elapsed ? 'finished' : 'ended-early';
        endedAt = now;
        endWatched = watched;
      }
      this.#active = false;
      this.#deadline = null;
    } else if (status.phase === 'finished') {
      // The oven says so itself, whether or not the app was watching.
      if (this.#active || end !== 'finished') {
        endWatched = this.#active && watched;
        endedAt = now;
      }
      end = 'finished';
      this.#active = false;
      this.#deadline = null;
    } else {
      end = null;
      this.#active = true;
      if (status.phase === 'baking') this.#deadline = now + status.remainingSeconds * 1000;
      if (status.phase === 'paused') this.#deadline = null;
    }
    this.#gap = false;

    let { learned, learning } = this.#snapshot;
    if (this.#learnTarget !== null && status.phase === 'ready') {
      const index = learnIndex(this.#learnTarget, status);
      if (index !== null) {
        learned = { ...learned, [this.#learnTarget.id]: index };
        learning = null;
        this.#learnTarget = null;
      }
    }
    this.#set({
      ...extra, status, receivedAt: now, recognised: isRecognisedStatus(status), end, endedAt, endWatched, learned, learning,
      startPending: false, stale: false,
      stopUnconfirmed: status.phase === 'ready' ? false : this.#snapshot.stopUnconfirmed,
    });
  }

  #schedulePoll(): void {
    this.#cancelPoll();
    const { status, learning, startPending, stale } = this.#snapshot;
    const delay = startPending || stale ? POLL_FAST_MS : pollDelay(status, learning !== null);
    this.#cancelPoll = this.#clock.after(delay, () => void this.#poll());
  }

  async #poll(): Promise<void> {
    const link = this.#link;
    // Start and stop read the status themselves and restart polling when they are done.
    if (link === null || this.#busy()) return;
    this.#cancelPoll();
    try {
      await this.#read(link);
    } catch {
      // A start or stop was pressed meanwhile. It needs the link and judges the oven itself.
      if (this.#link !== link || this.#busy()) return;
      this.#set({ stale: true });
      if (++this.#failedPolls >= LOST_AFTER_FAILED_POLLS) return this.#drop();
    }
    if (this.#link === link && !this.#busy()) this.#schedulePoll();
  }

  #busy(): boolean {
    return this.#snapshot.starting || this.#snapshot.stopping;
  }

  #drop(): void {
    this.#session++;
    this.#intent++;
    this.#cancelPoll();
    this.#failedPolls = 0;
    this.#learnTarget = null;
    const link = this.#link;
    const connection = this.#connection;
    this.#link = null;
    this.#connection = null;
    link?.close();
    connection?.close();
    const { stopping, startPending } = this.#snapshot;
    const stopUnconfirmed = this.#snapshot.stopUnconfirmed || stopping;
    // Whenever the oven could be heating, say so instead of showing a harmless "not connected".
    if (this.#active || startPending || stopUnconfirmed) {
      this.#gap = true;
      this.#set({ link: 'lost', learning: null, stopUnconfirmed });
    } else {
      this.#set({ link: 'disconnected', status: null, recognised: false, learning: null });
    }
  }

  #set(patch: Partial<Snapshot>): void {
    this.#snapshot = { ...this.#snapshot, ...patch };
    for (const listener of this.#listeners) listener(this.#snapshot);
  }
}
