import { describe, expect, it } from 'vitest';
import { Link } from '../../src/core/link';
import { PROGRAMMES } from '../../src/core/programs';
import { classifyFrame, decodeReply, encodeCommand, isRecognisedStatus, phaseOf } from '../../src/core/protocol';
import type { Command } from '../../src/core/protocol';
import fixtures from '../fixtures/fixtures.json';
import { bytes, hex, TestClock } from './helpers';

const EPOCH_2000_LOCAL = new Date(2000, 0, 1);

/** Rebuild the high-level command from a recorded frame. */
function commandOf(frame: Uint8Array): Command {
  const kind = classifyFrame(frame);
  if (kind === null) throw new Error(`Recorded frame is not on the allowlist: ${hex(frame)}`);
  if (kind === 'select') return { kind, index: frame[10] ?? -1 };
  if (kind !== 'setTime') return { kind };
  const s = new DataView(frame.buffer, frame.byteOffset).getUint32(10, true);
  const at = new Date(EPOCH_2000_LOCAL);
  at.setSeconds(s); // moves the local wall clock
  return { kind, at };
}

describe('frames recorded from a real oven', () => {
  it('knows the same programmes and states as the recording', () => {
    expect(PROGRAMMES.map((p) => [p.index, p.id === 'rebake' ? 're-bake' : p.id, p.seconds])).toEqual(
      fixtures.expect.programmes.map((p) => [p.index, p.name, p.seconds]),
    );
    for (const [byte, phase] of Object.entries(fixtures.expect.states)) {
      expect(phaseOf(parseInt(byte, 16))).toBe(phase);
    }
  });

  it('encodes every recorded command byte for byte', () => {
    const commands = fixtures.frames.filter((f) => f.dir === 'app->oven');
    expect(commands.length).toBeGreaterThan(30);
    for (const { hex: recordedHex } of commands) {
      const frame = bytes(recordedHex);
      expect(hex(encodeCommand(frame[0] ?? -1, commandOf(frame)))).toBe(recordedHex);
    }
  });

  it('encodes the wall clock time at which the frame was recorded', () => {
    const at = new Date(2026, 11, 27, 21, 14, 47);
    expect(hex(encodeCommand(1, { kind: 'setTime', at }))).toBe('01190100008e00000400473cc432');
  });

  it('decodes every recorded reply as acknowledgement or recognised status', () => {
    for (const { hex: replyHex } of fixtures.frames.filter((f) => f.dir === 'oven->app')) {
      const reply = decodeReply(bytes(replyHex));
      if (reply.kind === 'status') expect(isRecognisedStatus(reply.status), replyHex).toBe(true);
      else expect(reply.kind, replyHex).toBe('ack');
    }
  });

  it.each([
    [0, { phase: 'paused', programmeIndex: 0, remainingSeconds: 59, totalSeconds: 60, temperatureC: 50.9 }],
    [1, { phase: 'ready', programmeIndex: 9, remainingSeconds: 750, totalSeconds: 750 }],
    [2, { phase: 'baking', programmeIndex: 8, remainingSeconds: 2699, totalSeconds: 2700 }],
  ])('decodes extra status frame %i', (i, expected) => {
    expect(decodeReply(bytes(fixtures.extra_status_frames[i]?.hex ?? ''))).toMatchObject({
      kind: 'status', status: expected,
    });
  });

  it.each([0, 1, 2, 3])('Link reproduces session %i in the same order', async (session) => {
    const frames = fixtures.frames.filter((f) => f.session === session);
    const clock = new TestClock();
    const written: string[] = [];
    let position = 0;
    const link: Link = new Link(
      {
        close: () => undefined,
        write: async (frame) => {
          written.push(hex(frame));
          expect(frames[position]).toMatchObject({ dir: 'app->oven', hex: hex(frame) });
          position++;
          while (frames[position]?.dir === 'oven->app') {
            const reply = bytes(frames[position++]?.hex ?? '');
            clock.after(50, () => link.receive(reply));
          }
        },
      },
      clock,
    );
    const commands = frames.filter((f) => f.dir === 'app->oven').map((f) => commandOf(bytes(f.hex)));
    for (const command of commands) {
      await clock.run<unknown>(command.kind === 'readStatus' ? link.readStatus() : link.execute(command));
    }
    expect(written).toHaveLength(commands.length);
    expect(position).toBe(frames.length);
  });
});
