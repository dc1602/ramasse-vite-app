/**
 * The permanent tracking notification. Android requires one for background GPS and an app cannot hide
 * its own, but the phone's owner can block its channel: the tracking service keeps running without it.
 * Here we find that channel (created by expo-location) and open its settings page.
 */
import * as IntentLauncher from 'expo-intent-launcher';
import * as Notifications from 'expo-notifications';
import { Linking, Platform } from 'react-native';
import { ANDROID_PACKAGE, notificationsGranted } from './screens/Onboarding';
import { LOCATION_TASK } from './tracking';

const CHANNEL_NAME = 'Suivi des trajets';

/** expo-location names its channel "<app id>:<task name>". It exists once tracking has started. */
async function trackingChannel(): Promise<Notifications.NotificationChannel | null> {
  if (Platform.OS !== 'android') return null;
  const channels = await Notifications.getNotificationChannelsAsync();
  return channels.find((c) => c.id.endsWith(`:${LOCATION_TASK}`)) ?? null;
}

const blocked = (c: Notifications.NotificationChannel | null) => c?.importance === Notifications.AndroidImportance.NONE;

/** True when the driver no longer sees the tracking notification. */
export async function trackingNotificationHidden(): Promise<boolean> {
  try {
    return !(await notificationsGranted()) || blocked(await trackingChannel());
  } catch {
    return false;
  }
}

/** Open Android's page for this notification only, so the evening reminder is not turned off with it. */
export async function openTrackingNotificationSettings(): Promise<void> {
  const app = { 'android.provider.extra.APP_PACKAGE': ANDROID_PACKAGE };
  try {
    const channel = await trackingChannel();
    if (!channel) throw new Error('no channel yet');
    if (!blocked(channel) && channel.name !== CHANNEL_NAME) {
      // expo-location calls it "Ramasse Vite", like the app: give it a name the driver can recognise.
      await Notifications.setNotificationChannelAsync(channel.id, {
        name: CHANNEL_NAME,
        importance: Notifications.AndroidImportance.LOW,
        showBadge: false,
      }).catch(() => null);
    }
    await IntentLauncher.startActivityAsync(IntentLauncher.ActivityAction.CHANNEL_NOTIFICATION_SETTINGS, {
      extra: { ...app, 'android.provider.extra.CHANNEL_ID': channel.id },
    });
  } catch {
    try {
      await IntentLauncher.startActivityAsync(IntentLauncher.ActivityAction.APP_NOTIFICATION_SETTINGS, { extra: app });
    } catch {
      Linking.openSettings();
    }
  }
}
