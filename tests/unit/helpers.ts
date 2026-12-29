import type { Clock } from '../../src/core/clock';
import { PROGRAMMES } from '../../src/core/programs';
import type { Programme, ProgrammeId } from '../../src/core/programs';
import type { Command, Frame } from '../../src/core/protocol';
import { classifyFrame } from '../../src/core/protocol';
import type { Transport } from '../../src/core/transport';

export const bytes = (hex: string): Uint8Array => Uint8Array.from(Buffer.from(hex, 'hex'));
export const hex = (b: Uint8Array): string => Buffer.from(b).toString('hex');

export const programme = (id: ProgrammeId): Programme => {
  const found = PROGRAMMES.find((p) => p.id === id);
  if (found === undefined) throw new Error(`No programme ${id}`);
  return found;
};

/** Deterministic clock: time moves only through `advance`, promises settle in between. */
export class TestClock implements Clock {
  #now = new Date(2026, 11, 27, 21, 14, 47).getTime();
  #timers = new Set<{ at: number; fn: () => void }>();

  now(): number {
    return this.#now;
  }

  after(ms: number, fn: () => void): () => void {
    const timer = { at: this.#now + ms, fn };
    this.#timers.add(timer);
    return () => this.#timers.delete(timer);
  }

  async advance(ms: number): Promise<void> {
    const target = this.#now + ms;
    await flush();
    for (;;) {
      const next = [...this.#timers].filter((t) => t.at <= target).sort((a, b) => a.at - b.at)[0];
      if (next === undefined) break;
      this.#timers.delete(next);
      this.#now = Math.max(this.#now, next.at);
      next.fn();
      await flush();
    }
    this.#now = target;
  }

  /** The phone sleeps: time passes, but no timer runs. */
  sleep(ms: number): void {
    this.#now += ms;
  }

  /** Advance until the promise settles, so tests do not depend on exact delays. */
  async run<T>(promise: Promise<T>, limitMs = 60_000): Promise<T> {
    let done = false as boolean;
    const mark = () => (done = true);
    promise.then(mark, mark);
    for (let t = 0; t < limitMs; t += 10) {
      await this.advance(10);
      if (done) return promise;
    }
    throw new Error('Promise did not settle');
  }
}

const flush = async (): Promise<void> => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};

/** Wraps a transport and records which commands were really sent. */
export function recorded(inner: Transport): { transport: Transport; sent: Command['kind'][]; frames: Frame[] } {
  const sent: Command['kind'][] = [];
  const frames: Frame[] = [];
  return {
    sent,
    frames,
    transport: {
      async connect(events) {
        const connection = await inner.connect(events);
        return {
          close: () => connection.close(),
          write: (frame) => {
            const kind = classifyFrame(frame);
            if (kind === null) throw new Error('Forbidden frame');
            sent.push(kind);
            frames.push(frame);
            return connection.write(frame);
          },
        };
      },
    },
  };
}
