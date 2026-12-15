/**
 * Evening reminder: one local notification at 18 h 30 when trips are waiting to be classified.
 * Rescheduled every time trips change, cancelled when nothing is left to classify.
 */
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { getSetting, setSetting, unclassifiedTrips } from './db';

const CHANNEL = 'rappels';
const HOUR = 18;
const MINUTE = 30;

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

export async function updateReminder(): Promise<void> {
  const prev = getSetting<string | null>('reminderId', null);
  if (prev) {
    try {
      await Notifications.cancelScheduledNotificationAsync(prev);
    } catch {
      /* already delivered or gone */
    }
    setSetting('reminderId', null);
  }
  if (!reminderOn()) return;
  const count = unclassifiedTrips().length;
  if (count === 0) return;
  await ensureChannel();
  const now = new Date();
  const at = new Date(now);
  at.setHours(HOUR, MINUTE, 0, 0);
  if (at.getTime() <= now.getTime() + 60000) at.setDate(at.getDate() + 1);
  const id = await Notifications.scheduleNotificationAsync({
    content: {
      title: 'Trajets à classer',
      body: `${count} trajet${count > 1 ? 's' : ''} à classer. Ça prend 30 secondes.`,
      data: { open: 'classify' },
    },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: at, channelId: CHANNEL },
  });
  setSetting('reminderId', id);
}
