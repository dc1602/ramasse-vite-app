import { Feather } from '@expo/vector-icons';
import Constants from 'expo-constants';
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, AppState, Linking, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { getSetting, Place, setSetting } from '../db';
import { Odometer } from '../report';
import {
  currentPlace,
  ensureShopForCompany,
  geocodePlace,
  isTracking,
  locationPermission,
  LocationPermission,
  startTracking,
} from '../tracking';
import { C, DRIVERS, driverById, F } from '../theme';
import { BlackHeader, Btn, Card, H1, Logo, s, SectionTitle } from '../ui';
import { notificationsGranted, openBatterySettings } from './Onboarding';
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
  const [notif, setNotif] = useState(true);
  const [driverId, setDriverId] = useState<string | null>(getSetting<string | null>('driverId', null));
  const [changingDriver, setChangingDriver] = useState(false);
  const [shop, setShop] = useState<Place | null>(getSetting<Place | null>('shop', null));
  const year = new Date().getFullYear();
  const driver = driverById(driverId);

  const refresh = useCallback(async () => {
    setTracking(await isTracking());
    setLoc(await locationPermission());
    setNotif(await notificationsGranted());
    setShop(getSetting<Place | null>('shop', null));
  }, []);

  useEffect(() => {
    refresh();
    const sub = AppState.addEventListener('change', (st) => st === 'active' && refresh());
    return () => sub.remove();
  }, [refresh, tick]);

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
          <Row title="Notification de suivi" right={notif ? <Ok label="Permise" /> : <Btn small label="Corriger" onPress={() => Linking.openSettings()} />} />
          <Row title="Batterie" sub="Choisissez « Sans restriction »." right={<Btn small kind="light" label="Régler" onPress={openBatterySettings} />} />
        </Card>

        <SectionTitle>Conducteur</SectionTitle>
        <Card>
          <Row
            first
            title={driver?.name ?? 'Non choisi'}
            sub={driver?.company}
            right={<Btn small kind="light" label={changingDriver ? 'Fermer' : 'Changer'} onPress={() => setChangingDriver(!changingDriver)} />}
          />
          {changingDriver ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, padding: 14, paddingTop: 0 }}>
              {DRIVERS.map((d) => (
                <Pressable
                  key={d.id}
                  onPress={async () => {
                    setSetting('driverId', d.id);
                    setDriverId(d.id);
                    setChangingDriver(false);
                    await ensureShopForCompany(d.company);
                    setShop(getSetting<Place | null>('shop', null));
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

        <SectionTitle>Adresses</SectionTitle>
        <Card>
          <PlaceEditor title="Domicile" settingKey="home" help="Les trajets domicile ↔ atelier sont classés Perso tout seuls. Reste sur ce téléphone." />
          <Row
            title="Atelier"
            sub={shop?.label ?? 'Adresse de l’atelier à venir'}
            right={<Feather name="lock" size={16} color={C.muted} accessibilityLabel="Adresse fixe" />}
          />
        </Card>

        <SectionTitle>Odomètre {year}</SectionTitle>
        <Card style={{ padding: 14, gap: 8 }}>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <OdometerField year={year} which="start" label="1er janvier" />
            <OdometerField year={year} which="end" label="31 décembre" />
          </View>
          <Text style={s.small}>Le comptable s’en sert pour calculer le pourcentage d’usage affaires sur l’année.</Text>
        </Card>

        <Text style={[s.small, { textAlign: 'center', marginTop: 20 }]}>Ramasse Vite · version {Constants.expoConfig?.version ?? '1.0.0'}</Text>
      </View>
    </ScrollView>
  );
}
