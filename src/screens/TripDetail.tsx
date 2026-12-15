import { Feather } from '@expo/vector-icons';
import React, { useMemo, useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { addPlace, Category, deleteTrip, getTrip, mergeTrips, neighborTrips, Purpose, Trip, updateTrip } from '../db';
import { dayLabel, duration, km, longDate, time } from '../format';
import { C, F } from '../theme';
import { BackButton, BlackHeader, Btn, Card, CATEGORY_OPTIONS, Chip, H1, PURPOSE_OPTIONS, routeLabel, s, Segmented } from '../ui';
import type { Nav } from './types';

function AddressField({
  label,
  value,
  onChange,
  canName,
  onName,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  canName: boolean;
  onName: (name: string) => void;
}) {
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState('');
  return (
    <View style={{ gap: 6 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Text style={s.label}>{label}</Text>
        {canName && !naming ? (
          <Pressable onPress={() => setNaming(true)} accessibilityRole="button" hitSlop={8} style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            <Feather name="star" size={13} color={C.orangeDark} />
            <Text style={{ fontFamily: F.semibold, fontSize: 12, color: C.orangeDark }}>Nommer ce lieu</Text>
          </Pressable>
        ) : null}
      </View>
      <TextInput
        value={value}
        onChangeText={onChange}
        placeholder="Adresse"
        placeholderTextColor="#8A8580"
        style={[s.input, { fontFamily: F.semibold }]}
        accessibilityLabel={label}
      />
      {naming ? (
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <TextInput
            value={name}
            onChangeText={setName}
            placeholder="Ex. : Écocentre Longueuil"
            placeholderTextColor="#8A8580"
            style={[s.input, { flex: 1, minHeight: 44 }]}
            autoFocus
            accessibilityLabel="Nom du lieu"
            onSubmitEditing={() => {
              if (name.trim()) {
                onName(name.trim());
                setNaming(false);
                setName('');
              }
            }}
          />
          <Btn
            small
            label="OK"
            disabled={!name.trim()}
            onPress={() => {
              onName(name.trim());
              setNaming(false);
              setName('');
            }}
          />
        </View>
      ) : null}
    </View>
  );
}

function tripSummary(t: Trip): string {
  return `${dayLabel(t.start_ts)} ${time(t.start_ts)} · ${routeLabel(t)} · ${km(t.distance_m)}`;
}

export function TripDetailScreen({ id, back, tick, openTrip }: Nav & { id: number }) {
  const trip = useMemo(() => getTrip(id), [id, tick]);
  const neighbors = useMemo(() => (trip ? neighborTrips(trip) : { prev: null, next: null }), [trip]);
  const [category, setCategory] = useState<Category>(trip?.category ?? 'unclassified');
  const [purpose, setPurpose] = useState<Purpose>(trip?.purpose ?? 'job');
  const [note, setNote] = useState(trip?.note ?? '');
  const [startLabel, setStartLabel] = useState(trip?.start_label ?? '');
  const [endLabel, setEndLabel] = useState(trip?.end_label ?? '');

  if (!trip) {
    return (
      <View style={{ flex: 1, backgroundColor: C.ground }}>
        <BlackHeader>
          <BackButton onPress={back} />
        </BlackHeader>
        <Text style={[s.body, { padding: 20 }]}>Ce trajet n’existe plus.</Text>
      </View>
    );
  }

  const save = () => {
    updateTrip(trip.id, {
      category,
      purpose: category === 'business' ? purpose : null,
      note: note.trim() || null,
      auto: 0,
      // An emptied field keeps the previous address rather than erasing it.
      start_label: startLabel.trim() || trip.start_label,
      end_label: endLabel.trim() || trip.end_label,
    });
    back();
  };

  const remove = () =>
    Alert.alert('Supprimer ce trajet ?', 'Il sera retiré de vos rapports. Cette action est définitive.', [
      { text: 'Annuler', style: 'cancel' },
      {
        text: 'Supprimer',
        style: 'destructive',
        onPress: () => {
          deleteTrip(trip.id);
          back();
        },
      },
    ]);

  const nameStart = (name: string) => {
    if (trip.start_lat == null || trip.start_lng == null) return;
    addPlace(name, trip.start_lat, trip.start_lng);
    setStartLabel(name);
  };
  const nameEnd = (name: string) => {
    if (trip.end_lat == null || trip.end_lng == null) return;
    addPlace(name, trip.end_lat, trip.end_lng);
    setEndLabel(name);
  };

  const merge = (other: Trip, which: 'précédent' | 'suivant') =>
    Alert.alert(
      `Fusionner avec le trajet ${which} ?`,
      `${tripSummary(other)}\n\nLes deux trajets deviendront un seul, avec les kilomètres additionnés.`,
      [
        { text: 'Annuler', style: 'cancel' },
        {
          text: 'Fusionner',
          onPress: () => {
            const keptId = mergeTrips(trip, other);
            if (keptId !== trip.id) openTrip(keptId);
            else setEndLabel(other.end_label ?? endLabel);
          },
        },
      ],
    );

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: C.ground }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <BlackHeader>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <BackButton onPress={back} />
          <H1 style={{ fontSize: 26, lineHeight: 28 }}>Trajet</H1>
        </View>
      </BlackHeader>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
        <Card style={{ padding: 16, gap: 14 }}>
          <Text style={s.label}>
            {longDate(trip.start_ts)} · {time(trip.start_ts)} – {time(trip.end_ts)}
            {trip.source === 'manual' ? ' · saisi à la main' : trip.source === 'merged' ? ' · fusionné' : ''}
          </Text>
          <View style={{ gap: 12 }}>
            <AddressField
              label={`Départ · ${time(trip.start_ts)}`}
              value={startLabel}
              onChange={setStartLabel}
              canName={trip.start_lat != null}
              onName={nameStart}
            />
            <AddressField
              label={`Arrivée · ${time(trip.end_ts)}`}
              value={endLabel}
              onChange={setEndLabel}
              canName={trip.end_lat != null}
              onName={nameEnd}
            />
            <Text style={s.small}>Touchez une adresse pour la corriger. « Nommer ce lieu » renomme aussi tous les trajets passés et futurs à cet endroit.</Text>
          </View>
          <View style={{ flexDirection: 'row', backgroundColor: C.ground, borderRadius: 12, padding: 12 }}>
            <View style={{ flex: 1 }}>
              <Text style={s.small}>Distance</Text>
              <Text style={{ fontFamily: F.cond800, fontSize: 22 }}>{km(trip.distance_m)}</Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={s.small}>Durée</Text>
              <Text style={{ fontFamily: F.cond800, fontSize: 22 }}>{duration(trip.end_ts - trip.start_ts)}</Text>
            </View>
          </View>
        </Card>

        <View>
          <Text style={[s.label, { marginBottom: 8, textTransform: 'uppercase' }]}>Classement</Text>
          <Segmented options={CATEGORY_OPTIONS} value={category === 'unclassified' ? null : category} onChange={(v) => setCategory(v)} />
        </View>

        {category === 'business' ? (
          <View>
            <Text style={[s.label, { marginBottom: 8, textTransform: 'uppercase' }]}>Motif</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              {PURPOSE_OPTIONS.map((p) => (
                <Chip key={p.id} label={p.label} on={p.id === purpose} onPress={() => setPurpose(p.id)} />
              ))}
            </View>
          </View>
        ) : null}

        <View style={{ gap: 8 }}>
          <Text style={[s.label, { textTransform: 'uppercase' }]}>Note</Text>
          <TextInput
            value={note}
            onChangeText={setNote}
            placeholder="No de job, client, ce qui a été ramassé…"
            placeholderTextColor="#8A8580"
            style={s.input}
            accessibilityLabel="Note"
          />
        </View>

        <Btn label="Enregistrer" onPress={save} disabled={category === 'unclassified'} />

        {neighbors.prev || neighbors.next ? (
          <Card style={{ padding: 4 }}>
            {neighbors.prev ? (
              <Btn kind="ghost" small icon="corner-left-up" label="Fusionner avec le précédent" onPress={() => merge(neighbors.prev!, 'précédent')} />
            ) : null}
            {neighbors.next ? (
              <Btn kind="ghost" small icon="corner-left-down" label="Fusionner avec le suivant" onPress={() => merge(neighbors.next!, 'suivant')} />
            ) : null}
          </Card>
        ) : null}

        <Btn kind="ghost" small icon="trash-2" label="Supprimer ce trajet" onPress={remove} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
