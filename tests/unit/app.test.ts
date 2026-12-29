import { beforeEach, describe, expect, it } from 'vitest';
import { notificationPlan } from '../../src/app/notification-plan';
import { DEFAULT_SETTINGS, parseSettings } from '../../src/app/settings';
import { Store } from '../../src/app/store';
import type { RealTransport } from '../../src/app/store';
import { bluetoothSupport } from '../../src/app/support';
import { Diagnostics } from '../../src/core/diagnostics';
import { SimulatedOven } from '../../src/transport/simulator';
import { bytes, recorded, TestClock } from './helpers';

let clock: TestClock;
let sim: SimulatedOven;
let log: ReturnType<typeof recorded>;
let store: Store;
let stored: string | null;
let reachable: boolean;

beforeEach(() => {
  clock = new TestClock();
  sim = new SimulatedOven(clock);
  log = recorded(sim);
  stored = null;
  reachable = true;
  const real: RealTransport = {
    knowsDevice: true,
    forget: () => undefined,
    connect: (events) => (reachable ? log.transport.connect(events) : Promise.reject(new Error('secret-device-id'))),
  };
  store = new Store({
    clock, real,
    storage: { getItem: () => stored, setItem: (_, value) => { stored = value; } },
    diagnostics: new Diagnostics(() => new Date(clock.now())),
  });
});

const starts = () => log.sent.filter((k) => k === 'start').length;
const startBaking = async () => {
  await clock.run(store.connect());
  await clock.run(store.start('00'));
  expect(store.screen.value).toBe('baking');
};

describe('store', () => {
  it('reconnects on app start only to a known oven after the introduction, and starts nothing', async () => {
    await clock.run(store.resume());
    expect(store.screen.value).toBe('offline');
    store.updateSettings({ introduced: true });
    await clock.run(store.resume());
    expect(store.screen.value).toBe('ready');
    await clock.advance(60_000);
    expect(starts()).toBe(0);
  });

  it('tries to restore a lost link a few times and then waits for the person', async () => {
    await startBaking();
    reachable = false;
    sim.dropLink();
    await clock.advance(120_000);
    expect(store.snapshot.value.link).toBe('lost');
    reachable = true;
    await clock.advance(60_000);
    expect(store.snapshot.value.link).toBe('lost');
    store.setVisible(true);
    await clock.advance(3000);
    expect(store.snapshot.value.link).toBe('connected');
    expect(starts()).toBe(1);
  });

  it('does not reconnect after the person disconnected, not even when returning to the app', async () => {
    await startBaking();
    store.disconnect();
    store.setVisible(false);
    store.setVisible(true);
    await clock.advance(60_000);
    expect(store.snapshot.value.link).toBe('lost');
  });

  it('does not reconnect in the background', async () => {
    await startBaking();
    store.setVisible(false);
    sim.dropLink();
    await clock.advance(30_000);
    expect(store.snapshot.value.link).toBe('lost');
  });

  it('shows a warning, not "offline", when the link drops right after start was sent', async () => {
    await clock.run(store.connect());
    reachable = false;
    const starting = store.start('07');
    while (starts() === 0) await clock.advance(5);
    sim.dropLink();
    await clock.run(starting);
    expect(store.screen.value).toBe('unknown');
    await clock.advance(120_000);
    expect(store.screen.value).toBe('unknown');
    expect(store.snapshot.value.startPending).toBe(true);
    reachable = true;
    await clock.run(store.connect());
    expect(store.screen.value).toBe('baking');
  });

  it('starts nothing right after stop, and nothing once the app is hidden', async () => {
    await startBaking();
    await clock.run(store.stop());
    await clock.run(store.start('00'));
    expect(starts()).toBe(1);
    await clock.advance(2000);
    const starting = store.start('00');
    await clock.advance(60);
    store.setVisible(false);
    await clock.run(starting);
    expect(starts()).toBe(1);
  });

  it('suspects the pairing when the oven greets twice but never tells its status', async () => {
    const attempt = async () => {
      sim.faults.mute = false;
      const connecting = store.connect();
      await clock.advance(110);
      sim.dropLink();
      await clock.run(connecting);
      return store.notice.value;
    };
    expect(await attempt()).toBe('connect-failed');
    expect(await attempt()).toBe('connect-pairing');
    await clock.run(store.connect());
    expect(store.screen.value).toBe('ready');
  });

  it('says nothing when the person cancels the connection attempt', async () => {
    const connecting = store.connect();
    await clock.advance(110);
    store.disconnect();
    await clock.run(connecting);
    expect(store.notice.value).toBeNull();
  });

  it('returns to the usual programme after re-baking', async () => {
    await clock.run(store.connect());
    store.select('07');
    await clock.run(store.start('07'));
    await clock.run(store.stop());
    await clock.advance(2000);
    store.select('rebake');
    await clock.run(store.start('rebake'));
    expect(store.snapshot.value.status?.totalSeconds).toBe(60);
    expect(store.selected.value).toBe('07');
  });

  it('keeps demo and real oven apart', async () => {
    store.startDemo();
    await clock.advance(1000);
    await clock.run(store.start('07'));
    expect(store.screen.value).toBe('baking');
    expect(log.sent).toEqual([]);
    expect(store.settings.value.lastProgramme).toBe('00');
    expect(store.diagnosticsText).not.toContain('>');
    store.leaveDemo();
    expect(store.screen.value).toBe('offline');
  });

  it('writes no system error text into the diagnostics', async () => {
    reachable = false;
    await clock.run(store.connect());
    expect(store.notice.value).toBe('connect-failed');
    expect(store.diagnosticsText).toContain('connect-failed');
    expect(store.diagnosticsText).not.toContain('secret-device-id');
  });

  it('forgets everything about the oven', async () => {
    await clock.run(store.connect());
    store.updateSettings({ deviceId: 'x', learned: { '03': 5 } });
    store.forgetOven();
    expect(parseSettings(stored)).toMatchObject({ deviceId: null, learned: {}, introduced: false });
  });
});

describe('settings', () => {
  it.each([null, '', 'x', '[]', 'null', '{"language":"fr","sound":1,"lastProgramme":"rebake","learned":{"00":"a","99":3}}'])(
    'falls back to defaults for %s', (json) => expect(parseSettings(json)).toEqual(DEFAULT_SETTINGS),
  );

  it('is German unless the person chose English', () => {
    expect(parseSettings('{"language":"auto"}').language).toBe('de');
    expect(parseSettings('{"language":"en"}').language).toBe('en');
  });

  it('ignores a prototype smuggled into stored data', () => {
    expect(parseSettings('{"__proto__":{"deviceId":"x"},"learned":{"__proto__":{"00":3}}}')).toEqual(DEFAULT_SETTINGS);
  });
});

describe('notification at the end', () => {
  it('is announced at once when a locked phone sees the end before the planned time was delivered', async () => {
    await startBaking();
    const planned = notificationPlan(store.snapshot.value, null, true);
    expect(planned).toBeTypeOf('number');
    await clock.advance(364_000);
    expect(store.screen.value).toBe('done');
    expect(notificationPlan(store.snapshot.value, planned, true)).toBe('now');
    // Never twice, and not when the person is looking at the screen.
    expect(notificationPlan(store.snapshot.value, 'now', true)).toBe('keep');
    expect(notificationPlan(store.snapshot.value, planned, false)).toBeNull();
    // Locking the phone after the end was seen announces nothing.
    expect(notificationPlan(store.snapshot.value, null, true)).toBeNull();
  });

  it('is cancelled by stop and kept in an unknown state', async () => {
    await startBaking();
    const planned = notificationPlan(store.snapshot.value, null, true);
    sim.faults.stateByte = 0x42;
    await clock.advance(16_000);
    expect(notificationPlan(store.snapshot.value, planned, true)).toBe('keep');
    sim.faults.stateByte = null;
    await clock.run(store.stop());
    expect(notificationPlan(store.snapshot.value, planned, true)).toBeNull();
  });
});

it('recognises where Bluetooth can work', () => {
  const env = { native: false, secure: true, hasBluetooth: false, userAgent: '', touchPoints: 0 };
  expect(bluetoothSupport({ ...env, native: true })).toBe('yes');
  expect(bluetoothSupport({ ...env, hasBluetooth: true })).toBe('yes');
  expect(bluetoothSupport({ ...env, hasBluetooth: true, secure: false })).toBe('insecure');
  expect(bluetoothSupport({ ...env, userAgent: 'iPhone' })).toBe('ios-browser');
  expect(bluetoothSupport({ ...env, userAgent: 'Macintosh', touchPoints: 5 })).toBe('ios-browser');
  expect(bluetoothSupport({ ...env, userAgent: 'Macintosh' })).toBe('no-bluetooth');
});

it('keeps the diagnostics short and skips repeated status frames', () => {
  const diagnostics = new Diagnostics(() => new Date(2026, 0, 1, 7, 0, 0));
  const status = bytes('02182f994b0000001c00000100000000f3010000000000000000000079014901680100016801');
  diagnostics.frame('<', status);
  diagnostics.frame('<', status);
  expect(diagnostics.text().split('\n')).toHaveLength(1);
  diagnostics.frame('<', bytes('0518c0ffee123456'));
  expect(diagnostics.text()).toContain('unreadable, 8 bytes, type 18');
  expect(diagnostics.text()).not.toMatch(/c0|ff ee/);
  for (let i = 0; i < 1000; i++) diagnostics.event('x');
  expect(diagnostics.text().split('\n')).toHaveLength(300);
});
