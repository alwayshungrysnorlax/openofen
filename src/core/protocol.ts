/**
 * Wire protocol of the BZO 3.0. Pure: no DOM, no Bluetooth.
 *
 * SAFETY: this file is the single allowlist of what may ever reach the oven.
 * `encodeCommand` is the only way to build a frame, and every transport calls
 * `assertAllowedFrame` again right before writing.
 */
import { isKnownDuration, isSelectableIndex } from './programs';

const uuid = (short: string): string => `01ff01${short}-ba5e-f4ee-5ca1-eb1e5e4b1ce0`;

export const ADVERTISED_NAME = 'Backs3';
export const SERVICE_UUID = uuid('00');
/** Write without response. The only characteristic this project ever writes to. */
export const COMMAND_CHARACTERISTIC_UUID = uuid('01');
/** Notify: replies. */
export const REPLY_CHARACTERISTIC_UUID = uuid('02');

export type Command =
  | { readonly kind: 'hello' }
  | { readonly kind: 'setTime'; readonly at: Date }
  | { readonly kind: 'readStatus' }
  | { readonly kind: 'select'; readonly index: number }
  | { readonly kind: 'start' }
  | { readonly kind: 'stop' };

declare const allowed: unique symbol;
/** Bytes that passed the allowlist. Cannot be created outside this file without a cast. */
export type Frame = Uint8Array<ArrayBuffer> & { readonly [allowed]: true };

const OP_READ = 0x18;
const OP_WRITE = 0x19;
const EPOCH_2000 = Date.UTC(2000, 0, 1) / 1000;

/** `op group 00 00 id 00 00 len 00`: everything after the sequence number and before the data. */
const HEADERS = {
  setTime: [OP_WRITE, 0x01, 0, 0, 0x8e, 0, 0, 4, 0],
  readStatus: [OP_READ, 0x00, 0, 0, 0x14, 0, 0, 0, 0],
  select: [OP_WRITE, 0x00, 0, 0, 0x84, 0, 0, 1, 0],
  start: [OP_WRITE, 0x00, 0, 0, 0x87, 0, 0, 0, 0],
  stop: [OP_WRITE, 0x00, 0, 0, 0x89, 0, 0, 0, 0],
} as const;

/** Which allowlisted command these bytes are, or null if they are anything else. */
export function classifyFrame(bytes: Uint8Array): Command['kind'] | null {
  if (bytes.length === 2) return bytes[1] === 0x08 ? 'hello' : null;
  for (const kind of ['setTime', 'readStatus', 'select', 'start', 'stop'] as const) {
    const header = HEADERS[kind];
    if (bytes.length !== 1 + header.length + header[7]) continue;
    if (!header.every((byte, i) => bytes[i + 1] === byte)) continue;
    if (kind === 'select' && !isSelectableIndex(bytes[10] ?? -1)) return null;
    return kind;
  }
  return null;
}

export function assertAllowedFrame(bytes: Uint8Array): void {
  if (classifyFrame(bytes) === null) throw new Error('Blocked: frame is not on the allowlist');
}

/** Seconds since 2000-01-01 of the local wall clock, little endian. */
function encodeLocalTime(d: Date): number[] {
  const local = Date.UTC(
    d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds(),
  );
  const s = local / 1000 - EPOCH_2000;
  if (!Number.isInteger(s) || s < 0 || s > 0xffffffff) throw new RangeError('Time out of range');
  return [s & 255, (s >>> 8) & 255, (s >>> 16) & 255, (s >>> 24) & 255];
}

export function encodeCommand(seq: number, command: Command): Frame {
  if (!Number.isInteger(seq) || seq < 0 || seq > 255) throw new RangeError('Sequence out of range');
  let body: readonly number[];
  switch (command.kind) {
    case 'hello':
      body = [0x08];
      break;
    case 'setTime':
      body = [...HEADERS.setTime, ...encodeLocalTime(command.at)];
      break;
    case 'select':
      // Check before the conversion to bytes: 257 would silently become 1.
      if (!isSelectableIndex(command.index)) throw new RangeError('Unknown programme index');
      body = [...HEADERS.select, command.index];
      break;
    default:
      body = HEADERS[command.kind];
  }
  const bytes = Uint8Array.of(seq, ...body);
  assertAllowedFrame(bytes);
  return bytes as Frame;
}

// ---------- replies: every byte is treated as hostile ----------

/** `finished`: the programme ran to its end and nobody has touched the oven since. */
export type Phase = 'ready' | 'baking' | 'paused' | 'finished' | 'unknown';

export interface OvenStatus {
  readonly phase: Phase;
  readonly stateByte: number;
  readonly uptimeMs: number;
  /** Probably the chamber temperature; not verified. */
  readonly temperatureC: number;
  readonly remainingSeconds: number;
  readonly programmeIndex: number;
  readonly totalSeconds: number;
}

export type Reply =
  | { readonly kind: 'ack'; readonly seq: number }
  | { readonly kind: 'rejected'; readonly seq: number; readonly code: number }
  | { readonly kind: 'status'; readonly seq: number; readonly status: OvenStatus }
  | { readonly kind: 'invalid'; readonly reason: 'length' | 'type' | 'header' };

const STATUS_LENGTH = 38;
const STATUS_PAYLOAD_LENGTH = 0x1c;

export function phaseOf(stateByte: number): Phase {
  switch (stateByte) {
    case 0x00: return 'ready';
    case 0x10: return 'finished';
    case 0x16: return 'baking';
    case 0x30: return 'paused';
    default: return 'unknown';
  }
}

/** Never throws, whatever the bytes are. */
export function decodeReply(bytes: Uint8Array): Reply {
  if (bytes.length === 2) {
    const [seq = 0, code = 0] = bytes;
    return code === 0x01 ? { kind: 'ack', seq } : { kind: 'rejected', seq, code };
  }
  if (bytes.length !== STATUS_LENGTH) return { kind: 'invalid', reason: 'length' };
  if (bytes[1] !== OP_READ) return { kind: 'invalid', reason: 'type' };
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint16(6, true) !== 0 || view.getUint16(8, true) !== STATUS_PAYLOAD_LENGTH) {
    return { kind: 'invalid', reason: 'header' };
  }
  const payload = 10;
  const stateByte = view.getUint8(payload);
  return {
    kind: 'status',
    seq: view.getUint8(0),
    status: {
      phase: phaseOf(stateByte),
      stateByte,
      uptimeMs: view.getUint32(2, true),
      temperatureC: view.getUint16(payload + 6, true) / 10,
      remainingSeconds: view.getUint16(payload + 22, true),
      programmeIndex: view.getUint8(payload + 25),
      totalSeconds: view.getUint16(payload + 26, true),
    },
  };
}

/**
 * Does this status look like the oven we know? If not, the app must not start anything
 * ("Modell nicht bestätigt"). Stop and the state byte stay usable.
 */
export const isRecognisedStatus = (s: OvenStatus): boolean =>
  s.programmeIndex <= 9 && isKnownDuration(s.totalSeconds) && s.remainingSeconds <= s.totalSeconds;
