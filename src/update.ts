/**
 * "Mise à jour" button in Réglages. Each release carries a small version.json next to the APK
 * (written by the GitHub workflow); it is compared with the installed versionCode.
 * The APK is downloaded by the browser, like the first install, so the app needs no extra permission.
 */
import Constants from 'expo-constants';
import { Alert, Linking } from 'react-native';

const RELEASE = 'https://github.com/dc1602/ramasse-vite-app/releases/latest/download';
export const APK_URL = `${RELEASE}/ramasse-vite.apk`;

export const installedVersion = (): string => Constants.expoConfig?.version ?? '?';

type Latest = { version: string; versionCode: number };

async function fetchLatest(): Promise<Latest | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15 * 1000);
  try {
    const res = await fetch(`${RELEASE}/version.json`, { signal: ctrl.signal, cache: 'no-store' });
    if (!res.ok) return null;
    const v = (await res.json()) as Partial<Latest>;
    return typeof v.version === 'string' && typeof v.versionCode === 'number' ? { version: v.version, versionCode: v.versionCode } : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

const openDownload = () =>
  Linking.openURL(APK_URL).catch(() => Alert.alert('Téléchargement impossible', 'Aucun navigateur n’a pu s’ouvrir sur ce téléphone.'));

/** Check for a newer version and offer to download it. */
export async function checkForUpdate(): Promise<void> {
  const latest = await fetchLatest();
  if (!latest) {
    Alert.alert('Vérification impossible', 'Vérifiez votre connexion Internet et réessayez.');
    return;
  }
  const installed = Constants.expoConfig?.android?.versionCode ?? 0;
  if (latest.versionCode <= installed) {
    Alert.alert('Vous êtes à jour', `La version ${installedVersion()} est la plus récente.`);
    return;
  }
  Alert.alert(
    `Version ${latest.version} disponible`,
    'Le téléchargement s’ouvre dans votre navigateur. Une fois terminé, ouvrez le fichier et touchez « Installer ».\n\n' +
      'Ne désinstallez pas l’app : vos trajets seraient perdus. Après l’installation, ouvrez-la une fois pour relancer le suivi.',
    [
      { text: 'Plus tard', style: 'cancel' },
      { text: 'Télécharger', onPress: openDownload },
    ],
  );
}
