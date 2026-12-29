/** The oven's baking programmes. See docs/PROTOCOL.md for the evidence behind each row. */

export type ProgrammeId = 'rebake' | '00' | '01' | '02' | '03' | '04' | '06' | '07' | '12';

export interface Programme {
  readonly id: ProgrammeId;
  /** Index used on the wire. 0 is valid (re-bake): never test it for truthiness. */
  readonly index: number;
  readonly seconds: number;
  /** `assumed`: the index follows the pattern but was never seen on a real oven. */
  readonly evidence: 'started' | 'seen' | 'assumed';
}

export const PROGRAMMES: readonly Programme[] = [
  { id: 'rebake', index: 0, seconds: 60, evidence: 'started' },
  { id: '00', index: 1, seconds: 360, evidence: 'started' },
  { id: '01', index: 2, seconds: 390, evidence: 'started' },
  { id: '02', index: 3, seconds: 510, evidence: 'started' },
  { id: '03', index: 4, seconds: 790, evidence: 'assumed' },
  { id: '04', index: 5, seconds: 1170, evidence: 'assumed' },
  // Index 6 would be programme 05, which the manual does not list. Never use it.
  { id: '06', index: 7, seconds: 1620, evidence: 'assumed' },
  { id: '07', index: 8, seconds: 2700, evidence: 'started' },
  { id: '12', index: 9, seconds: 750, evidence: 'seen' },
];

export const isSelectableIndex = (index: number): boolean =>
  PROGRAMMES.some((p) => p.index === index);

export const isKnownDuration = (seconds: number): boolean =>
  PROGRAMMES.some((p) => p.seconds === seconds);

/** Durations are unique, so the reported total time names the programme. */
export const programmeBySeconds = (seconds: number): Programme | null =>
  PROGRAMMES.find((p) => p.seconds === seconds) ?? null;

/** Indices learned from the oven itself, overriding the table above. */
export type LearnedIndices = Readonly<Partial<Record<ProgrammeId, number>>>;

export const indexOf = (programme: Programme, learned: LearnedIndices): number =>
  learned[programme.id] ?? programme.index;

/**
 * Learn an index from what the oven shows after a person picked the programme on its own buttons.
 * Durations are unique, so the reported total time identifies the programme.
 * Returns null when the report does not belong to this programme.
 */
export function learnIndex(
  programme: Programme,
  reported: { readonly programmeIndex: number; readonly totalSeconds: number },
): number | null {
  if (reported.totalSeconds !== programme.seconds) return null;
  return isSelectableIndex(reported.programmeIndex) ? reported.programmeIndex : null;
}
