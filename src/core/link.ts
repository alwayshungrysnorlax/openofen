import type { Clock } from './clock';
import { decodeReply, encodeCommand } from './protocol';
import type { Command, OvenStatus, Reply } from './protocol';
import type { Connection } from './transport';

export const REPLY_TIMEOUT_MS = 2500;

export type LinkErrorCode = 'timeout' | 'closed' | 'write-failed' | 'rejected' | 'bad-reply';

export class LinkError extends Error {
  readonly code: LinkErrorCode;
  constructor(code: LinkErrorCode) {
    super(code);
    this.name = 'LinkError';
    this.code = code;
  }
}

/** Sees every frame that is sent or received. For diagnostics only. */
export type Trace = (direction: '>' | '<', bytes: Uint8Array) => void;

interface Job {
  readonly command: Command;
  /** Checked at the last moment before sending. */
  readonly stillWanted: () => boolean;
  readonly resolve: (reply: Reply) => void;
  readonly reject: (error: LinkError) => void;
}

/** One command in flight at a time; replies are matched by sequence number. */
export class Link {
  readonly #connection: Connection;
  readonly #clock: Clock;
  readonly #trace: Trace;
  readonly #queue: Job[] = [];
  #inFlight: { seq: number; settle: (outcome: Reply | LinkError) => void } | null = null;
  #seq = 0;
  #closed = false;

  constructor(connection: Connection, clock: Clock, trace: Trace = () => undefined) {
    this.#connection = connection;
    this.#clock = clock;
    this.#trace = trace;
  }

  /** Feed bytes from the oven. Anything unexpected is ignored; the command then times out. */
  receive(bytes: Uint8Array): void {
    this.#trace('<', bytes);
    const reply = decodeReply(bytes);
    if (reply.kind === 'invalid' || reply.seq !== this.#inFlight?.seq) return;
    this.#inFlight.settle(reply);
  }

  /** Reject everything that is waiting. Nothing queued may be sent on a later connection. */
  close(): void {
    this.#closed = true;
    for (const job of this.#queue.splice(0)) job.reject(new LinkError('closed'));
    this.#inFlight?.settle(new LinkError('closed'));
  }

  async readStatus(): Promise<OvenStatus> {
    const reply = await this.#enqueue({ kind: 'readStatus' });
    if (reply.kind !== 'status') throw new LinkError(reply.kind === 'rejected' ? 'rejected' : 'bad-reply');
    return reply.status;
  }

  async execute(
    command: Exclude<Command, { kind: 'readStatus' }>,
    stillWanted: () => boolean = () => true,
  ): Promise<void> {
    const reply = await this.#enqueue(command, stillWanted);
    if (reply.kind !== 'ack') throw new LinkError(reply.kind === 'rejected' ? 'rejected' : 'bad-reply');
  }

  #enqueue(command: Command, stillWanted: () => boolean = () => true): Promise<Reply> {
    return new Promise((resolve, reject) => {
      if (this.#closed) return reject(new LinkError('closed'));
      const job: Job = { command, stillWanted, resolve, reject };
      // Stop overtakes everything that has not been sent yet.
      if (command.kind === 'stop') this.#queue.unshift(job);
      else this.#queue.push(job);
      this.#pump();
    });
  }

  #pump(): void {
    if (this.#inFlight !== null) return;
    const job = this.#queue.shift();
    if (job === undefined) return;
    if (!job.stillWanted()) {
      job.reject(new LinkError('closed'));
      return this.#pump();
    }
    const seq = this.#seq;
    let cancelTimeout = (): void => {};
    let settled = false;
    const settle = (outcome: Reply | LinkError): void => {
      if (settled) return;
      settled = true;
      cancelTimeout();
      this.#inFlight = null;
      if (outcome instanceof LinkError) job.reject(outcome);
      else job.resolve(outcome);
      this.#pump();
    };
    let frame;
    try {
      frame = encodeCommand(seq, job.command);
    } catch {
      job.reject(new LinkError('write-failed'));
      return this.#pump();
    }
    // Wrapping after 255 is an assumption; see docs/PROTOCOL.md.
    this.#seq = (seq + 1) & 255;
    this.#inFlight = { seq, settle };
    cancelTimeout = this.#clock.after(REPLY_TIMEOUT_MS, () => settle(new LinkError('timeout')));
    this.#trace('>', frame);
    this.#connection.write(frame).catch(() => settle(new LinkError('write-failed')));
  }
}
