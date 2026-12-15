import { Feather } from '@expo/vector-icons';
import React from 'react';
import { Image, Pressable, StyleProp, StyleSheet, Text, TextStyle, View, ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Category, Purpose, purposeLabel, Trip } from './db';
import { km, time } from './format';
import { C, F } from './theme';

export type IconName = React.ComponentProps<typeof Feather>['name'];

const logo = require('../assets/logo-rvrs.png');

export function Logo() {
  return <Image source={logo} style={{ width: 132, height: 36 }} resizeMode="contain" accessibilityLabel="Ramasse Vite" />;
}

/** Orange dashes on black, like the website's header line. */
export function DashLine() {
  return (
    <View style={s.dashRow} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {Array.from({ length: 34 }).map((_, i) => (
        <View key={i} style={s.dash} />
      ))}
    </View>
  );
}

export function BlackHeader({ children, style }: { children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  const insets = useSafeAreaInsets();
  return (
    <View>
      <View style={[s.header, { paddingTop: insets.top + 14 }, style]}>{children}</View>
      <DashLine />
    </View>
  );
}

export function H1({ children, style }: { children: React.ReactNode; style?: StyleProp<TextStyle> }) {
  return <Text style={[s.h1, style]}>{children}</Text>;
}

export function SectionTitle({ children, style }: { children: React.ReactNode; style?: StyleProp<TextStyle> }) {
  return <Text style={[s.section, style]}>{children}</Text>;
}

export function Card({ children, style }: { children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[s.card, style]}>{children}</View>;
}

type BtnKind = 'primary' | 'light' | 'outline' | 'dark' | 'ghost';

export function Btn({
  label,
  onPress,
  kind = 'primary',
  icon,
  iconRight,
  disabled,
  style,
  small,
}: {
  label: string;
  onPress?: () => void;
  kind?: BtnKind;
  icon?: IconName;
  iconRight?: IconName;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  small?: boolean;
}) {
  const bg = disabled
    ? C.border
    : { primary: C.orange, light: C.chip, outline: C.white, dark: C.black, ghost: 'transparent' }[kind];
  const fg = disabled ? C.muted : { primary: C.black, light: C.warm, outline: C.black, dark: C.white, ghost: C.orangeDark }[kind];
  return (
    <Pressable
      onPress={disabled ? undefined : onPress}
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled }}
      style={({ pressed }) => [
        s.btn,
        small && s.btnSmall,
        { backgroundColor: bg, opacity: pressed ? 0.85 : 1 },
        kind === 'outline' && { borderWidth: 2, borderColor: C.black },
        style,
      ]}
    >
      {icon ? <Feather name={icon} size={small ? 16 : 18} color={fg} /> : null}
      <Text style={[s.btnText, small && s.btnTextSmall, { color: fg }]}>{label}</Text>
      {iconRight ? <Feather name={iconRight} size={small ? 16 : 18} color={fg} /> : null}
    </Pressable>
  );
}

export function Segmented<T extends string>({
  options,
  value,
  onChange,
  dark,
}: {
  options: { id: T; label: string }[];
  value: T | null;
  onChange: (v: T) => void;
  dark?: boolean;
}) {
  return (
    <View style={[s.seg, dark && { backgroundColor: C.black3 }]} accessibilityRole="radiogroup">
      {options.map((o) => {
        const on = o.id === value;
        return (
          <Pressable
            key={o.id}
            onPress={() => onChange(o.id)}
            accessibilityRole="radio"
            accessibilityState={{ selected: on }}
            style={[s.segItem, on && { backgroundColor: dark ? C.orange : C.black }]}
          >
            <Text style={[s.segText, { color: on ? (dark ? C.black : C.white) : dark ? C.onDarkMuted : C.muted }]}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function Chip({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ selected: on }}
      style={[s.chip, on ? { backgroundColor: C.black, borderColor: C.black } : null]}
    >
      <Text style={[s.chipText, { color: on ? C.white : C.black }]}>{label}</Text>
    </Pressable>
  );
}

export function tripTag(t: Pick<Trip, 'category' | 'purpose' | 'auto'>): { label: string; bg: string; fg: string; icon: IconName } {
  if (t.category === 'business') {
    const icon: IconName = t.purpose === 'ecocentre' ? 'trash-2' : t.purpose === 'materiel' ? 'package' : t.purpose === 'autre' ? 'briefcase' : 'truck';
    return { label: purposeLabel(t.purpose), bg: C.orangeTint, fg: C.orangeDark, icon };
  }
  if (t.category === 'personal') return { label: t.auto ? 'Perso auto' : 'Perso', bg: C.chip, fg: C.warm, icon: 'home' };
  return { label: 'À classer', bg: C.black, fg: C.white, icon: 'help-circle' };
}

export function routeLabel(t: Trip): string {
  return `${t.start_label ?? 'Adresse en cours…'} → ${t.end_label ?? 'Adresse en cours…'}`;
}

export function TripRow({ trip, onPress, first }: { trip: Trip; onPress: () => void; first?: boolean }) {
  const tag = tripTag(trip);
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => [s.row, !first && s.rowBorder, pressed && { backgroundColor: C.ground }]}
    >
      <View style={[s.rowIcon, { backgroundColor: tag.bg }]}>
        <Feather name={tag.icon} size={19} color={tag.fg} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={s.rowTitle} numberOfLines={2}>
          {routeLabel(trip)}
        </Text>
        <View style={s.rowMeta}>
          <View style={[s.tag, { backgroundColor: tag.bg }]}>
            <Text style={[s.tagText, { color: tag.fg }]}>{tag.label}</Text>
          </View>
          <Text style={s.meta}>{time(trip.start_ts)}</Text>
        </View>
      </View>
      <Text style={s.rowKm}>{km(trip.distance_m)}</Text>
    </Pressable>
  );
}

export function StatTile({ value, label, accent, dark }: { value: string; label: string; accent?: boolean; dark?: boolean }) {
  return (
    <View style={[s.tile, dark ? s.tileDark : s.tileLight]}>
      <Text style={[s.tileValue, { color: accent ? (dark ? C.orange : C.orangeDark) : dark ? C.white : C.black }]}>{value}</Text>
      <Text style={[s.tileLabel, { color: dark ? C.onDarkMuted : C.muted }]}>{label}</Text>
    </View>
  );
}

export type Tab = 'trips' | 'map' | 'reports' | 'settings';

export function TabBar({ tab, onTab }: { tab: Tab; onTab: (t: Tab) => void }) {
  const insets = useSafeAreaInsets();
  const items: { id: Tab; label: string; icon: IconName }[] = [
    { id: 'trips', label: 'Trajets', icon: 'navigation' },
    { id: 'map', label: 'Carte', icon: 'map' },
    { id: 'reports', label: 'Rapports', icon: 'bar-chart-2' },
    { id: 'settings', label: 'Réglages', icon: 'sliders' },
  ];
  return (
    <View style={[s.tabbar, { paddingBottom: Math.max(insets.bottom, 10) }]} accessibilityRole="tablist">
      {items.map((it) => {
        const on = it.id === tab;
        return (
          <Pressable
            key={it.id}
            onPress={() => onTab(it.id)}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            style={s.tabItem}
          >
            <Feather name={it.icon} size={23} color={on ? C.orange : C.tabInactive} />
            <Text style={[s.tabText, { color: on ? C.orange : C.tabInactive, fontFamily: on ? F.bold : F.semibold }]}>{it.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function BackButton({ onPress, light }: { onPress: () => void; light?: boolean }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel="Retour"
      style={[s.back, { backgroundColor: light ? C.white : C.black3 }]}
    >
      <Feather name="chevron-left" size={22} color={light ? C.black : C.white} />
    </Pressable>
  );
}

export const PURPOSE_OPTIONS: { id: Purpose; label: string }[] = [
  { id: 'job', label: 'Job client' },
  { id: 'ecocentre', label: 'Écocentre' },
  { id: 'materiel', label: 'Matériel' },
  { id: 'autre', label: 'Autre' },
];

export const CATEGORY_OPTIONS: { id: Exclude<Category, 'unclassified'>; label: string }[] = [
  { id: 'personal', label: 'Perso' },
  { id: 'business', label: 'Affaires' },
];

export const s = StyleSheet.create({
  dashRow: { height: 4, flexDirection: 'row', overflow: 'hidden', backgroundColor: C.black },
  dash: { width: 12, height: 4, marginRight: 8, backgroundColor: C.orange },
  header: { backgroundColor: C.black, paddingHorizontal: 20, paddingBottom: 18, gap: 14 },
  h1: { fontFamily: F.cond800, fontSize: 38, lineHeight: 40, color: C.white, textTransform: 'uppercase', letterSpacing: 0.4 },
  section: {
    fontFamily: F.cond700,
    fontSize: 16,
    color: C.muted,
    textTransform: 'uppercase',
    letterSpacing: 1,
    marginTop: 20,
    marginBottom: 8,
    marginHorizontal: 4,
  },
  card: { backgroundColor: C.card, borderWidth: 1, borderColor: C.border, borderRadius: 16, overflow: 'hidden' },
  btn: {
    minHeight: 52,
    borderRadius: 12,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  btnSmall: { minHeight: 40, borderRadius: 9, paddingHorizontal: 12 },
  btnText: { fontFamily: F.cond800, fontSize: 19, textTransform: 'uppercase', letterSpacing: 0.6 },
  btnTextSmall: { fontSize: 16 },
  seg: { flexDirection: 'row', backgroundColor: C.chip, borderRadius: 12, padding: 4, gap: 4 },
  segItem: { flex: 1, minHeight: 40, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  segText: { fontFamily: F.cond800, fontSize: 17, textTransform: 'uppercase', letterSpacing: 0.5 },
  chip: {
    minHeight: 40,
    paddingHorizontal: 12,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: C.inputBorder,
    backgroundColor: C.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipText: { fontFamily: F.semibold, fontSize: 13 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 14 },
  rowBorder: { borderTopWidth: 1, borderTopColor: C.divider },
  rowIcon: { width: 38, height: 38, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  rowTitle: { fontFamily: F.semibold, fontSize: 14, color: C.black, lineHeight: 19 },
  rowMeta: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4 },
  rowKm: { fontFamily: F.bold, fontSize: 15, color: C.black },
  tag: { borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2 },
  tagText: { fontFamily: F.bold, fontSize: 11 },
  meta: { fontFamily: F.regular, fontSize: 13, color: C.muted },
  tile: { flex: 1, borderRadius: 12, paddingVertical: 10, paddingHorizontal: 14 },
  tileDark: { backgroundColor: C.black2, borderWidth: 1, borderColor: C.blackLine },
  tileLight: { backgroundColor: C.card, borderWidth: 1, borderColor: C.border },
  tileValue: { fontFamily: F.cond800, fontSize: 30, lineHeight: 33 },
  tileLabel: { fontFamily: F.regular, fontSize: 12, marginTop: 2 },
  tabbar: { flexDirection: 'row', backgroundColor: C.black, paddingTop: 8 },
  tabItem: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 3, minHeight: 48 },
  tabText: { fontSize: 11 },
  back: { width: 44, height: 44, borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
  body: { fontFamily: F.regular, fontSize: 15, color: C.black, lineHeight: 21 },
  small: { fontFamily: F.regular, fontSize: 12, color: C.muted, lineHeight: 17 },
  label: { fontFamily: F.semibold, fontSize: 12, color: C.muted },
  input: {
    minHeight: 48,
    borderWidth: 1,
    borderColor: C.inputBorder,
    borderRadius: 12,
    paddingHorizontal: 14,
    fontFamily: F.regular,
    fontSize: 15,
    color: C.black,
    backgroundColor: C.white,
  },
});
