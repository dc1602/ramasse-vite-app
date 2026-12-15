import { Feather } from '@expo/vector-icons';
import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { bulkUpdateTrips, Purpose, unclassifiedTrips } from '../db';
import { dayLabel, km, time } from '../format';
import { C, F } from '../theme';
import { BackButton, BlackHeader, Btn, Card, Chip, H1, PURPOSE_OPTIONS, routeLabel, s } from '../ui';
import type { Nav } from './types';

export function BulkScreen({ tick, back }: Nav) {
  const insets = useSafeAreaInsets();
  const trips = useMemo(() => unclassifiedTrips(), [tick]);
  const [selected, setSelected] = useState<Set<number>>(() => new Set(trips.map((t) => t.id)));
  const [purpose, setPurpose] = useState<Purpose>('job');
  const chosen = trips.filter((t) => selected.has(t.id));
  const allOn = chosen.length === trips.length && trips.length > 0;

  const toggle = (id: number) => {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelected(next);
  };

  const apply = (business: boolean) => {
    bulkUpdateTrips(
      chosen.map((t) => t.id),
      business ? { category: 'business', purpose } : { category: 'personal', purpose: null },
    );
    setSelected(new Set());
  };

  return (
    <View style={{ flex: 1, backgroundColor: C.ground }}>
      <BlackHeader style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <BackButton onPress={back} />
        <H1 style={{ fontSize: 26, lineHeight: 28, flex: 1 }}>Classer en lot</H1>
        {trips.length > 0 ? (
          <Pressable
            onPress={() => setSelected(allOn ? new Set() : new Set(trips.map((t) => t.id)))}
            accessibilityRole="button"
            style={{ paddingVertical: 8, paddingHorizontal: 4 }}
          >
            <Text style={{ fontFamily: F.semibold, fontSize: 14, color: C.orange }}>{allOn ? 'Aucun' : 'Tous'}</Text>
          </Pressable>
        ) : null}
      </BlackHeader>

      {trips.length === 0 ? (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 28, gap: 14 }}>
          <View style={{ width: 88, height: 88, borderRadius: 44, backgroundColor: C.orangeTint, alignItems: 'center', justifyContent: 'center' }}>
            <Feather name="check" size={42} color={C.orangeDark} />
          </View>
          <Text style={{ fontFamily: F.cond800, fontSize: 34, textTransform: 'uppercase' }}>Tout est classé</Text>
          <Btn label="Retour aux trajets" onPress={back} style={{ alignSelf: 'stretch' }} />
        </View>
      ) : (
        <>
          <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 24 }}>
            <Card>
              {trips.map((t, i) => {
                const on = selected.has(t.id);
                return (
                  <Pressable
                    key={t.id}
                    onPress={() => toggle(t.id)}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: on }}
                    style={[s.row, i > 0 && s.rowBorder]}
                  >
                    <View
                      style={{
                        width: 26,
                        height: 26,
                        borderRadius: 7,
                        borderWidth: 2,
                        borderColor: on ? C.black : C.inputBorder,
                        backgroundColor: on ? C.black : C.white,
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      {on ? <Feather name="check" size={16} color={C.orange} /> : null}
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={s.rowTitle} numberOfLines={2}>
                        {routeLabel(t)}
                      </Text>
                      <Text style={[s.meta, { marginTop: 2 }]}>
                        {dayLabel(t.start_ts)} · {time(t.start_ts)}
                      </Text>
                    </View>
                    <Text style={s.rowKm}>{km(t.distance_m)}</Text>
                  </Pressable>
                );
              })}
            </Card>
          </ScrollView>
          <View style={{ backgroundColor: C.white, borderTopWidth: 1, borderTopColor: C.border, padding: 16, paddingBottom: Math.max(insets.bottom, 16), gap: 10 }}>
            <Text style={s.label}>Si affaires, motif :</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              {PURPOSE_OPTIONS.map((p) => (
                <Chip key={p.id} label={p.label} on={p.id === purpose} onPress={() => setPurpose(p.id)} />
              ))}
            </View>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Btn kind="light" label={`Perso (${chosen.length})`} style={{ flex: 1 }} disabled={chosen.length === 0} onPress={() => apply(false)} />
              <Btn label={`Affaires (${chosen.length})`} style={{ flex: 1 }} disabled={chosen.length === 0} onPress={() => apply(true)} />
            </View>
          </View>
        </>
      )}
    </View>
  );
}
