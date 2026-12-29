import { describe, expect, it } from 'vitest';
import {
  assertAllowedFrame, classifyFrame, decodeReply, encodeCommand, isRecognisedStatus, phaseOf,
} from '../../src/core/protocol';
import type { Command } from '../../src/core/protocol';
import { bytes } from './helpers';

const STATUS = '02182f994b0000001c00000100000000f3010000000000000000000079014901680100016801';

/** Seeded, so a failure can be reproduced. */
function random(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('allowlist', () => {
  it('blocks every other command id, operation and group', () => {
    const allowed: string[] = [];
    for (let op = 0; op < 256; op++) {
      for (let id = 0; id < 256; id++) {
        for (const group of [0, 1, 2, 255]) {
          for (const data of [[], [1], [0, 0, 0, 0]]) {
            const kind = classifyFrame(Uint8Array.of(5, op, group, 0, 0, id, 0, 0, data.length, 0, ...data));
            if (kind !== null) allowed.push(kind);
          }
        }
      }
    }
    expect(allowed.sort()).toEqual(['readStatus', 'select', 'setTime', 'start', 'stop']);
  });

  it('allows hello as the only short frame', () => {
    const short = Array.from({ length: 256 }, (_, b) => b).filter((b) => classifyFrame(Uint8Array.of(0, b)) !== null);
    expect(short).toEqual([0x08]);
  });

  it.each(['', '05', '051900000087000000', '0519000000870000000000', '05190000008700000100', '05190100008700000000'])(
    'throws for the malformed frame "%s"',
    (frame) => expect(() => assertAllowedFrame(bytes(frame))).toThrow('allowlist'),
  );

  it('accepts index 0 but no unknown index, not even one that would wrap to a valid byte', () => {
    expect(encodeCommand(0, { kind: 'select', index: 0 })[10]).toBe(0);
    for (const index of [-1, 6, 10, 255, 256, 257, 1.5, NaN]) {
      expect(() => encodeCommand(0, { kind: 'select', index }), String(index)).toThrow(RangeError);
    }
    expect(classifyFrame(bytes('0319000000840000010006'))).toBeNull();
  });

  it('rejects unknown commands and invalid sequence numbers at runtime', () => {
    expect(() => encodeCommand(0, { kind: 'firmware' } as unknown as Command)).toThrow();
    for (const seq of [-1, 256, 0.5, NaN]) expect(() => encodeCommand(seq, { kind: 'start' })).toThrow(RangeError);
  });

  it('rejects an invalid date instead of sending garbage', () => {
    expect(() => encodeCommand(0, { kind: 'setTime', at: new Date(NaN) })).toThrow(RangeError);
  });
});

describe('decoder', () => {
  it('reports the refusal code of a command', () => {
    expect(decodeReply(Uint8Array.of(7, 3))).toEqual({ kind: 'rejected', seq: 7, code: 3 });
  });

  it('knows exactly four state bytes', () => {
    const known = Array.from({ length: 256 }, (_, b) => b).filter((b) => phaseOf(b) !== 'unknown');
    expect(known).toEqual([0x00, 0x10, 0x16, 0x30]);
  });

  it('rejects every truncated status', () => {
    const full = bytes(STATUS);
    for (let length = 0; length < full.length; length++) {
      if (length === 2) continue; // indistinguishable from a refusal
      expect(decodeReply(full.subarray(0, length))).toEqual({ kind: 'invalid', reason: 'length' });
    }
  });

  it('respects the offset of a view into a larger buffer', () => {
    const padded = new Uint8Array(60).fill(0xff);
    padded.set(bytes(STATUS), 11);
    expect(decodeReply(padded.subarray(11, 49))).toEqual(decodeReply(bytes(STATUS)));
  });

  it.each([
    ['index', 35, 10],
    ['total time', 36, 0x69],
    ['remaining time above total', 33, 0x02],
  ])('does not recognise a status with an unexpected %s', (_, position, value) => {
    const b = bytes(STATUS);
    b[position] = value;
    const reply = decodeReply(b);
    expect(reply.kind === 'status' && isRecognisedStatus(reply.status)).toBe(false);
  });

  it('survives 200,000 random, mutated and truncated frames', () => {
    const next = random(20261227);
    const byte = () => Math.floor(next() * 256);
    const kinds = new Set<string>();
    for (let i = 0; i < 200_000; i++) {
      const frame = i % 2 === 0 ? bytes(STATUS) : Uint8Array.from({ length: Math.floor(next() * 64) }, byte);
      if (i % 2 === 0) for (let n = 0; n < 3; n++) frame[Math.floor(next() * frame.length)] = byte();
      const reply = decodeReply(i % 10 === 0 ? frame.subarray(0, Math.floor(next() * 40)) : frame);
      kinds.add(reply.kind);
      if (reply.kind === 'status') {
        const { status } = reply;
        const numbers = [status.uptimeMs, status.temperatureC, status.remainingSeconds, status.programmeIndex, status.totalSeconds];
        if (!numbers.every((n) => Number.isFinite(n) && n >= 0)) throw new Error('Status with invalid number');
      }
    }
    expect([...kinds].sort()).toEqual(['ack', 'invalid', 'rejected', 'status']);
  }, 30_000); // slow on a busy machine
});
