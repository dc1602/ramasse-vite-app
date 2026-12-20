import { Feather } from '@expo/vector-icons';
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, AppState, Linking, Pressable, ScrollView, Switch, Text, TextInput, View } from 'react-native';
import { deletePlace, getSetting, listPlaces, NamedPlace, Place, setSetting } from '../db';
import { dayLabel, time } from '../format';
import { reminderOn, updateReminder } from '../reminder';
import { Odometer } from '../report';
import {
  batterySaverOn,
  currentPlace,
  syncGpsMode,
  geocodePlace,
  isTracking,
  locationPermission,
  LocationPermission,
  precisePermission,
  startTracking,
  trackingHealth,
} from '../tracking';
import { C, DRIVERS, driverById, F } from '../theme';
import { BlackHeader, Btn, Card, H1, Logo, s, SectionTitle } from '../ui';
import { notificationsGranted, openBatterySettings } from './Onboarding';
import { TeamSharingCard } from './TeamSharing';
import { setSharing, sharingOn } from '../share';
import { openTrackingNotificationSettings, trackingNotificationHidden } from '../trackingNotification';
import { checkForUpdate, installedVersion } from '../update';
import { shareDiagnostic } from '../diagnostic';
import type { Nav } from './types';

function Row({ title, sub, right, first }: { title: string; sub?: string; right?: React.ReactNode; first?: boolean }) {
  return (
    <View style={[{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 14 }, !first && s.rowBorder]}>
      <View style={{ flex: 1 }}>
        <Text style={{ fontFamily: F.semibold, fontSize: 15, color: C.black }}>{title}</Text>
        {sub ? <Text style={[s.small, { marginTop: 2 }]}>{sub}</Text> : null}
      </View>
      {right}
    </View>
  );
}

function Ok({ label }: { label: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
      <Feather name="check" size={16} color={C.orangeDark} />
      <Text style={{ fontFamily: F.semibold, fontSize: 14, color: C.warm }}>{label}</Text>
    </View>
  );
}

function PlaceEditor({ title, settingKey, help }: { title: string; settingKey: 'home'; help: string }) {
  const [place, setPlace] = useState<Place | null>(getSetting<Place | null>(settingKey, null));
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);

  const save = (p: Place | null) => {
    setSetting(settingKey, p);
    setPlace(p);
  };

  const fromGps = async () => {
    setBusy(true);
    const p = await currentPlace();
    setBusy(false);
    if (p) save(p);
    else Alert.alert('Position introuvable', 'Réessayez dehors ou entrez l’adresse.');
  };

  const fromText = async () => {
    if (!text.trim()) return;
    setBusy(true);
    const p = await geocodePlace(text.trim());
    setBusy(false);
    if (p) {
      save(p);
      setText('');
    } else Alert.alert('Adresse introuvable', 'Vérifiez l’adresse et réessayez.');
  };

  return (
    <View style={{ paddingVertical: 12, paddingHorizontal: 14, gap: 8 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Text style={{ fontFamily: F.semibold, fontSize: 15 }}>{title}</Text>
        {busy ? <ActivityIndicator color={C.orange} /> : null}
      </View>
      <Text style={[s.small, { color: place ? C.warm : C.orangeDark }]}>{place ? place.label : 'Non définie'}</Text>
      <Text style={s.small}>{help}</Text>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <TextInput
          value={text}
          onChangeText={setText}
          placeholder="Entrer une adresse"
          placeholderTextColor="#8A8580"
          style={[s.input, { flex: 1, minHeight: 44 }]}
          onSubmitEditing={fromText}
          returnKeyType="search"
          accessibilityLabel={`Adresse : ${title}`}
        />
        <Btn small label="OK" onPress={fromText} />
      </View>
      <Btn small kind="light" icon="crosshair" label="Utiliser ma position" onPress={fromGps} />
    </View>
  );
}

function OdometerField({ year, which, label }: { year: number; which: 'start' | 'end'; label: string }) {
  const all = getSetting<Record<string, Odometer>>('odometer', {});
  const [value, setValue] = useState(all[String(year)]?.[which] != null ? String(all[String(year)]?.[which]) : '');
  const commit = () => {
    const n = parseInt(value.replace(/\D/g, ''), 10);
    const cur = getSetting<Record<string, Odometer>>('odometer', {});
    const y = { ...(cur[String(year)] ?? {}) };
    y[which] = isFinite(n) ? n : null;
    setSetting('odometer', { ...cur, [String(year)]: y });
  };
  return (
    <View style={{ flex: 1, gap: 6 }}>
      <Text style={s.label}>{label}</Text>
      <TextInput
        value={value}
        onChangeText={setValue}
        onBlur={commit}
        onSubmitEditing={commit}
        keyboardType="number-pad"
        placeholder="km"
        placeholderTextColor="#8A8580"
        style={[s.input, { minHeight: 44 }]}
        accessibilityLabel={label}
      />
    </View>
  );
}

export function SettingsScreen({ tick }: Nav) {
  const [tracking, setTracking] = useState<boolean | null>(null);
  const [loc, setLoc] = useState<LocationPermission>('denied');
  const [precise, setPrecise] = useState(true);
  const [notif, setNotif] = useState(true);
  const [notifHidden, setNotifHidden] = useState(false);
  const [driverId, setDriverId] = useState<string | null>(getSetting<string | null>('driverId', null));
  const [changingDriver, setChangingDriver] = useState(false);
  const [checking, setChecking] = useState(false);
  const [saver, setSaver] = useState<boolean>(batterySaverOn());
  const [reminder, setReminder] = useState<boolean>(reminderOn());
  const [places, setPlaces] = useState<NamedPlace[]>(() => listPlaces());
  const year = new Date().getFullYear();
  const driver = driverById(driverId);
  const { lastFix, precise: gpsOn } = trackingHealth();
  const lastFixText = !lastFix
    ? 'Aucune position reçue pour l’instant.'
    : `${dayLabel(lastFix.ts)}, ${time(lastFix.ts)}${lastFix.acc != null ? ` · à ${Math.round(lastFix.acc)} m près` : ''}`;

  const refresh = useCallback(async () => {
    setTracking(await isTracking());
    setLoc(await locationPermission());
    setPrecise(await precisePermission());
    setNotif(await notificationsGranted());
    setNotifHidden(await trackingNotificationHidden());
  }, []);

  useEffect(() => {
    refresh();
    const sub = AppState.addEventListener('change', (st) => st === 'active' && refresh());
    return () => sub.remove();
  }, [refresh, tick]);

  useEffect(() => {
    setPlaces(listPlaces());
  }, [tick]);

  const toggleSaver = (on: boolean) => {
    setSetting('batterySaver', on);
    setSaver(on);
    syncGpsMode(true);
  };

  const toggleReminder = (on: boolean) => {
    setSetting('reminder', on);
    setReminder(on);
    updateReminder().catch(() => {});
  };

  const update = async () => {
    setChecking(true);
    await checkForUpdate();
    setChecking(false);
  };

  const hideNotification = () =>
    Alert.alert('Masquer la notification', 'Android va ouvrir la page « Suivi des trajets ». Désactivez-la, puis revenez ici. Vos trajets continuent d’être enregistrés.', [
      { text: 'Annuler', style: 'cancel' },
      { text: 'Continuer', onPress: () => openTrackingNotificationSettings() },
    ]);

  const sendDiagnostic = () =>
    Alert.alert(
      'Envoyer un diagnostic',
      'Un fichier avec vos trajets des 30 derniers jours (tracés compris) et le journal du suivi. Rien ne part sans vous : choisissez à qui l’envoyer.',
      [
        { text: 'Annuler', style: 'cancel' },
        { text: 'Créer le fichier', onPress: () => shareDiagnostic().catch(() => Alert.alert('Diagnostic impossible', 'Réessayez dans un moment.')) },
      ],
    );

  const removePlace = (p: NamedPlace) =>
    Alert.alert(`Supprimer « ${p.name} » ?`, 'Les trajets déjà nommés gardent ce nom ; les prochains afficheront l’adresse.', [
      { text: 'Annuler', style: 'cancel' },
      { text: 'Supprimer', style: 'destructive', onPress: () => deletePlace(p.id) },
    ]);

  const restart = async () => {
    try {
      await startTracking();
    } catch {
      Alert.alert('Le suivi n’a pas démarré', 'La position doit être permise « Toujours ».');
    }
    refresh();
  };

  return (
    <ScrollView style={{ flex: 1, backgroundColor: C.ground }} contentContainerStyle={{ paddingBottom: 32 }} keyboardShouldPersistTaps="handled">
      <BlackHeader>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <H1>Réglages</H1>
          <Logo />
        </View>
      </BlackHeader>

      <View style={{ paddingHorizontal: 16 }}>
        <SectionTitle>Suivi</SectionTitle>
        <Card>
          <Row
            first
            title="Suivi automatique"
            sub={tracking ? 'Toujours actif, même app fermée.' : 'Arrêté : aucun trajet n’est enregistré.'}
            right={
              tracking ? (
                <View style={{ backgroundColor: C.orange, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3 }}>
                  <Text style={{ fontFamily: F.cond800, fontSize: 15, textTransform: 'uppercase' }}>Actif</Text>
                </View>
              ) : (
                <Btn small label="Démarrer" onPress={restart} />
              )
            }
          />
          <Row
            title="Position"
            sub="Doit être « Toujours autoriser »."
            right={loc === 'always' ? <Ok label="Toujours" /> : <Btn small label="Corriger" onPress={() => Linking.openSettings()} />}
          />
          <Row
            title="Position exacte"
            sub={precise ? undefined : 'Sans elle, aucun trajet ne peut être détecté.'}
            right={precise ? <Ok label="Activée" /> : <Btn small label="Corriger" onPress={() => Linking.openSettings()} />}
          />
          <Row title="Dernière position reçue" sub={lastFixText} right={<Text style={s.small}>{gpsOn ? 'GPS précis' : 'En veille'}</Text>} />
          <Row
            title="Notification de suivi"
            sub="Le suivi fonctionne aussi quand elle est masquée."
            right={notifHidden ? <Ok label="Masquée" /> : <Btn small kind="light" label="Masquer" onPress={hideNotification} />}
          />
          <Row title="Batterie" sub="Choisissez « Sans restriction »." right={<Btn small kind="light" label="Régler" onPress={openBatterySettings} />} />
          <Row
            title="Économie de batterie"
            sub="À l’arrêt, position approximative seulement, vérifiée plus souvent de 6 h à 20 h ; GPS précis dès que vous roulez."
            right={<Switch value={saver} onValueChange={toggleSaver} trackColor={{ true: C.orange, false: C.inputBorder }} thumbColor={C.white} accessibilityLabel="Économie de batterie" />}
          />
          <Row
            title="Rappel du soir"
            sub={reminder && !notif ? 'Bloqué : les notifications de l’app sont désactivées.' : 'Notification à 20 h s’il reste des trajets à classer.'}
            right={reminder && !notif ? <Btn small label="Corriger" onPress={() => Linking.openSettings()} /> : <Switch value={reminder} onValueChange={toggleReminder} trackColor={{ true: C.orange, false: C.inputBorder }} thumbColor={C.white} accessibilityLabel="Rappel du soir" />}
          />
        </Card>

        <SectionTitle>Carte des associés</SectionTitle>
        <TeamSharingCard key={driverId ?? 'none'} />

        <SectionTitle>Conducteur</SectionTitle>
        <Card>
          <Row
            first
            title={driver?.name ?? 'Non choisi'}
            right={<Btn small kind="light" label={changingDriver ? 'Fermer' : 'Changer'} onPress={() => setChangingDriver(!changingDriver)} />}
          />
          {changingDriver ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, padding: 14, paddingTop: 0 }}>
              {DRIVERS.map((d) => (
                <Pressable
                  key={d.id}
                  onPress={async () => {
                    // Sharing is personal: stop it (and remove the old name from the map) before switching.
                    if (d.id !== driverId && sharingOn()) await setSharing(false);
                    setSetting('driverId', d.id);
                    setDriverId(d.id);
                    setChangingDriver(false);
                  }}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: d.id === driverId }}
                  style={{
                    paddingHorizontal: 14,
                    minHeight: 40,
                    justifyContent: 'center',
                    borderRadius: 999,
                    backgroundColor: d.id === driverId ? C.black : C.white,
                    borderWidth: 1,
                    borderColor: d.id === driverId ? C.black : C.inputBorder,
                  }}
                >
                  <Text style={{ fontFamily: F.semibold, fontSize: 14, color: d.id === driverId ? C.white : C.black }}>{d.name}</Text>
                </Pressable>
              ))}
            </View>
          ) : null}
        </Card>

        <SectionTitle>Adresse</SectionTitle>
        <Card>
          <PlaceEditor title="Domicile" settingKey="home" help="Les trajets qui partent ou arrivent ici sont nommés « Domicile ». Reste sur ce téléphone." />
        </Card>

        <SectionTitle>Lieux nommés</SectionTitle>
        <Card>
          {places.length === 0 ? (
            <Text style={[s.small, { padding: 14 }]}>
              Aucun lieu pour l’instant. Dans un trajet, touchez « Nommer ce lieu » à côté d’une adresse (client, écocentre, fournisseur).
            </Text>
          ) : (
            places.map((p, i) => (
              <Row
                key={p.id}
                first={i === 0}
                title={p.name}
                right={
                  <Pressable onPress={() => removePlace(p)} accessibilityRole="button" accessibilityLabel={`Supprimer ${p.name}`} hitSlop={10} style={{ padding: 6 }}>
                    <Feather name="trash-2" size={18} color={C.muted} />
                  </Pressable>
                }
              />
            ))
          )}
        </Card>

        <SectionTitle>Odomètre {year}</SectionTitle>
        <Card style={{ padding: 14, gap: 8 }}>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <OdometerField year={year} which="start" label="1er janvier" />
            <OdometerField year={year} which="end" label="31 décembre" />
          </View>
          <Text style={s.small}>Le comptable s’en sert pour calculer le pourcentage d’usage affaires sur l’année.</Text>
        </Card>

        <SectionTitle>Application</SectionTitle>
        <Card>
          <Row
            first
            title={`Version ${installedVersion()}`}
            sub="Vos trajets sont conservés lors d’une mise à jour."
            right={<Btn small icon="download" label={checking ? 'Vérification…' : 'Mise à jour'} disabled={checking} onPress={update} />}
          />
          <Row
            title="Diagnostic"
            sub="Un trajet manqué ou bizarre ? Envoyez ce fichier pour qu’on l’analyse."
            right={<Btn small kind="light" label="Envoyer" onPress={sendDiagnostic} />}
          />
        </Card>
      </View>
    </ScrollView>
  );
}
