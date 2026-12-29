import type { LearnedIndices, ProgrammeId } from '../core/programs';
import { PROGRAMMES } from '../core/programs';

export interface Settings {
  /** German by default, whatever the phone is set to: the oven is sold in German-speaking countries. */
  readonly language: 'de' | 'en';
  readonly theme: 'auto' | 'light' | 'dark';
  readonly sound: boolean;
  readonly notify: boolean;
  /** The introduction was completed with a real oven. */
  readonly introduced: boolean;
  readonly lastProgramme: ProgrammeId;
  readonly learned: LearnedIndices;
  /** Native only. Stays on this device and never appears in diagnostics. */
  readonly deviceId: string | null;
}

export const DEFAULT_SETTINGS: Settings = {
  language: 'de', theme: 'auto', sound: true, notify: true, introduced: false,
  lastProgramme: '00', learned: {}, deviceId: null,
};

export type KeyValue = Pick<Storage, 'getItem' | 'setItem'>;

const KEY = 'openofen';

const oneOf = <T extends string>(value: unknown, options: readonly T[], fallback: T): T =>
  options.find((o) => o === value) ?? fallback;
const bool = (value: unknown, fallback: boolean): boolean => (typeof value === 'boolean' ? value : fallback);

/** Stored data may be old or damaged. Take over only what is valid. */
export function parseSettings(json: string | null): Settings {
  let raw: Record<string, unknown> = {};
  try {
    const parsed: unknown = JSON.parse(json ?? '{}');
    if (typeof parsed === 'object' && parsed !== null) raw = parsed as Record<string, unknown>;
  } catch {
    // Use the defaults.
  }
  const d = DEFAULT_SETTINGS;
  const learned: Partial<Record<ProgrammeId, number>> = {};
  if (typeof raw.learned === 'object' && raw.learned !== null) {
    const stored = raw.learned as Record<string, unknown>;
    for (const { id } of PROGRAMMES) {
      const index = stored[id];
      if (typeof index === 'number') learned[id] = index; // Range is checked by the oven core.
    }
  }
  return {
    language: oneOf(raw.language, ['de', 'en'], d.language),
    theme: oneOf(raw.theme, ['auto', 'light', 'dark'], d.theme),
    sound: bool(raw.sound, d.sound),
    notify: bool(raw.notify, d.notify),
    introduced: bool(raw.introduced, d.introduced),
    lastProgramme: oneOf(raw.lastProgramme, PROGRAMMES.filter((p) => p.id !== 'rebake').map((p) => p.id), d.lastProgramme),
    learned,
    deviceId: typeof raw.deviceId === 'string' ? raw.deviceId : null,
  };
}

export function loadSettings(storage: KeyValue): Settings {
  try {
    return parseSettings(storage.getItem(KEY));
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(storage: KeyValue, settings: Settings): void {
  try {
    storage.setItem(KEY, JSON.stringify(settings));
  } catch {
    // Private mode or full storage: settings last until the app is closed.
  }
}
