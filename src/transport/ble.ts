/**
 * The real oven over Bluetooth LE: Web Bluetooth in the browser, native on Android and iOS.
 * Writes only to characteristic 0101, and only frames that pass the allowlist.
 */
import { BleClient } from '@capacitor-community/bluetooth-le';
import { Capacitor } from '@capacitor/core';
import {
  ADVERTISED_NAME, assertAllowedFrame, COMMAND_CHARACTERISTIC_UUID, REPLY_CHARACTERISTIC_UUID, SERVICE_UUID,
} from '../core/protocol';
import type { Connection, ConnectionEvents, Transport } from '../core/transport';

export type BleErrorCode =
  | 'unavailable' // no Bluetooth on this device or in this browser
  | 'switched-off'
  | 'permission'
  | 'no-device' // nothing chosen or nothing found
  | 'failed'; // out of range, pairing refused, or not our oven

export class BleError extends Error {
  readonly code: BleErrorCode;
  constructor(code: BleErrorCode) {
    super(code);
    this.name = 'BleError';
    this.code = code;
  }
}

/** Where the chosen device is kept between sessions. The id never leaves this device. */
export interface DeviceMemory {
  get(): string | null;
  set(deviceId: string | null): void;
}

const CONNECT_TIMEOUT_MS = 12_000;
/** A person has to read a code from the oven and type it in. The plugin's default of 5 s is too short. */
const PAIRING_TIMEOUT_MS = 90_000;
const RETRY_PAUSE_MS = 1200;
/** The oven needs a moment before and after notifications are switched on. */
const SETTLE_MS = 500;
const DISCONNECT_WAIT_MS = 1500;

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
const ignore = (): void => undefined;

export class BleTransport implements Transport {
  readonly #memory: DeviceMemory;
  /** For the diagnostics: fixed words only. */
  readonly #note: (word: 'paired-already' | 'pairing' | 'paired') => void;
  readonly #native = Capacitor.isNativePlatform();
  readonly #android = Capacitor.getPlatform() === 'android';
  /** Web: the id is only valid while the page lives, but it allows reconnecting without the picker. */
  #sessionDevice: string | null = null;
  #ready = false;
  #closing: Promise<void> = Promise.resolve();
  #attempt: Promise<unknown> = Promise.resolve();

  constructor(memory: DeviceMemory, note: (word: 'paired-already' | 'pairing' | 'paired') => void = ignore) {
    this.#memory = memory;
    this.#note = note;
  }

  /** True if connecting will not open a picker. */
  get knowsDevice(): boolean {
    return this.#sessionDevice !== null || (this.#native && this.#memory.get() !== null);
  }

  forget(): void {
    this.#sessionDevice = null;
    this.#memory.set(null);
  }

  /** One attempt at a time: a cancelled one has to finish and be closed before the next begins. */
  connect(events: ConnectionEvents): Promise<Connection> {
    const attempt = this.#attempt.then(() => wait(0)).then(() => this.#connect(events));
    this.#attempt = attempt.catch(ignore);
    return attempt;
  }

  async #connect(events: ConnectionEvents): Promise<Connection> {
    await this.#closing;
    await this.#initialise();
    const deviceId = (await this.#knownDevice()) ?? (await this.#pickDevice());
    let connection: Connection;
    const startedAt = Date.now();
    try {
      connection = await this.#open(deviceId, events);
    } catch {
      // After a longer time a person was involved, for example refused the code. Do not ask again.
      if (Date.now() - startedAt > CONNECT_TIMEOUT_MS + 2 * SETTLE_MS) throw new BleError('failed');
      // The first attempt regularly fails right after the oven was switched on or left another app.
      await wait(RETRY_PAUSE_MS);
      try {
        connection = await this.#open(deviceId, events);
      } catch {
        throw new BleError('failed');
      }
    }
    this.#sessionDevice = deviceId;
    if (this.#native) this.#memory.set(deviceId);
    return connection;
  }

  async #initialise(): Promise<void> {
    if (!this.#ready) {
      try {
        await BleClient.initialize({ androidNeverForLocation: true });
      } catch (error) {
        const denied = error instanceof Error && /denied|permission|authori/i.test(error.message);
        throw new BleError(denied ? 'permission' : 'unavailable');
      }
      this.#ready = true;
    }
    if (await BleClient.isEnabled()) return;
    if (!this.#android) throw new BleError('switched-off');
    await BleClient.requestEnable().catch(() => {
      throw new BleError('switched-off');
    });
  }

  async #knownDevice(): Promise<string | null> {
    if (this.#sessionDevice !== null) return this.#sessionDevice;
    if (!this.#native) return null;
    const id = this.#memory.get();
    if (id === null) return null;
    // iOS has to look the device up first, and may have forgotten it.
    const devices = await BleClient.getDevices([id]).catch(() => []);
    return devices.length > 0 ? id : null;
  }

  async #pickDevice(): Promise<string> {
    try {
      const device = await BleClient.requestDevice({
        namePrefix: ADVERTISED_NAME,
        optionalServices: [SERVICE_UUID],
        displayMode: 'list',
      });
      return device.deviceId;
    } catch {
      throw new BleError('no-device');
    }
  }

  async #open(deviceId: string, events: ConnectionEvents): Promise<Connection> {
    let live = false;
    let gone = false;
    let onGone = ignore;
    try {
      await BleClient.connect(
        deviceId,
        () => {
          gone = true;
          onGone();
          if (!live) return;
          live = false;
          this.#closing = this.#removeListener(deviceId);
          events.onLost();
        },
        { timeout: CONNECT_TIMEOUT_MS },
      );
      if (this.#android) {
        if (await BleClient.isBonded(deviceId)) this.#note('paired-already');
        else {
          this.#note('pairing');
          await BleClient.createBond(deviceId, { timeout: PAIRING_TIMEOUT_MS });
          this.#note('paired');
        }
      }
      await wait(SETTLE_MS);
      await BleClient.startNotifications(
        deviceId, SERVICE_UUID, REPLY_CHARACTERISTIC_UUID,
        (value) => {
          if (live) events.onReply(new Uint8Array(value.buffer, value.byteOffset, value.byteLength).slice());
        },
        { timeout: PAIRING_TIMEOUT_MS },
      );
      await wait(SETTLE_MS);
      // The callback above may have run in the meantime, which the compiler cannot see.
      if (gone as boolean) throw new BleError('failed');
      live = true;
    } catch (error) {
      await this.#removeListener(deviceId);
      await BleClient.disconnect(deviceId).catch(ignore);
      throw error;
    }
    return {
      write: async (frame) => {
        assertAllowedFrame(frame);
        if (!live) throw new BleError('failed');
        await BleClient.writeWithoutResponse(
          deviceId, SERVICE_UUID, COMMAND_CHARACTERISTIC_UUID,
          new DataView(frame.buffer, frame.byteOffset, frame.byteLength),
        );
      },
      close: () => {
        if (!live) return;
        live = false;
        // Wait for our own disconnect event. Otherwise it could end the next connection.
        const disconnected = new Promise<void>((resolve) => (onGone = resolve));
        this.#closing = (async () => {
          await this.#removeListener(deviceId);
          await BleClient.disconnect(deviceId).catch(ignore);
          await Promise.race([disconnected, wait(DISCONNECT_WAIT_MS)]);
        })();
      },
    };
  }

  /** Leftover listeners would deliver every reply several times. */
  async #removeListener(deviceId: string): Promise<void> {
    await BleClient.stopNotifications(deviceId, SERVICE_UUID, REPLY_CHARACTERISTIC_UUID).catch(ignore);
  }
}
