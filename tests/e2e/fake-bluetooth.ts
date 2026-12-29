/**
 * A Web Bluetooth oven for the browser. Written independently of src/, straight from
 * docs/PROTOCOL.md, so that it does not repeat mistakes of the app's own encoder.
 */
import type { Page } from '@playwright/test';

export interface FakeOven {
  frames: string[];
  pickerCalls: number;
  faults: { mute: boolean; ignoreStop: boolean; ignoreStart: boolean; state: number | null; total: number | null; index: number | null; refuseConnect: boolean; dropAfterStart: boolean };
  selectOnOven(index: number): void;
  door(open: boolean): void;
  dropLink(): void;
}

declare global {
  interface Window { oven: FakeOven }
}

export async function installFakeOven(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const TOTALS: Record<number, number> = { 0: 60, 1: 360, 2: 390, 3: 510, 4: 790, 5: 1170, 7: 1620, 8: 2700, 9: 750 };
    const id = (n: string) => `01ff01${n}-ba5e-f4ee-5ca1-eb1e5e4b1ce0`;
    let index = 1;
    let endsAt: number | null = null;
    let pausedLeft: number | null = null;
    let finished = false;
    let connected = false;

    const settle = () => {
      if (endsAt !== null && Date.now() >= endsAt) { endsAt = null; finished = true; }
    };
    const status = (seq: number) => {
      settle();
      const total = TOTALS[index] ?? 0;
      const left = finished ? 0 : endsAt !== null ? Math.max(0, Math.ceil((endsAt - Date.now()) / 1000) - 1) : pausedLeft ?? total;
      const state = oven.faults.state ?? (endsAt !== null ? 0x16 : pausedLeft !== null ? 0x30 : finished ? 0x10 : 0);
      const reported = oven.faults.total ?? total;
      const b = new Array<number>(38).fill(0);
      b[0] = seq; b[1] = 0x18; b[8] = 0x1c; b[10] = state; b[16] = 0xf3; b[17] = 1;
      b[32] = left & 255; b[33] = left >> 8; b[35] = oven.faults.index ?? index; b[36] = reported & 255; b[37] = reported >> 8;
      return b;
    };

    class Characteristic extends EventTarget {
      value: DataView | undefined;
      constructor(readonly uuid: string, readonly service: unknown) { super(); }
      async startNotifications() { return this; }
      async stopNotifications() { return this; }
      async writeValueWithoutResponse(data: ArrayBufferView) {
        if (!connected) throw new Error('GATT Server is disconnected');
        if (this.uuid !== id('01')) throw new Error('Wrote to a forbidden characteristic');
        const f = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
        oven.frames.push(Array.from(f, (x) => x.toString(16).padStart(2, '0')).join(''));
        const [seq = 0, op, , , , command] = f;
        settle();
        const idle = endsAt === null && pausedLeft === null && !finished;
        let reply = [seq, 1];
        if (op === 0x18 && command === 0x14) reply = status(seq);
        else if (op === 0x19 && command === 0x84 && idle) index = f[10] ?? 0;
        else if (op === 0x19 && command === 0x87 && idle && !oven.faults.ignoreStart) endsAt = Date.now() + (TOTALS[index] ?? 0) * 1000;
        else if (op === 0x19 && command === 0x89 && !oven.faults.ignoreStop) { endsAt = pausedLeft = null; finished = false; }
        if (command === 0x87 && oven.faults.dropAfterStart) { oven.dropLink(); return; }
        if (oven.faults.mute) return;
        setTimeout(() => {
          if (!connected) return;
          notify.value = new DataView(Uint8Array.from(reply).buffer);
          notify.dispatchEvent(new Event('characteristicvaluechanged'));
        }, 30);
      }
    }
    const service: { uuid: string; device: { id: string }; getCharacteristic(u: string): Promise<Characteristic> } = {
      uuid: id('00'),
      device: { id: 'fake-device-id' },
      getCharacteristic: async (u) => (u === id('01') ? write : notify),
    };
    const write = new Characteristic(id('01'), service);
    const notify = new Characteristic(id('02'), service);
    const device = Object.assign(new EventTarget(), {
      id: 'fake-device-id',
      name: 'Backs3',
      gatt: {
        async connect() {
          if (oven.faults.refuseConnect) throw new Error('Connection failed for fake-device-id');
          connected = true;
        },
        disconnect() {
          if (!connected) return;
          connected = false;
          setTimeout(() => device.dispatchEvent(new Event('gattserverdisconnected')), 5);
        },
        async getPrimaryService(u: string) {
          if (!connected || u !== id('00')) throw new Error('No service');
          return service;
        },
      },
    });

    const oven: FakeOven = {
      frames: [],
      pickerCalls: 0,
      faults: { mute: false, ignoreStop: false, ignoreStart: false, state: null, total: null, index: null, refuseConnect: false, dropAfterStart: false },
      selectOnOven: (i) => { index = i; },
      door: (open) => {
        if (open) finished = false;
        if (open && endsAt !== null) { pausedLeft = Math.ceil((endsAt - Date.now()) / 1000); endsAt = null; }
        if (!open && pausedLeft !== null) { endsAt = Date.now() + pausedLeft * 1000; pausedLeft = null; }
      },
      dropLink: () => device.gatt.disconnect(),
    };
    window.oven = oven;
    Object.defineProperty(Navigator.prototype, 'bluetooth', {
      configurable: true,
      get: () => ({
        getAvailability: async () => true,
        requestDevice: async (options: { filters?: { namePrefix?: string }[] }) => {
          oven.pickerCalls++;
          if (options.filters?.[0]?.namePrefix !== 'Backs3') throw new Error('Unexpected filter');
          return device;
        },
      }),
    });
  });
}

export const START = /^..19000000870{8}$/;
export const STOP = /^..19000000890{8}$/;

export const sent = (page: Page, pattern: RegExp): Promise<number> =>
  page.evaluate(() => window.oven.frames).then((frames) => frames.filter((f) => pattern.test(f)).length);
