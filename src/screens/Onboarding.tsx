import { Feather } from '@expo/vector-icons';
import * as IntentLauncher from 'expo-intent-launcher';
import React, { useCallback, useEffect, useState } from 'react';
import { Alert, AppState, Linking, PermissionsAndroid, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { getSetting, setSetting } from '../db';
import { geocodePlace, locationPermission, LocationPermission, requestAlwaysPermission, startTracking } from '../tracking';
import { C, DEFAULT_SHOP, DRIVERS, driverById, F } from '../theme';
import { BlackHeader, Btn, Card, H1, IconName, Logo, s, SectionTitle } from '../ui';

export const ANDROID_PACKAGE = 'com.ramassevite.trajets';

export async function openBatterySettings(): Promise<void> {
  try {
    await IntentLauncher.startActivityAsync(IntentLauncher.ActivityAction.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, {
      data: `package:${ANDROID_PACKAGE}`,
    });
  } catch {
    try {
      await IntentLauncher.startActivityAsync(IntentLauncher.ActivityAction.IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
    } catch {
      Linking.openSettings();
    }
  }
  setSetting('batteryAsked', true);
}

export async function notificationsGranted(): Promise<boolean> {
  if (Platform.OS !== 'android' || (Platform.Version as number) < 33) return true;
  return PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS);
}

function PermRow({
  icon,
  title,
  sub,
  done,
  action,
  onPress,
  first,
}: {
  icon: IconName;
  title: string;
  sub: string;
  done: boolean;
  action: string;
  onPress: () => void;
  first?: boolean;
}) {
  return (
    <View style={[s.row, !first && s.rowBorder]}>
      <View style={[s.rowIcon, { backgroundColor: C.black, width: 40, height: 40 }]}>
        <Feather name={icon} size={19} color={C.orange} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={{ fontFamily: F.semibold, fontSize: 15, color: C.black }}>{title}</Text>
        <Text style={[s.small, { marginTop: 2 }]}>{sub}</Text>
      </View>
      {done ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
          <Feather name="check" size={16} color={C.orangeDark} />
          <Text style={{ fontFamily: F.bold, fontSize: 13, color: C.orangeDark }}>OK</Text>
        </View>
      ) : (
        <Btn label={action} onPress={onPress} small />
      )}
    </View>
  );
}

export function OnboardingScreen({ onDone }: { onDone: () => void }) {
  const [driverId, setDriverId] = useState<string | null>(getSetting<string | null>('driverId', null));
  const [loc, setLoc] = useState<LocationPermission>('denied');
  const [notif, setNotif] = useState(true);
  const [battery, setBattery] = useState<boolean>(getSetting('batteryAsked', false));
  const [busy, setBusy] = useState(false);

  const recheck = useCallback(async () => {
    setLoc(await locationPermission());
    setNotif(await notificationsGranted());
    setBattery(getSetting('batteryAsked', false));
  }, []);

  useEffect(() => {
    recheck();
    const sub = AppState.addEventListener('change', (st) => st === 'active' && recheck());
    return () => sub.remove();
  }, [recheck]);

  const askLocation = async () => {
    const r = await requestAlwaysPermission();
    setLoc(r);
    if (r !== 'always') {
      Alert.alert(
        'Choisissez « Toujours autoriser »',
        'Pour enregistrer vos trajets app fermée, la position doit être permise en tout temps. Dans les réglages : Autorisations › Position › Toujours autoriser.',
        [
          { text: 'Plus tard', style: 'cancel' },
          { text: 'Ouvrir les réglages', onPress: () => Linking.openSettings() },
        ],
      );
    }
  };

  const askNotif = async () => {
    if (Platform.OS === 'android' && (Platform.Version as number) >= 33) {
      await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS);
    }
    setNotif(await notificationsGranted());
  };

  const askBattery = async () => {
    await openBatterySettings();
    setBattery(true);
  };

  const ready = !!driverId && loc === 'always';

  const activate = async () => {
    if (!driverId) return;
    setBusy(true);
    try {
      setSetting('driverId', driverId);
      const company = driverById(driverId)?.company ?? '';
      if (!getSetting('shop', null)) {
        const addr = DEFAULT_SHOP[company];
        if (addr) {
          const place = await geocodePlace(addr);
          if (place) setSetting('shop', { ...place, label: addr });
        }
      }
      await startTracking();
      setSetting('onboarded', true);
      onDone();
    } catch (e) {
      Alert.alert('Le suivi n’a pas démarré', 'Vérifiez que la position est permise en tout temps, puis réessayez.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: C.ground }}>
      <ScrollView contentContainerStyle={{ paddingBottom: 32 }}>
        <BlackHeader>
          <Logo />
          <H1 style={{ fontSize: 42, lineHeight: 42, marginTop: 4 }}>
            Suivi toujours{'\n'}
            <Text style={{ color: C.orange }}>actif</Text>
          </H1>
          <Text style={{ fontFamily: F.regular, fontSize: 15, lineHeight: 22, color: C.onDark }}>
            Vos trajets s’enregistrent tout seuls, même avec l’app fermée. Vous les classez Affaires ou Perso d’un geste.
          </Text>
        </BlackHeader>

        <View style={{ paddingHorizontal: 16 }}>
          <SectionTitle>Qui conduit ce téléphone ?</SectionTitle>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {DRIVERS.map((d) => {
              const on = d.id === driverId;
              return (
                <Pressable
                  key={d.id}
                  onPress={() => setDriverId(d.id)}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: on }}
                  style={{
                    width: '48.5%',
                    minHeight: 64,
                    borderRadius: 12,
                    padding: 12,
                    backgroundColor: on ? C.orange : C.white,
                    borderWidth: 1,
                    borderColor: on ? C.orange : C.border,
                    justifyContent: 'center',
                  }}
                >
                  <Text style={{ fontFamily: F.cond800, fontSize: 22, textTransform: 'uppercase', color: C.black }}>{d.name}</Text>
                  <Text style={{ fontFamily: F.regular, fontSize: 12, color: on ? C.black : C.muted }}>
                    {d.company.replace('Ramasse Vite ', '')}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <SectionTitle>Autorisations</SectionTitle>
          <Card>
            <PermRow
              first
              icon="map-pin"
              title="Position : toujours"
              sub="Enregistre les trajets en arrière-plan."
              done={loc === 'always'}
              action={loc === 'foreground' ? 'Corriger' : 'Autoriser'}
              onPress={loc === 'foreground' ? () => Linking.openSettings() : askLocation}
            />
            <PermRow
              icon="bell"
              title="Notification de suivi"
              sub="Android l’exige pour que le suivi reste actif."
              done={notif}
              action="Autoriser"
              onPress={askNotif}
            />
            <PermRow
              icon="battery-charging"
              title="Batterie : sans restriction"
              sub="Empêche Android de couper le suivi."
              done={battery}
              action="Régler"
              onPress={askBattery}
            />
          </Card>

          <Card style={{ marginTop: 12, padding: 16, gap: 8 }}>
            <Text style={{ fontFamily: F.cond800, fontSize: 18, textTransform: 'uppercase' }}>Ce qui est enregistré</Text>
            <Text style={[s.small, { fontSize: 13, color: C.warm }]}>
              Chaque déplacement en voiture : départ, arrivée, heure et km. Rien n’est enregistré à pied.
            </Text>
            <Text style={[s.small, { fontSize: 13, color: C.warm }]}>
              Tout reste sur ce téléphone. Vous choisissez ce que vous envoyez au comptable.
            </Text>
          </Card>

          <Btn
            label={busy ? 'Démarrage…' : ready ? 'Activer le suivi' : !driverId ? 'Choisissez le conducteur' : 'Autorisez la position'}
            onPress={activate}
            disabled={!ready || busy}
            style={{ marginTop: 20 }}
          />
        </View>
      </ScrollView>
    </View>
  );
}
