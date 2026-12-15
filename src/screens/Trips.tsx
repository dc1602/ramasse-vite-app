import { Feather } from "@expo/vector-icons";
import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Animated,
  PanResponder,
  Pressable,
  ScrollView,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import {
  recentTrips,
  Trip,
  tripsBetween,
  unclassifiedTrips,
  updateTrip,
} from "../db";
import { dayLabel, km, monthLabel, pct, time } from "../format";
import { computeStats } from "../report";
import { getActiveTrip, isTracking } from "../tracking";
import { C, F } from "../theme";
import {
  BlackHeader,
  Btn,
  Card,
  H1,
  Logo,
  routeLabel,
  s,
  SectionTitle,
  StatTile,
  TripRow,
} from "../ui";
import type { Nav } from "./types";

/**
 * The "À classer" card can be swiped: right = Affaires, left = Perso (same as the two buttons).
 * Only a clearly horizontal drag is taken, so the page still scrolls and the buttons still tap.
 */
function SwipeToClassify({
  tripId,
  onSwipe,
  children,
}: {
  tripId: number;
  onSwipe: (dir: 1 | -1) => void;
  children: React.ReactNode;
}) {
  const { width } = useWindowDimensions();
  const threshold = Math.min(110, width * 0.28);
  const pan = useRef(new Animated.Value(0)).current;
  const fade = useRef(new Animated.Value(1)).current;
  const onSwipeRef = useRef(onSwipe);
  onSwipeRef.current = onSwipe;

  // Next trip slides in: reset position and fade in.
  useEffect(() => {
    pan.setValue(0);
    fade.setValue(0);
    Animated.timing(fade, {
      toValue: 1,
      duration: 160,
      useNativeDriver: false,
    }).start();
  }, [tripId, pan, fade]);

  const responder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponderCapture: (_, g) =>
          Math.abs(g.dx) > 12 && Math.abs(g.dx) > Math.abs(g.dy) * 1.5,
        onPanResponderTerminationRequest: () => false,
        onPanResponderMove: (_, g) => pan.setValue(g.dx),
        onPanResponderRelease: (_, g) => {
          const flick = Math.abs(g.vx) > 0.8 && Math.abs(g.dx) > 40;
          const dir: 0 | 1 | -1 =
            g.dx > threshold || (flick && g.dx > 0)
              ? 1
              : g.dx < -threshold || (flick && g.dx < 0)
                ? -1
                : 0;
          if (dir === 0) {
            Animated.spring(pan, {
              toValue: 0,
              useNativeDriver: false,
            }).start();
            return;
          }
          Animated.timing(pan, {
            toValue: dir * width,
            duration: 170,
            useNativeDriver: false,
          }).start(() => onSwipeRef.current(dir));
        },
        onPanResponderTerminate: () =>
          Animated.spring(pan, { toValue: 0, useNativeDriver: false }).start(),
      }),
    [pan, threshold, width],
  );

  const rotate = pan.interpolate({
    inputRange: [-width, 0, width],
    outputRange: ["-6deg", "0deg", "6deg"],
  });
  const affOpacity = pan.interpolate({
    inputRange: [0, threshold],
    outputRange: [0, 1],
    extrapolate: "clamp",
  });
  const persoOpacity = pan.interpolate({
    inputRange: [-threshold, 0],
    outputRange: [1, 0],
    extrapolate: "clamp",
  });

  return (
    <Animated.View
      {...responder.panHandlers}
      style={{ opacity: fade, transform: [{ translateX: pan }, { rotate }] }}
    >
      {children}
      <Animated.View
        pointerEvents="none"
        style={[
          stamp,
          {
            left: 14,
            borderColor: C.orange,
            opacity: affOpacity,
            transform: [{ rotate: "-8deg" }],
          },
        ]}
      >
        <Text style={[stampText, { color: C.orangeDark }]}>Affaires</Text>
      </Animated.View>
      <Animated.View
        pointerEvents="none"
        style={[
          stamp,
          {
            right: 14,
            borderColor: C.black,
            opacity: persoOpacity,
            transform: [{ rotate: "8deg" }],
          },
        ]}
      >
        <Text style={[stampText, { color: C.black }]}>Perso</Text>
      </Animated.View>
    </Animated.View>
  );
}

const stamp = {
  position: "absolute" as const,
  top: 12,
  borderWidth: 3,
  borderRadius: 8,
  paddingHorizontal: 10,
  paddingVertical: 2,
  backgroundColor: C.white,
};
const stampText = {
  fontFamily: F.cond800,
  fontSize: 24,
  textTransform: "uppercase" as const,
  letterSpacing: 1,
};

export function TripsScreen({
  tick,
  openTrip,
  openClassify,
  openBulk,
  openAddTrip,
  goTab,
}: Nav) {
  const [tracking, setTracking] = useState<boolean | null>(null);

  useEffect(() => {
    isTracking().then(setTracking);
  }, [tick]);

  const data = useMemo(() => {
    const now = new Date();
    const from = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
    const to = new Date(now.getFullYear(), now.getMonth() + 1, 1).getTime();
    const stats = computeStats(tripsBetween(from, to));
    const todo = unclassifiedTrips();
    const recent = recentTrips(80);
    const groups: { label: string; trips: Trip[] }[] = [];
    for (const t of recent) {
      const label = dayLabel(t.start_ts);
      const g = groups[groups.length - 1];
      if (g && g.label === label) g.trips.push(t);
      else groups.push({ label, trips: [t] });
    }
    return {
      stats,
      todo,
      groups,
      month: monthLabel(now.getFullYear(), now.getMonth()),
      active: getActiveTrip(),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tick]);

  const next = data.todo[0];

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: C.ground }}
      contentContainerStyle={{ paddingBottom: 24 }}
    >
      <BlackHeader>
        <View
          style={{
            flexDirection: "row",
            justifyContent: "space-between",
            alignItems: "center",
          }}
        >
          <Logo />
          <Pressable
            onPress={() => goTab("settings")}
            accessibilityRole="button"
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 6,
              backgroundColor: C.black3,
              borderRadius: 999,
              paddingHorizontal: 10,
              paddingVertical: 6,
            }}
          >
            <View
              style={{
                width: 8,
                height: 8,
                borderRadius: 4,
                backgroundColor: tracking ? C.orange : "#8A8580",
              }}
            />
            <Text
              style={{ fontFamily: F.semibold, fontSize: 12, color: C.onDark }}
            >
              {tracking == null
                ? "…"
                : tracking
                  ? "Suivi actif"
                  : "Suivi arrêté"}
            </Text>
          </Pressable>
        </View>
        <View
          style={{
            flexDirection: "row",
            justifyContent: "space-between",
            alignItems: "flex-end",
          }}
        >
          <H1>Trajets</H1>
          <Text
            style={{
              fontFamily: F.semibold,
              fontSize: 14,
              color: C.onDark,
              marginBottom: 4,
            }}
          >
            {data.month}
          </Text>
        </View>
        <View style={{ flexDirection: "row", gap: 10 }}>
          <StatTile
            dark
            value={km(data.stats.businessM)}
            label="affaires ce mois-ci"
          />
          <StatTile
            dark
            accent
            value={pct(data.stats.businessShare)}
            label="usage affaires"
          />
        </View>
      </BlackHeader>

      <View style={{ paddingHorizontal: 16, paddingTop: 16 }}>
        {tracking === false ? (
          <Card
            style={{
              padding: 14,
              marginBottom: 12,
              borderColor: C.orange,
              borderWidth: 2,
              gap: 10,
            }}
          >
            <Text style={{ fontFamily: F.semibold, fontSize: 14 }}>
              Le suivi est arrêté. Vos trajets ne sont pas enregistrés.
            </Text>
            <Btn
              label="Régler le suivi"
              small
              onPress={() => goTab("settings")}
            />
          </Card>
        ) : null}

        {data.active ? (
          <Card
            style={{
              padding: 14,
              marginBottom: 12,
              flexDirection: "row",
              alignItems: "center",
              gap: 12,
            }}
          >
            <View
              style={{
                width: 38,
                height: 38,
                borderRadius: 10,
                backgroundColor: C.black,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Feather name="navigation" size={18} color={C.orange} />
            </View>
            <View style={{ flex: 1 }}>
              <Text
                style={{
                  fontFamily: F.cond800,
                  fontSize: 18,
                  textTransform: "uppercase",
                }}
              >
                En route
              </Text>
              <Text style={s.small}>
                Depuis {time(data.active.startTs)} · {km(data.active.distance)}
              </Text>
            </View>
          </Card>
        ) : null}

        {next ? (
          <SwipeToClassify
            tripId={next.id}
            onSwipe={(dir) =>
              dir === 1
                ? updateTrip(next.id, { category: "business", purpose: "job" })
                : updateTrip(next.id, { category: "personal" })
            }
          >
            <Card style={{ padding: 16, gap: 12 }}>
              <View
                style={{
                  flexDirection: "row",
                  justifyContent: "space-between",
                  alignItems: "center",
                }}
              >
                <Text
                  style={{
                    fontFamily: F.cond800,
                    fontSize: 20,
                    textTransform: "uppercase",
                  }}
                >
                  À classer
                </Text>
                <View
                  style={{
                    backgroundColor: C.orangeTint,
                    borderRadius: 999,
                    paddingHorizontal: 9,
                    paddingVertical: 3,
                  }}
                >
                  <Text
                    style={{
                      fontFamily: F.bold,
                      fontSize: 12,
                      color: C.orangeDark,
                    }}
                  >
                    {data.todo.length} trajet{data.todo.length > 1 ? "s" : ""}
                  </Text>
                </View>
              </View>
              <View
                style={{ flexDirection: "row", alignItems: "center", gap: 12 }}
              >
                <View style={{ flex: 1 }}>
                  <Text
                    style={{ fontFamily: F.semibold, fontSize: 15 }}
                    numberOfLines={2}
                  >
                    {routeLabel(next)}
                  </Text>
                  <Text style={[s.small, { fontSize: 13, marginTop: 2 }]}>
                    {dayLabel(next.start_ts)} · {time(next.start_ts)}
                  </Text>
                </View>
                <Text style={{ fontFamily: F.bold, fontSize: 15 }}>
                  {km(next.distance_m)}
                </Text>
              </View>
              <View style={{ flexDirection: "row", gap: 10 }}>
                <Btn
                  kind="light"
                  icon="arrow-left"
                  label="Perso"
                  style={{ flex: 1, minHeight: 46 }}
                  onPress={() => updateTrip(next.id, { category: "personal" })}
                />
                <Btn
                  iconRight="arrow-right"
                  label="Affaires"
                  style={{ flex: 1, minHeight: 46 }}
                  onPress={() =>
                    updateTrip(next.id, {
                      category: "business",
                      purpose: "job",
                    })
                  }
                />
              </View>
              <Text style={[s.small, { textAlign: "center", marginTop: -4 }]}>
                Ou glissez la carte : ← perso · affaires →
              </Text>
              {data.todo.length > 1 ? (
                <View style={{ flexDirection: "row", gap: 10 }}>
                  <Btn
                    kind="outline"
                    small
                    label="Un par un"
                    icon="layers"
                    style={{ flex: 1 }}
                    onPress={openClassify}
                  />
                  <Btn
                    kind="outline"
                    small
                    label="En lot"
                    icon="check-square"
                    style={{ flex: 1 }}
                    onPress={openBulk}
                  />
                </View>
              ) : null}
            </Card>
          </SwipeToClassify>
        ) : null}

        <Btn
          kind="ghost"
          small
          icon="plus"
          label="Ajouter un trajet oublié"
          onPress={openAddTrip}
          style={{ marginTop: 6 }}
        />

        {data.groups.length === 0 ? (
          <Card
            style={{ padding: 20, marginTop: 12, alignItems: "center", gap: 8 }}
          >
            <Feather name="navigation" size={28} color={C.orange} />
            <Text
              style={{
                fontFamily: F.cond800,
                fontSize: 20,
                textTransform: "uppercase",
              }}
            >
              Aucun trajet encore
            </Text>
            <Text style={[s.small, { textAlign: "center", fontSize: 14 }]}>
              Prenez la route : l’app s’occupe du reste.
            </Text>
          </Card>
        ) : (
          data.groups.map((g) => (
            <View key={g.label}>
              <SectionTitle>{g.label}</SectionTitle>
              <Card>
                {g.trips.map((t, i) => (
                  <TripRow
                    key={t.id}
                    trip={t}
                    first={i === 0}
                    onPress={() => openTrip(t.id)}
                  />
                ))}
              </Card>
            </View>
          ))
        )}
      </View>
    </ScrollView>
  );
}
