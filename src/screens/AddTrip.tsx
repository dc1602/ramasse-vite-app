import React, { useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, ScrollView, Text, TextInput, View } from 'react-native';
import { Category, insertTrip, Purpose } from '../db';
import { isoDate } from '../format';
import { C } from '../theme';
import { BackButton, BlackHeader, Btn, Card, CATEGORY_OPTIONS, Chip, H1, PURPOSE_OPTIONS, s, Segmented } from '../ui';
import type { Nav } from './types';

const DAY = 86400000;

function parseTime(day: Date, hhmm: string): number | null {
  const m = hhmm.trim().replace('h', ':').replace(/\s/g, '').match(/^(\d{1,2})(?::?(\d{2}))?$/);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2] ?? '0');
  if (h > 23 || min > 59) return null;
  const d = new Date(day);
  d.setHours(h, min, 0, 0);
  return d.getTime();
}

function parseDay(text: string): Date | null {
  const m = text.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return isNaN(d.getTime()) ? null : d;
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <View style={{ gap: 6 }}>
      <Text style={[s.label, { textTransform: 'uppercase' }]}>{label}</Text>
      {children}
    </View>
  );
}

export function AddTripScreen({ back }: Nav) {
  const today = new Date();
  const [dayChoice, setDayChoice] = useState<'today' | 'yesterday' | 'other'>('today');
  const [otherDay, setOtherDay] = useState(isoDate(Date.now() - 2 * DAY));
  const [startTime, setStartTime] = useState('');
  const [endTime, setEndTime] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [kmText, setKmText] = useState('');
  const [category, setCategory] = useState<Exclude<Category, 'unclassified'>>('business');
  const [purpose, setPurpose] = useState<Purpose>('job');
  const [note, setNote] = useState('');

  const save = () => {
    const day =
      dayChoice === 'today' ? today : dayChoice === 'yesterday' ? new Date(today.getTime() - DAY) : parseDay(otherDay);
    if (!day) return Alert.alert('Date invalide', 'Écrivez la date comme 2026-12-14.');
    const start = parseTime(day, startTime);
    let end = parseTime(day, endTime);
    if (start == null || end == null) return Alert.alert('Heure invalide', 'Écrivez les heures comme 7:45 ou 14 h 30.');
    if (end <= start) end += DAY; // ended after midnight
    const distance = parseFloat(kmText.replace(',', '.'));
    if (!isFinite(distance) || distance <= 0) return Alert.alert('Distance manquante', 'Entrez les kilomètres parcourus.');
    if (!from.trim() || !to.trim()) return Alert.alert('Adresses manquantes', 'Entrez le départ et la destination.');
    insertTrip({
      start_ts: start,
      end_ts: end,
      start_lat: null,
      start_lng: null,
      end_lat: null,
      end_lng: null,
      start_label: from.trim(),
      end_label: to.trim(),
      distance_m: Math.round(distance * 1000),
      category,
      purpose: category === 'business' ? purpose : null,
      note: note.trim() || null,
      auto: 0,
      source: 'manual',
    });
    back();
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: C.ground }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <BlackHeader>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <BackButton onPress={back} />
          <H1 style={{ fontSize: 26, lineHeight: 28 }}>Trajet oublié</H1>
        </View>
      </BlackHeader>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
        <Card style={{ padding: 16, gap: 14 }}>
          <Field label="Date">
            <View style={{ flexDirection: 'row', gap: 6 }}>
              <Chip label="Aujourd’hui" on={dayChoice === 'today'} onPress={() => setDayChoice('today')} />
              <Chip label="Hier" on={dayChoice === 'yesterday'} onPress={() => setDayChoice('yesterday')} />
              <Chip label="Autre date" on={dayChoice === 'other'} onPress={() => setDayChoice('other')} />
            </View>
            {dayChoice === 'other' ? (
              <TextInput value={otherDay} onChangeText={setOtherDay} placeholder="2026-12-14" placeholderTextColor="#8A8580" style={s.input} accessibilityLabel="Date" />
            ) : null}
          </Field>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={{ flex: 1 }}>
              <Field label="Départ à">
                <TextInput value={startTime} onChangeText={setStartTime} placeholder="7:45" placeholderTextColor="#8A8580" keyboardType="numbers-and-punctuation" style={s.input} accessibilityLabel="Heure de départ" />
              </Field>
            </View>
            <View style={{ flex: 1 }}>
              <Field label="Arrivée à">
                <TextInput value={endTime} onChangeText={setEndTime} placeholder="8:10" placeholderTextColor="#8A8580" keyboardType="numbers-and-punctuation" style={s.input} accessibilityLabel="Heure d’arrivée" />
              </Field>
            </View>
          </View>
          <Field label="Départ">
            <TextInput value={from} onChangeText={setFrom} placeholder="Adresse ou lieu" placeholderTextColor="#8A8580" style={s.input} accessibilityLabel="Adresse de départ" />
          </Field>
          <Field label="Destination">
            <TextInput value={to} onChangeText={setTo} placeholder="Adresse ou lieu" placeholderTextColor="#8A8580" style={s.input} accessibilityLabel="Destination" />
          </Field>
          <Field label="Kilomètres">
            <TextInput value={kmText} onChangeText={setKmText} placeholder="12,5" placeholderTextColor="#8A8580" keyboardType="decimal-pad" style={s.input} accessibilityLabel="Kilomètres" />
          </Field>
        </Card>

        <Segmented options={CATEGORY_OPTIONS} value={category} onChange={setCategory} />
        {category === 'business' ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {PURPOSE_OPTIONS.map((p) => (
              <Chip key={p.id} label={p.label} on={p.id === purpose} onPress={() => setPurpose(p.id)} />
            ))}
          </View>
        ) : null}
        <Field label="Note">
          <TextInput value={note} onChangeText={setNote} placeholder="No de job, client…" placeholderTextColor="#8A8580" style={s.input} accessibilityLabel="Note" />
        </Field>
        <Text style={s.small}>Ce trajet sera marqué « saisi à la main » dans le registre.</Text>
        <Btn label="Ajouter le trajet" onPress={save} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
