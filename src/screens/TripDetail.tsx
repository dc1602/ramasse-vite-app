import React, { useMemo, useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, ScrollView, Text, TextInput, View } from 'react-native';
import { Category, deleteTrip, getTrip, Purpose, updateTrip } from '../db';
import { duration, km, longDate, time } from '../format';
import { C, F } from '../theme';
import { BackButton, BlackHeader, Btn, Card, CATEGORY_OPTIONS, Chip, H1, PURPOSE_OPTIONS, s, Segmented } from '../ui';
import type { Nav } from './types';

export function TripDetailScreen({ id, back, tick }: Nav & { id: number }) {
  const trip = useMemo(() => getTrip(id), [id, tick]);
  const [category, setCategory] = useState<Category>(trip?.category ?? 'unclassified');
  const [purpose, setPurpose] = useState<Purpose>(trip?.purpose ?? 'job');
  const [note, setNote] = useState(trip?.note ?? '');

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
          </Text>
          <View style={{ gap: 10 }}>
            <View>
              <Text style={s.label}>Départ</Text>
              <Text style={{ fontFamily: F.semibold, fontSize: 16 }}>{trip.start_label ?? 'Adresse en cours…'}</Text>
            </View>
            <View>
              <Text style={s.label}>Arrivée</Text>
              <Text style={{ fontFamily: F.semibold, fontSize: 16 }}>{trip.end_label ?? 'Adresse en cours…'}</Text>
            </View>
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
          <Segmented
            options={CATEGORY_OPTIONS}
            value={category === 'unclassified' ? null : category}
            onChange={(v) => setCategory(v)}
          />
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
        <Btn kind="ghost" small icon="trash-2" label="Supprimer ce trajet" onPress={remove} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
