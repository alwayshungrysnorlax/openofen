import { classifyFrame, decodeReply } from './protocol';

/**
 * Log for bug reports. Holds protocol frames and fixed words only. Never pass device ids,
 * addresses, names or error messages from the system: those can contain identifiers.
 */
const MAX_LINES = 300;

const hex = (bytes: Uint8Array): string => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join(' ');

export class Diagnostics {
  readonly #lines: string[] = [];
  readonly #now: () => Date;
  #lastStatus = '';

  constructor(now: () => Date) {
    this.#now = now;
  }

  event(word: string): void {
    this.#add(`# ${word}`);
  }

  frame(direction: '>' | '<', bytes: Uint8Array): void {
    // Status polls repeat all the time. Keep them only when state, programme or total time changed.
    if (bytes[1] === 0x18) {
      if (direction === '>') return;
      const key = [bytes.length, bytes[10], bytes[35], bytes[36], bytes[37]].join();
      if (key === this.#lastStatus) return;
      this.#lastStatus = key;
    }
    // Nobody knows what an unknown oven puts into a frame we cannot read.
    if (direction === '<' && decodeReply(bytes).kind === 'invalid') {
      this.#add(`< unreadable, ${bytes.length} bytes, type ${hex(bytes.subarray(1, 2))}`);
      return;
    }
    if (direction === '>' && classifyFrame(bytes) === 'setTime') {
      this.#add(`> ${hex(bytes.subarray(0, 10))} (time)`);
      return;
    }
    this.#add(`${direction} ${hex(bytes)}`);
  }

  text(): string {
    return this.#lines.join('\n');
  }

  #add(line: string): void {
    this.#lines.push(`${this.#now().toTimeString().slice(0, 8)} ${line}`);
    if (this.#lines.length > MAX_LINES) this.#lines.shift();
  }
}
