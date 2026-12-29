import { beforeEach, describe, expect, it } from 'vitest';
import { canStart, Oven, pollDelay, remaining } from '../../src/core/oven';
import { PROGRAMMES } from '../../src/core/programs';
import { SimulatedOven } from '../../src/transport/simulator';
import { programme, recorded, TestClock } from './helpers';

let clock: TestClock;
let sim: SimulatedOven;
let log: ReturnType<typeof recorded>;
let oven: Oven;

beforeEach(async () => {
  clock = new TestClock();
  sim = new SimulatedOven(clock);
  log = recorded(sim);
  oven = new Oven(log.transport, clock);
  await clock.run(oven.connect());
});

const start = (id: Parameters<typeof programme>[0]) => clock.run(oven.start(programme(id)));
const phase = () => oven.snapshot.status?.phase;
const count = (kind: string) => log.sent.filter((k) => k === kind).length;

describe('connect', () => {
  it('sends hello, time and status, and nothing else', () => {
    expect(log.sent).toEqual(['hello', 'setTime', 'readStatus']);
    expect(oven.snapshot).toMatchObject({ link: 'connected', recognised: true });
  });

  it('fails cleanly when the oven does not answer and can be tried again', async () => {
    oven.disconnect();
    sim.faults.mute = true;
    await expect(clock.run(oven.connect())).rejects.toThrow('timeout');
    expect(oven.snapshot.link).toBe('disconnected');
    sim.faults.mute = false;
    await clock.run(oven.connect());
    expect(oven.snapshot.link).toBe('connected');
  });

  it('does not hang up while a person types the pairing code', async () => {
    oven.disconnect();
    const attempt = oven.connect();
    await clock.advance(90); // hello is answered, set time is on its way
    sim.faults.mute = true;
    await clock.advance(25_000);
    expect(oven.snapshot.link).toBe('connecting');
    sim.faults.mute = false;
    await clock.run(attempt);
    expect(oven.snapshot.link).toBe('connected');
  });

  it('gives up when the status never comes', async () => {
    oven.disconnect();
    const attempt = oven.connect();
    await clock.advance(90);
    sim.faults.mute = true;
    await expect(clock.run(attempt)).rejects.toThrow('timeout');
    expect(oven.snapshot.link).toBe('disconnected');
  });

  it('stays disconnected when the person cancels while connecting', async () => {
    oven.disconnect();
    const attempt = oven.connect();
    oven.disconnect();
    await expect(clock.run(attempt)).rejects.toThrow('cancelled');
    expect(oven.snapshot.link).toBe('disconnected');
    await clock.run(oven.connect()); // the simulator accepts only one connection: nothing leaked
  });
});

describe('start', () => {
  it.each(PROGRAMMES.map((p) => p.id))('starts programme %s only after the oven confirmed it', async (id) => {
    log.sent.length = 0;
    expect(await start(id)).toBe('started');
    expect(log.sent).toEqual(['readStatus', 'select', 'readStatus', 'start', 'readStatus']);
    expect(oven.snapshot.status).toMatchObject({ phase: 'baking', totalSeconds: programme(id).seconds });
  });

  it('does not start when the oven shows another programme', async () => {
    sim.faults.ignoreSelect = true;
    expect(await start('07')).toBe('mismatch');
    expect(count('start')).toBe(0);
  });

  it('does not start when index matches but total time does not', async () => {
    sim.selectOnOven(3);
    sim.faults.totalSeconds = 750;
    expect(await start('02')).toBe('mismatch');
    expect(count('start')).toBe(0);
  });

  it('does not start an oven that is already baking', async () => {
    await start('00');
    expect(await start('07')).toBe('not-ready');
    expect(count('start')).toBe(1);
    expect(count('select')).toBe(1);
  });

  it('does not start in an unknown state', async () => {
    sim.faults.stateByte = 0x42;
    expect(await start('00')).toBe('not-ready');
    expect(count('select')).toBe(0);
  });

  it('is read-only when the model is not confirmed', async () => {
    sim.faults.totalSeconds = 1234;
    await clock.run(oven.refresh());
    expect(oven.snapshot.recognised).toBe(false);
    expect(canStart(oven.snapshot)).toBe(false);
    expect(await start('00')).toBe('unrecognised');
    expect(count('select') + count('start')).toBe(0);
  });

  it('says so when the oven does not confirm the start', async () => {
    sim.faults.ignoreStart = true;
    expect(await start('00')).toBe('unconfirmed');
    expect(count('start')).toBe(1); // never repeated
  });

  it('starts nothing without a reply', async () => {
    sim.faults.mute = true;
    expect(await start('00')).toBe('no-reply');
    expect(count('start')).toBe(0);
  });

  it('refuses a second start while the first is running', async () => {
    const first = oven.start(programme('00'));
    expect(await oven.start(programme('07'))).toBe('busy');
    expect(await clock.run(first)).toBe('started');
  });

  it.each([0, 60, 110, 160, 210, 260])('stop %i ms after the start wins', async (delay) => {
    const starting = oven.start(programme('00'));
    await clock.advance(delay);
    expect(await clock.run(oven.stop())).toBe('stopped');
    await clock.run(starting);
    await clock.advance(60_000);
    expect(phase()).toBe('ready');
    expect(oven.snapshot).toMatchObject({ starting: false, stopping: false });
  });

  it('never sends a pending start on a later connection', async () => {
    const starting = oven.start(programme('00'));
    await clock.advance(70);
    sim.dropLink();
    expect(await clock.run(starting)).toBe('cancelled');
    await clock.run(oven.connect());
    await clock.advance(120_000);
    expect(count('start')).toBe(0);
    expect(phase()).toBe('ready');
  });

  it('is not possible without a connection', async () => {
    oven.disconnect();
    expect(await oven.start(programme('00'))).toBe('not-connected');
  });
});

/** Findings of the independent review on 2026-12-29. */
describe('when things go wrong at the worst moment', () => {
  const sentStart = async () => {
    while (count('start') === 0) await clock.advance(5);
  };

  it('never looks harmless when the link drops right after start was sent', async () => {
    const starting = oven.start(programme('07'));
    await sentStart();
    sim.dropLink();
    expect(await clock.run(starting)).toBe('unconfirmed');
    expect(oven.snapshot).toMatchObject({ link: 'lost', startPending: true });
    await clock.run(oven.connect());
    expect(oven.snapshot).toMatchObject({ link: 'connected', startPending: false });
    expect(phase()).toBe('baking');
    expect(count('start')).toBe(1);
  });

  it('admits that it knows nothing when the oven is ready again after such a drop', async () => {
    sim.faults.ignoreStart = true;
    const starting = oven.start(programme('07'));
    await sentStart();
    sim.dropLink();
    await clock.run(starting);
    await clock.run(oven.connect());
    expect(oven.snapshot).toMatchObject({ end: 'unseen', startPending: false });
  });

  it('allows no second start while the first is unconfirmed', async () => {
    const starting = oven.start(programme('07'));
    await sentStart();
    sim.faults.mute = true;
    expect(await clock.run(starting)).toBe('unconfirmed');
    expect(oven.snapshot.startPending).toBe(true);
    expect(canStart(oven.snapshot)).toBe(false);
  });

  it('keeps the warning when the link drops during a stop', async () => {
    const starting = oven.start(programme('07'));
    await sentStart();
    sim.faults.mute = true;
    const stopping = oven.stop();
    await clock.advance(1000);
    sim.dropLink();
    expect(await clock.run(stopping)).toBe('unconfirmed');
    await clock.run(starting);
    expect(oven.snapshot).toMatchObject({ link: 'lost', stopUnconfirmed: true });
  });

  it('drops a start that takes too long', async () => {
    const slow = { delay: 0 };
    const lagging = new Oven({
      connect: (events) => log.transport.connect({
        onLost: () => events.onLost(),
        onReply: (reply) => void clock.after(slow.delay, () => events.onReply(reply)),
      }),
    }, clock);
    oven.disconnect();
    await clock.run(lagging.connect());
    slow.delay = 2400;
    expect(await clock.run(lagging.start(programme('00')))).toBe('no-reply');
    expect(count('start')).toBe(0);
  });

  it('drops a start that was not sent yet when the app is hidden, but not one that was', async () => {
    const first = oven.start(programme('00'));
    await clock.advance(60);
    oven.cancelPendingStart();
    expect(await clock.run(first)).toBe('cancelled');
    expect(count('start')).toBe(0);
    const second = oven.start(programme('00'));
    await sentStart();
    oven.cancelPendingStart();
    expect(await clock.run(second)).toBe('started');
  });

  it('does not let a failing poll cut off a stop', async () => {
    await start('07');
    log.sent.length = 0;
    sim.faults.mute = true;
    while (count('readStatus') < 3) await clock.advance(50);
    const stopping = oven.stop();
    await clock.advance(4000);
    sim.faults.mute = false;
    expect(await clock.run(stopping)).toBe('stopped');
    expect(oven.snapshot.link).toBe('connected');
  });

  it.each([['finished', false], ['aborted', true]])('does not claim to have seen the end after sleeping: %s', async (_, abort) => {
    await start('07');
    if (abort) sim.openDoor();
    clock.sleep(2 * 3_600_000);
    sim.openDoor(); // someone took the rolls out, the oven is ready again
    await clock.run(oven.refresh());
    expect(oven.snapshot.end).toBe('unseen');
  });
});

describe('stop', () => {
  it('confirms only through the state byte', async () => {
    await start('00');
    expect(await clock.run(oven.stop())).toBe('stopped');
    expect(oven.snapshot).toMatchObject({ end: 'stopped', stopUnconfirmed: false });
  });

  it('tries three times and then warns when the oven keeps baking', async () => {
    await start('00');
    sim.faults.ignoreStop = true;
    expect(await clock.run(oven.stop())).toBe('unconfirmed');
    expect(count('stop')).toBe(3);
    expect(oven.snapshot).toMatchObject({ stopUnconfirmed: true, end: null });
  });

  it('warns after the first failed attempt instead of waiting for all three', async () => {
    await start('00');
    sim.faults.mute = true;
    const stopping = oven.stop();
    await clock.advance(5100);
    expect(oven.snapshot).toMatchObject({ stopping: true, stopUnconfirmed: true });
    expect(await clock.run(stopping)).toBe('unconfirmed');
  });

  it('works while paused, in an unknown state and with an unconfirmed model', async () => {
    await start('00');
    sim.openDoor();
    expect(await clock.run(oven.stop())).toBe('stopped');
    sim.closeDoor();
    await clock.run(oven.refresh());
    expect(phase()).toBe('ready');
    sim.faults.totalSeconds = 1234;
    expect(await clock.run(oven.stop())).toBe('stopped');
    sim.faults.stateByte = 0x42;
    expect(await clock.run(oven.stop())).toBe('unconfirmed');
    expect(count('stop')).toBe(5);
  });

  it('never claims success when the link drops', async () => {
    await start('00');
    const stopping = oven.stop();
    sim.dropLink();
    expect(await clock.run(stopping)).toBe('unconfirmed');
    expect(await oven.stop()).toBe('unconfirmed');
  });
});

describe('baking', () => {
  it('runs a whole programme to the end', async () => {
    await start('00');
    await clock.advance(364_000);
    expect(oven.snapshot).toMatchObject({ link: 'connected', end: 'finished', endWatched: true });
    expect(phase()).toBe('finished');
    const { endedAt } = oven.snapshot;
    sim.openDoor();
    await clock.advance(5000);
    expect(phase()).toBe('ready');
    expect(oven.snapshot).toMatchObject({ end: 'finished', endedAt });
  });

  it('believes an oven that says it finished, but not that it saw when', async () => {
    await start('00');
    sim.dropLink();
    await clock.advance(3_600_000);
    await clock.run(oven.connect());
    expect(oven.snapshot).toMatchObject({ end: 'finished', endWatched: false });
  });

  it('starts from the finished state only after the oven is back in state 0x00', async () => {
    await start('00');
    await clock.advance(364_000);
    log.sent.length = 0;
    expect(await start('rebake')).toBe('started');
    expect(log.sent).toEqual(['readStatus', 'stop', 'readStatus', 'select', 'readStatus', 'start', 'readStatus']);
    await clock.advance(64_000);
    expect(phase()).toBe('finished');
    log.sent.length = 0;
    sim.faults.ignoreStop = true;
    expect(await start('rebake')).toBe('not-ready');
    expect(count('start') + count('select')).toBe(0);
  });

  it('counts down between polls and is marked as real', async () => {
    await start('00');
    const before = remaining(oven.snapshot, clock.now())?.seconds ?? 0;
    await clock.advance(7000);
    expect(remaining(oven.snapshot, clock.now())).toEqual({ seconds: before - 7, estimated: false });
  });

  it('freezes the countdown until the door is closed, and sends no start of its own', async () => {
    await start('00');
    sim.openDoor();
    await clock.advance(16_000);
    expect(phase()).toBe('paused');
    const frozen = remaining(oven.snapshot, clock.now());
    await clock.advance(2000);
    expect(remaining(oven.snapshot, clock.now())).toEqual(frozen);
    expect(await start('00')).toBe('not-ready');
    sim.closeDoor();
    await clock.advance(4000);
    expect(phase()).toBe('baking');
    expect(count('start')).toBe(1);
  });

  it('does not call an aborted bake finished', async () => {
    await start('00');
    sim.openDoor();
    await clock.advance(50_000);
    expect(oven.snapshot.end).toBe('ended-early');
  });

  it('keeps an estimate when the link is lost, and never reconnects or starts by itself', async () => {
    await start('00');
    sim.dropLink();
    const commands = log.sent.length;
    await clock.advance(10_000);
    expect(oven.snapshot.link).toBe('lost');
    expect(phase()).toBe('baking');
    expect(remaining(oven.snapshot, clock.now())?.estimated).toBe(true);
    expect(log.sent.length).toBe(commands);
    await clock.run(oven.connect());
    expect(phase()).toBe('baking');
    expect(count('start')).toBe(1);
  });

  it('admits that it did not see how a bake ended while disconnected', async () => {
    await start('00');
    sim.dropLink();
    await clock.advance(400_000);
    sim.openDoor();
    await clock.run(oven.connect());
    expect(oven.snapshot.end).toBe('unseen');
  });

  it('marks the time as an estimate after one failed poll and gives up after three', async () => {
    await start('00');
    sim.faults.mute = true;
    await clock.advance(18_000);
    expect(oven.snapshot.link).toBe('connected');
    expect(remaining(oven.snapshot, clock.now())?.estimated).toBe(true);
    await clock.advance(9000);
    expect(oven.snapshot.link).toBe('lost');
  });

  it('polls every 15 s, faster near the end, when paused and while learning', async () => {
    const status = oven.snapshot.status;
    if (status === null) throw new Error('no status');
    const at = (p: typeof status.phase, remainingSeconds: number) => pollDelay({ ...status, phase: p, remainingSeconds }, false);
    expect(at('baking', 300)).toBe(15_000);
    expect(at('baking', 20)).toBe(5000);
    expect(at('baking', 10)).toBe(1500);
    expect(at('paused', 300)).toBe(3000);
    expect(at('ready', 300)).toBe(15_000);
    expect(pollDelay(status, true)).toBe(1500);
  });

  it('survives more than 256 commands on one connection', async () => {
    for (let i = 0; i < 300; i++) await clock.run(oven.refresh());
    expect(oven.snapshot.link).toBe('connected');
    expect(log.frames[256]?.[0]).toBe(0);
  });
});

describe('learning', () => {
  it('corrects a wrong index by watching the oven', async () => {
    const wrong = new Oven(log.transport, clock, { '03': 5 });
    oven.disconnect();
    await clock.run(wrong.connect());
    expect(await clock.run(wrong.start(programme('03')))).toBe('mismatch');
    wrong.learn(programme('03'));
    sim.selectOnOven(4);
    await clock.advance(2000);
    expect(wrong.snapshot).toMatchObject({ learning: null, learned: { '03': 4 } });
    expect(await clock.run(wrong.start(programme('03')))).toBe('started');
  });

  it('ignores stored indices that are not valid', () => {
    expect(new Oven(sim, clock, { '00': 6, '01': 300, '02': 0 }).snapshot.learned).toEqual({ '02': 0 });
  });
});
