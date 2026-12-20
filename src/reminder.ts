/**
 * Evening reminder: one local notification at 20 h when trips are waiting to be classified.
 * Rescheduled every time trips change, cancelled when nothing is left to classify.
 *
 * Always ONE reminder: it has a fixed identifier, so scheduling again replaces the alarm and showing it again
 * replaces it in the notification shade. (Before 1.2.4 each update made a new one; two updates at once,
 * e.g. while classifying trips quickly, left extra reminders that all rang at 20 h.)
 */
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { getSetting, setSetting, unclassifiedTrips } from './db';

const CHANNEL = 'rappels';
const ID = 'rappel-du-soir';
const HOUR = 20;
const MINUTE = 0;

export function reminderOn(): boolean {
  return getSetting('reminder', true);
}

let channelReady = false;
async function ensureChannel(): Promise<void> {
  if (channelReady || Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync(CHANNEL, {
    name: 'Rappels de classement',
    importance: Notifications.AndroidImportance.DEFAULT,
  });
  channelReady = true;
}

const isReminder = (content: Notifications.NotificationContent) => content.data?.open === 'classify';

/** Remove reminders left by older versions (random identifiers), scheduled or already shown. */
async function removeStrays(): Promise<void> {
  for (const r of await Notifications.getAllScheduledNotificationsAsync()) {
    if (r.identifier !== ID && isReminder(r.content)) await Notifications.cancelScheduledNotificationAsync(r.identifier).catch(() => {});
  }
  for (const n of await Notifications.getPresentedNotificationsAsync()) {
    if (n.request.identifier !== ID && isReminder(n.request.content)) await Notifications.dismissNotificationAsync(n.request.identifier).catch(() => {});
  }
}

async function apply(): Promise<void> {
  setSetting('reminderId', null); // used before 1.2.4
  await removeStrays().catch(() => {});
  const count = reminderOn() ? unclassifiedTrips().length : 0;
  if (count === 0) {
    await Notifications.cancelScheduledNotificationAsync(ID).catch(() => {});
    await Notifications.dismissNotificationAsync(ID).catch(() => {});
    return;
  }
  await ensureChannel();
  const now = new Date();
  const at = new Date(now);
  at.setHours(HOUR, MINUTE, 0, 0);
  if (at.getTime() <= now.getTime() + 60000) at.setDate(at.getDate() + 1);
  await Notifications.scheduleNotificationAsync({
    identifier: ID,
    content: {
      title: 'Trajets à classer',
      body: `${count} trajet${count > 1 ? 's' : ''} à classer. Ça prend 30 secondes.`,
      data: { open: 'classify' },
    },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: at, channelId: CHANNEL },
  });
}

// Classifying quickly calls this many times in a row: run one update at a time, and once more at the end.
let running: Promise<void> | null = null;
let again = false;

export function updateReminder(): Promise<void> {
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    try {
      do {
        again = false;
        await apply();
      } while (again);
    } finally {
      running = null;
    }
  })();
  return running;
}
