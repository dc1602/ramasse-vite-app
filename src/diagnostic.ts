/**
 * « Envoyer un diagnostic » (Réglages): one JSON file with the last 30 days of trips (with routes) and the
 * tracking log, shared by the driver himself (email, Messages…), to explain a missed or odd trip.
 * Nothing is sent automatically. The settings are listed one by one: the team code never goes in.
 */
import Constants from 'expo-constants';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';
import { eventsSince, getSetting, LOG_DAYS, tripPath, tripsBetween } from './db';
import { isoDate } from './format';
import { batterySaverOn, isTracking, locationPermission, precisePermission } from './tracking';
import { trackingNotificationHidden } from './trackingNotification';
import type { Active } from './tripEngine';

export async function shareDiagnostic(): Promise<void> {
  const now = Date.now();
  const since = now - LOG_DAYS * 86400e3;
  const active = getSetting<Active | null>('activeTrip', null);
  const constants = Platform.constants as { Manufacturer?: string; Model?: string; Release?: string };
  const report = {
    cree: new Date(now).toISOString(),
    app: { version: Constants.expoConfig?.version, versionCode: Constants.expoConfig?.android?.versionCode },
    telephone: { marque: constants.Manufacturer, modele: constants.Model, android: constants.Release, api: Platform.Version },
    conducteur: getSetting<string | null>('driverId', null),
    etat: {
      suiviActif: await isTracking(),
      position: await locationPermission(),
      positionExacte: await precisePermission().catch(() => null),
      notificationMasquee: await trackingNotificationHidden(),
      economieBatterie: batterySaverOn(),
      modeGps: getSetting('gpsMode', null),
      dernierePosition: getSetting('lastFix', null),
      verificationGps: getSetting('gpsProbe', null),
      trajetEnCours: active ? { ...active, path: active.path?.length ?? 0 } : null,
    },
    trajets: tripsBetween(since, now + 86400e3).map((t) => ({ ...t, trace: tripPath(t.id) })),
    journal: eventsSince(since),
  };
  const file = new File(Paths.cache, `diagnostic-${report.conducteur ?? 'inconnu'}-${isoDate(now)}.json`);
  if (file.exists) file.delete();
  file.writeSync(JSON.stringify(report));
  await Sharing.shareAsync(file.uri, { mimeType: 'application/json', dialogTitle: 'Envoyer le diagnostic' });
}
