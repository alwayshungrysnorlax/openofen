import type { Frame } from './protocol';

export interface ConnectionEvents {
  onReply(bytes: Uint8Array): void;
  /** The link dropped without `close` being called. Fires at most once. */
  onLost(): void;
}

export interface Connection {
  /** Implementations must call `assertAllowedFrame` before anything leaves the device. */
  write(frame: Frame): Promise<void>;
  /** Ends the link and removes every listener. No event may fire afterwards. */
  close(): void;
}

/** Implemented by the simulator and, from milestone 2 on, by real Bluetooth. */
export interface Transport {
  connect(events: ConnectionEvents): Promise<Connection>;
}
