import { Feather } from '@expo/vector-icons';
import React, { useMemo, useRef, useState } from 'react';
import { Animated, PanResponder, Pressable, ScrollView, Text, View } from 'react-native';
import { Purpose, unclassifiedTrips, updateTrip } from '../db';
import { dayLabel, duration, km, time } from '../format';
import { C, F } from '../theme';
import { BackButton, BlackHeader, Btn, Card, Chip, H1, PURPOSE_OPTIONS, s } from '../ui';
import type { Nav } from './types';

export function ClassifyScreen({ tick, back }: Nav) {
  const queue = useMemo(() => unclassifiedTrips(), [tick]);
  const [total] = useState(() => Math.max(queue.length, 1));
  const [purpose, setPurpose] = useState<Purpose>('job');
  const pan = useRef(new Animated.Value(0)).current;
  const trip = queue[0];

  const classify = (dir: 1 | -1) => {
    if (!trip) return;
    if (dir === 1) updateTrip(trip.id, { category: 'business', purpose });
    else updateTrip(trip.id, { category: 'personal', purpose: null });
    setPurpose('job');
  };
  const classifyRef = useRef(classify);
  classifyRef.current = classify;

  const fling = (dir: 1 | -1) => {
    Animated.timing(pan, { toValue: dir * 520, duration: 180, useNativeDriver: false }).start(() => {
      classifyRef.current(dir);
      pan.setValue(0);
    });
  };
  const flingRef = useRef(fling);
  flingRef.current = fling;

  const responder = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > 12 && Math.abs(g.dx) > Math.abs(g.dy) * 1.5,
      onPanResponderMove: (_, g) => pan.setValue(g.dx),
      onPanResponderRelease: (_, g) => {
        if (g.dx > 110) flingRef.current(1);
        else if (g.dx < -110) flingRef.current(-1);
        else Animated.spring(pan, { toValue: 0, useNativeDriver: false }).start();
      },
      onPanResponderTerminate: () => Animated.spring(pan, { toValue: 0, useNativeDriver: false }).start(),
    }),
  ).current;

  const rotate = pan.interpolate({ inputRange: [-300, 0, 300], outputRange: ['-8deg', '0deg', '8deg'] });
  const affOpacity = pan.interpolate({ inputRange: [0, 110], outputRange: [0, 1], extrapolate: 'clamp' });
  const persoOpacity = pan.interpolate({ inputRange: [-110, 0], outputRange: [1, 0], extrapolate: 'clamp' });
  const doneCount = total - queue.length;

  return (
    <View style={{ flex: 1, backgroundColor: C.ground }}>
      <BlackHeader style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <BackButton onPress={back} />
        <H1 style={{ fontSize: 26, lineHeight: 28 }}>À classer</H1>
        <Text style={{ fontFamily: F.cond700, fontSize: 18, color: C.orange, minWidth: 44, textAlign: 'right' }}>
          {trip ? `${doneCount + 1} / ${total}` : `${total} / ${total}`}
        </Text>
      </BlackHeader>

      {trip ? (
        <ScrollView contentContainerStyle={{ padding: 16, gap: 14 }} scrollEnabled={false}>
          <View>
            <Animated.View {...responder.panHandlers} style={{ transform: [{ translateX: pan }, { rotate }] }}>
              <Card style={{ padding: 18, gap: 14, shadowColor: '#000', shadowOpacity: 0.1, shadowRadius: 16, elevation: 4 }}>
                <Text style={s.label}>
                  {dayLabel(trip.start_ts)} · {time(trip.start_ts)} – {time(trip.end_ts)}
                </Text>
                <View style={{ flexDirection: 'row', gap: 12 }}>
                  <View style={{ alignItems: 'center', paddingVertical: 6, gap: 4, width: 14 }}>
                    <View style={{ width: 10, height: 10, borderRadius: 5, borderWidth: 3, borderColor: C.black }} />
                    <View style={{ width: 2, flex: 1, backgroundColor: '#D6D0C6' }} />
                    <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: C.orange }} />
                  </View>
                  <View style={{ flex: 1, gap: 14 }}>
                    <View>
                      <Text style={s.label}>Départ · {time(trip.start_ts)}</Text>
                      <Text style={{ fontFamily: F.semibold, fontSize: 16, marginTop: 2 }}>{trip.start_label ?? 'Adresse en cours…'}</Text>
                    </View>
                    <View>
                      <Text style={s.label}>Arrivée · {time(trip.end_ts)}</Text>
                      <Text style={{ fontFamily: F.semibold, fontSize: 16, marginTop: 2 }}>{trip.end_label ?? 'Adresse en cours…'}</Text>
                    </View>
                  </View>
                </View>
                <View style={{ flexDirection: 'row', borderTopWidth: 1, borderTopColor: C.divider, paddingTop: 12 }}>
                  <View style={{ flex: 1 }}>
                    <Text style={s.small}>Distance</Text>
                    <Text style={{ fontFamily: F.cond800, fontSize: 24 }}>{km(trip.distance_m)}</Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={s.small}>Durée</Text>
                    <Text style={{ fontFamily: F.cond800, fontSize: 24 }}>{duration(trip.end_ts - trip.start_ts)}</Text>
                  </View>
                </View>
                <View>
                  <Text style={[s.label, { marginBottom: 8 }]}>Si affaires, motif :</Text>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                    {PURPOSE_OPTIONS.map((p) => (
                      <Chip key={p.id} label={p.label} on={p.id === purpose} onPress={() => setPurpose(p.id)} />
                    ))}
                  </View>
                </View>
              </Card>
              <Animated.View pointerEvents="none" style={{ position: 'absolute', top: 14, right: 14, opacity: affOpacity }}>
                <Text style={{ fontFamily: F.cond800, fontSize: 22, color: C.black, backgroundColor: C.orange, paddingHorizontal: 10, borderRadius: 6 }}>
                  AFFAIRES
                </Text>
              </Animated.View>
              <Animated.View pointerEvents="none" style={{ position: 'absolute', top: 14, left: 14, opacity: persoOpacity }}>
                <Text style={{ fontFamily: F.cond800, fontSize: 22, color: C.white, backgroundColor: C.black, paddingHorizontal: 10, borderRadius: 6 }}>
                  PERSO
                </Text>
              </Animated.View>
            </Animated.View>
          </View>

          <Text style={[s.small, { textAlign: 'center', fontSize: 13 }]}>Glissez à gauche pour Perso, à droite pour Affaires</Text>

          <View style={{ flexDirection: 'row', justifyContent: 'space-around', marginTop: 4 }}>
            <View style={{ alignItems: 'center', gap: 8 }}>
              <Pressable
                onPress={() => fling(-1)}
                accessibilityRole="button"
                accessibilityLabel="Classer comme perso"
                style={{ width: 72, height: 72, borderRadius: 36, backgroundColor: C.chip, alignItems: 'center', justifyContent: 'center' }}
              >
                <Feather name="home" size={28} color={C.warm} />
              </Pressable>
              <Text style={{ fontFamily: F.cond700, fontSize: 17, textTransform: 'uppercase', color: C.warm }}>Perso</Text>
            </View>
            <View style={{ alignItems: 'center', gap: 8 }}>
              <Pressable
                onPress={() => fling(1)}
                accessibilityRole="button"
                accessibilityLabel="Classer comme affaires"
                style={{ width: 72, height: 72, borderRadius: 36, backgroundColor: C.orange, alignItems: 'center', justifyContent: 'center', elevation: 4 }}
              >
                <Feather name="truck" size={28} color={C.black} />
              </Pressable>
              <Text style={{ fontFamily: F.cond800, fontSize: 17, textTransform: 'uppercase', color: C.orangeDark }}>Affaires</Text>
            </View>
          </View>
        </ScrollView>
      ) : (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 28, gap: 14 }}>
          <View style={{ width: 88, height: 88, borderRadius: 44, backgroundColor: C.orangeTint, alignItems: 'center', justifyContent: 'center' }}>
            <Feather name="check" size={42} color={C.orangeDark} />
          </View>
          <Text style={{ fontFamily: F.cond800, fontSize: 34, textTransform: 'uppercase', textAlign: 'center' }}>Tout est classé</Text>
          <Text style={[s.small, { fontSize: 15, textAlign: 'center' }]}>Les prochains trajets apparaîtront ici automatiquement.</Text>
          <Btn label="Retour aux trajets" onPress={back} style={{ alignSelf: 'stretch', marginTop: 8 }} />
        </View>
      )}
    </View>
  );
}
