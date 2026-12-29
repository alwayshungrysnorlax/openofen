import type { Snapshot } from '../core/oven';

/** A time: announce the end then. `now`: announce it at once. `keep`: change nothing. Null: nothing to announce. */
export type NotificationPlan = number | 'now' | 'keep' | null;

/**
 * Android may deliver a planned notification late. If the app sees the end first, it must not
 * simply cancel it: on a locked phone nobody would hear about the end at all.
 */
export function notificationPlan(s: Snapshot, planned: NotificationPlan, hidden: boolean): NotificationPlan {
  switch (s.status?.phase) {
    case 'baking': return s.receivedAt + s.status.remainingSeconds * 1000;
    case 'unknown': return 'keep';
    case 'ready':
    case 'finished': {
      const over = s.end === 'finished' || s.end === 'unseen';
      if (planned === 'now') return 'keep';
      return over && hidden && planned !== null ? 'now' : null;
    }
    default: return null;
  }
}
