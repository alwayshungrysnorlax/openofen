/** Everything outside the screen: notification, sound, haptics, keeping the screen on. */
import { KeepAwake } from '@capacitor-community/keep-awake';
import { Capacitor } from '@capacitor/core';
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';
import { LocalNotifications } from '@capacitor/local-notifications';
import { effect } from '@preact/signals';
import type { Translate } from '../i18n';
import { notificationPlan } from './notification-plan';
import type { NotificationPlan } from './notification-plan';
import type { Store } from './store';

const NOTIFICATION_ID = 1;
const CHANNEL_ID = 'done';
/** Smaller corrections of the end time are not worth moving the notification. */
const MOVE_THRESHOLD_MS = 2000;

const native = Capacitor.isNativePlatform();
const ignore = (): void => undefined;

// ---------- sound ----------

let audio: AudioContext | null = null;

/** Browsers allow sound only after a touch, so call this while the person holds the button. */
export function unlockSound(): void {
  try {
    audio ??= new AudioContext();
    void audio.resume().catch(ignore);
  } catch {
    // No sound on this device.
  }
}

/** Three strokes of a small bell. */
function playBell(): void {
  if (audio === null) return;
  for (let stroke = 0; stroke < 3; stroke++) {
    const at = audio.currentTime + stroke * 0.55;
    for (const [frequency, volume] of [[1320, 0.3], [2640, 0.12], [3960, 0.05]] as const) {
      const tone = audio.createOscillator();
      const level = audio.createGain();
      tone.frequency.value = frequency;
      level.gain.setValueAtTime(volume, at);
      level.gain.exponentialRampToValueAtTime(0.0001, at + 1.1);
      tone.connect(level).connect(audio.destination);
      tone.start(at);
      tone.stop(at + 1.2);
    }
  }
}

// ---------- haptics ----------

export const tick = (): void => void Haptics.impact({ style: ImpactStyle.Light }).catch(ignore);
export const thump = (): void => void Haptics.impact({ style: ImpactStyle.Heavy }).catch(ignore);

// ---------- notification ----------

export async function requestNotifications(): Promise<boolean> {
  try {
    if (native) return (await LocalNotifications.requestPermissions()).display === 'granted';
    return 'Notification' in window && (await Notification.requestPermission()) === 'granted';
  } catch {
    return false;
  }
}

let queue: Promise<void> = Promise.resolve();
const inOrder = (job: () => Promise<void>): void => {
  queue = queue.then(job).catch(ignore);
};

function planNotification(at: number | 'now' | null, t: Translate): void {
  if (!native) return;
  inOrder(async () => {
    if (at === 'now') {
      // The planned one came in time: a second one would ring twice.
      const { notifications } = await LocalNotifications.getDeliveredNotifications();
      if (notifications.some(({ id }) => id === NOTIFICATION_ID)) return;
    } else if (at !== null) {
      // One left over from the last bake must not count as this one.
      await LocalNotifications.removeDeliveredNotificationsById({ ids: [NOTIFICATION_ID] });
    }
    await LocalNotifications.cancel({ notifications: [{ id: NOTIFICATION_ID }] });
    if (at === null || (at !== 'now' && at <= Date.now())) return;
    if ((await LocalNotifications.checkPermissions()).display !== 'granted') return;
    if (Capacitor.getPlatform() === 'android') {
      await LocalNotifications.createChannel({ id: CHANNEL_ID, name: t('notify.channel'), importance: 5, vibration: true });
    }
    await LocalNotifications.schedule({
      notifications: [{
        id: NOTIFICATION_ID,
        channelId: CHANNEL_ID,
        title: t('notify.title'),
        body: t('notify.body'),
        ...(at === 'now' ? {} : { schedule: { at: new Date(at), allowWhileIdle: true } }),
        // Never `true`: the plugin would open a system settings page right after the start,
        // on top of the stop button. The oven ends by itself, a slight delay does no harm.
        isExactNotification: false,
      }],
    });
  });
}

async function notifyInBrowser(t: Translate): Promise<void> {
  if (native || !document.hidden || !('Notification' in window) || Notification.permission !== 'granted') return;
  const registration = await navigator.serviceWorker.getRegistration();
  await registration?.showNotification(t('notify.title'), { body: t('notify.body'), tag: CHANNEL_ID });
}

// ---------- wiring ----------

export function attachEffects(store: Store, translate: () => Translate): void {
  let planned: Exclude<NotificationPlan, 'keep'> = null;
  effect(() => {
    const wanted = store.settings.value.notify && !store.demo.value;
    const at = notificationPlan(store.snapshot.value, planned, document.hidden);
    if (!wanted) {
      if (planned !== null) planNotification(null, translate());
      planned = null;
      return;
    }
    if (at === 'keep' || at === planned) return;
    if (typeof at === 'number' && typeof planned === 'number' && Math.abs(at - planned) < MOVE_THRESHOLD_MS) return;
    planned = at;
    planNotification(at, translate());
  });

  let finishedBefore = false;
  effect(() => {
    const finished = store.snapshot.value.end === 'finished';
    if (finished && !finishedBefore) {
      if (store.settings.peek().sound) playBell();
      void Haptics.notification({ type: NotificationType.Success }).catch(ignore);
      if (store.settings.peek().notify && !store.demo.peek()) void notifyInBrowser(translate()).catch(ignore);
    }
    finishedBefore = finished;
  });

  let awake = false;
  effect(() => {
    const wanted = ['baking', 'paused', 'unknown'].includes(store.screen.value);
    if (wanted === awake) return;
    awake = wanted;
    void (wanted ? KeepAwake.keepAwake() : KeepAwake.allowSleep()).catch(ignore);
  });

  // Ask once, and only while the oven is idle: a system dialog must never cover the stop button.
  let asked = false;
  effect(() => {
    const { link, status } = store.snapshot.value;
    if (asked || store.demo.value || link !== 'connected' || status?.phase !== 'ready') return;
    asked = true;
    if (store.settings.peek().notify) void requestNotifications();
  });
}
