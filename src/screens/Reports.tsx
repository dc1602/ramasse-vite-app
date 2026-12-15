import { Feather } from '@expo/vector-icons';
import React, { useMemo, useState } from 'react';
import { Alert, Pressable, ScrollView, Text, View } from 'react-native';
import { getSetting, tripsBetween } from '../db';
import { km, monthLabel, pct } from '../format';
import { computeStats, Odometer, shareCsv, shareLogbookPdf } from '../report';
import { C, driverById, F } from '../theme';
import { BlackHeader, Btn, Card, H1, Logo, s, Segmented, StatTile } from '../ui';
import type { Nav } from './types';

type Mode = 'month' | 'year';

export function ReportsScreen({ tick, openClassify }: Nav) {
  const [mode, setMode] = useState<Mode>('month');
  const [offset, setOffset] = useState(0); // 0 = current period, -1 = previous…
  const [busy, setBusy] = useState(false);

  const view = useMemo(() => {
    const now = new Date();
    let from: Date;
    let to: Date;
    let label: string;
    if (mode === 'month') {
      from = new Date(now.getFullYear(), now.getMonth() + offset, 1);
      to = new Date(from.getFullYear(), from.getMonth() + 1, 1);
      label = monthLabel(from.getFullYear(), from.getMonth());
    } else {
      from = new Date(now.getFullYear() + offset, 0, 1);
      to = new Date(from.getFullYear() + 1, 0, 1);
      label = `Année ${from.getFullYear()}`;
    }
    const trips = tripsBetween(from.getTime(), to.getTime());
    const stats = computeStats(trips);
    const year = from.getFullYear();
    const odo = getSetting<Record<string, Odometer>>('odometer', {})[String(year)];
    const driver = driverById(getSetting<string | null>('driverId', null));
    return { from, label, trips, stats, year, odo, driver };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, offset, tick]);

  const { stats } = view;
  const maxPurpose = Math.max(1, ...stats.byPurpose.map((p) => p.m));
  const odoTotal = view.odo?.start != null && view.odo?.end != null && view.odo.end > view.odo.start ? view.odo.end - view.odo.start : null;

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } catch {
      Alert.alert('Export impossible', 'Réessayez dans un instant.');
    } finally {
      setBusy(false);
    }
  };

  const fileBase = `trajets-${(view.driver?.name ?? 'conducteur').toLowerCase()}-${mode === 'month' ? `${view.year}-${String(view.from.getMonth() + 1).padStart(2, '0')}` : view.year}`;

  return (
    <ScrollView style={{ flex: 1, backgroundColor: C.ground }} contentContainerStyle={{ paddingBottom: 28 }}>
      <BlackHeader>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <H1>Rapports</H1>
          <Logo />
        </View>
        <Segmented
          dark
          options={[
            { id: 'month', label: 'Mois' },
            { id: 'year', label: 'Année' },
          ]}
          value={mode}
          onChange={(m) => {
            setMode(m);
            setOffset(0);
          }}
        />
      </BlackHeader>

      <View style={{ paddingHorizontal: 16, paddingTop: 14, gap: 12 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Pressable onPress={() => setOffset(offset - 1)} accessibilityRole="button" accessibilityLabel="Période précédente" style={{ padding: 10 }}>
            <Feather name="chevron-left" size={24} color={C.black} />
          </Pressable>
          <Text style={{ fontFamily: F.cond800, fontSize: 22, textTransform: 'uppercase' }}>{view.label}</Text>
          <Pressable
            onPress={() => offset < 0 && setOffset(offset + 1)}
            accessibilityRole="button"
            accessibilityLabel="Période suivante"
            style={{ padding: 10, opacity: offset < 0 ? 1 : 0.25 }}
          >
            <Feather name="chevron-right" size={24} color={C.black} />
          </Pressable>
        </View>

        <Card style={{ padding: 16 }}>
          <Text style={s.label}>
            {view.driver ? `${view.driver.name} · ${view.driver.company}` : 'Conducteur'} · affaires
          </Text>
          <Text style={{ fontFamily: F.cond800, fontSize: 46, lineHeight: 50, marginTop: 4 }}>{km(stats.businessM)}</Text>
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
            <StatTile accent value={pct(stats.businessShare)} label="usage affaires" />
            <StatTile value={km(stats.personalM)} label="perso" />
            <StatTile value={String(stats.trips)} label="trajets" />
          </View>
        </Card>

        {stats.unclassified > 0 ? (
          <Card style={{ padding: 14, borderColor: C.orange, borderWidth: 2, gap: 10 }}>
            <Text style={{ fontFamily: F.semibold, fontSize: 14 }}>
              {stats.unclassified} trajet{stats.unclassified > 1 ? 's' : ''} ({km(stats.unclassifiedM)}) à classer. Ils ne comptent pas encore.
            </Text>
            <Btn small label="Classer maintenant" onPress={openClassify} />
          </Card>
        ) : null}

        {stats.byPurpose.length > 0 ? (
          <Card style={{ padding: 16, gap: 12 }}>
            <Text style={{ fontFamily: F.cond800, fontSize: 18, textTransform: 'uppercase' }}>Par motif</Text>
            {stats.byPurpose.map((p) => (
              <View key={p.label}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                  <Text style={{ fontFamily: F.semibold, fontSize: 14 }}>{p.label}</Text>
                  <Text style={{ fontFamily: F.bold, fontSize: 14 }}>{km(p.m)}</Text>
                </View>
                <View style={{ height: 8, borderRadius: 4, backgroundColor: C.divider, marginTop: 6, overflow: 'hidden' }}>
                  <View style={{ width: `${(p.m / maxPurpose) * 100}%`, height: 8, backgroundColor: C.orange }} />
                </View>
              </View>
            ))}
          </Card>
        ) : null}

        {mode === 'year' ? (
          <Card style={{ padding: 16, gap: 6 }}>
            <Text style={{ fontFamily: F.cond800, fontSize: 18, textTransform: 'uppercase' }}>Odomètre {view.year}</Text>
            <Text style={s.body}>
              1er janvier : {view.odo?.start != null ? `${view.odo.start} km` : '—'} · 31 décembre : {view.odo?.end != null ? `${view.odo.end} km` : '—'}
            </Text>
            {odoTotal ? (
              <Text style={s.body}>
                Total parcouru : {odoTotal} km · usage affaires {pct(stats.businessM / 1000 / odoTotal)}
              </Text>
            ) : (
              <Text style={s.small}>Entrez les lectures dans Réglages pour un pourcentage basé sur l’odomètre.</Text>
            )}
          </Card>
        ) : null}

        <Btn
          icon="file-text"
          label={busy ? 'Préparation…' : 'Registre PDF'}
          disabled={busy}
          onPress={() =>
            run(() =>
              shareLogbookPdf({
                driver: view.driver?.name ?? '',
                company: view.driver?.company ?? '',
                periodLabel: view.label,
                trips: view.trips,
                stats,
                odometer: mode === 'year' ? view.odo : undefined,
                year: view.year,
              }),
            )
          }
        />
        <Btn kind="outline" icon="download" label="Exporter en CSV" disabled={busy} onPress={() => run(() => shareCsv(view.trips, `${fileBase}.csv`))} />
        <Text style={[s.small, { textAlign: 'center' }]}>
          Le registre liste chaque trajet d’affaires : date, destination, motif et km. Envoyez-le à votre comptable depuis le menu de partage.
        </Text>
      </View>
    </ScrollView>
  );
}
