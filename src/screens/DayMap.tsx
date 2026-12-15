import React, { useMemo } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { tripsBetween } from '../db';
import { dayLabel, km, startOfDay, time } from '../format';
import { RouteMap, routeOf } from '../RouteMap';
import { C, F } from '../theme';
import { BackButton, BlackHeader, Card, H1, routeLabel, s, tripTag } from '../ui';
import type { Nav } from './types';

/** All the trips of one day on a map, numbered in order. */
export function DayMapScreen({ ts, back, openTrip, tick }: Nav & { ts: number }) {
  const trips = useMemo(() => {
    const from = startOfDay(ts);
    const next = new Date(from);
    next.setDate(next.getDate() + 1); // not + 24 h: some days have 23 or 25
    return tripsBetween(from, next.getTime()).reverse();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ts, tick]);
  const mapped = useMemo(() => trips.filter((t) => routeOf(t) !== null), [trips]);
  const total = trips.reduce((m, t) => m + t.distance_m, 0);

  return (
    <View style={{ flex: 1, backgroundColor: C.ground }}>
      <BlackHeader>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <BackButton onPress={back} />
          <View style={{ flex: 1 }}>
            <H1 style={{ fontSize: 26, lineHeight: 28 }}>{dayLabel(ts)}</H1>
            <Text style={{ fontFamily: F.semibold, fontSize: 13, color: C.onDark }}>
              {trips.length} trajet{trips.length > 1 ? 's' : ''} · {km(total)}
            </Text>
          </View>
        </View>
      </BlackHeader>
      <RouteMap trips={mapped} style={{ flex: 1 }} />
      <View style={{ maxHeight: '40%', borderTopWidth: 1, borderTopColor: C.border }}>
        <ScrollView contentContainerStyle={{ padding: 12 }}>
          <Card>
            {trips.map((t, i) => {
              const n = mapped.indexOf(t);
              const tag = tripTag(t);
              return (
                <Pressable
                  key={t.id}
                  onPress={() => openTrip(t.id)}
                  accessibilityRole="button"
                  style={({ pressed }) => [s.row, i > 0 && s.rowBorder, pressed && { backgroundColor: C.ground }]}
                >
                  <View style={[s.rowIcon, { backgroundColor: tag.bg }]}>
                    <Text style={{ fontFamily: F.cond800, fontSize: 18, color: tag.fg }}>{n >= 0 ? n + 1 : '–'}</Text>
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={s.rowTitle} numberOfLines={2}>
                      {routeLabel(t)}
                    </Text>
                    <Text style={[s.meta, { marginTop: 2 }]}>
                      {time(t.start_ts)} – {time(t.end_ts)}
                      {n < 0 ? ' · sans position' : ''}
                    </Text>
                  </View>
                  <Text style={s.rowKm}>{km(t.distance_m)}</Text>
                </Pressable>
              );
            })}
          </Card>
        </ScrollView>
      </View>
    </View>
  );
}
