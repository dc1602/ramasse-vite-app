import React, { useState } from 'react';
import { Alert, Switch, Text, TextInput, View } from 'react-native';
import { getSetting } from '../db';
import { clearTeamKey, saveTeamKey, setSharing, sharingOn, teamKey } from '../share';
import { C, DRIVERS, F } from '../theme';
import { shareNow } from '../tracking';
import { Btn, Card, s } from '../ui';

/** Consent before turning sharing on (Loi 25: the owner is told who sees what, and that it can be stopped). */
export function askToShare(onDone: (on: boolean) => void): void {
  const me = getSetting<string | null>('driverId', null);
  const others = DRIVERS.filter((d) => d.id !== me).map((d) => d.name);
  const who = others.length > 1 ? `${others.slice(0, -1).join(', ')} et ${others[others.length - 1]}` : others.join('');
  Alert.alert(
    'Partager votre position ?',
    `${who} verront où vous êtes sur la carte : en direct quand vous roulez, et votre dernier arrêt quand vous êtes stationné (y compris à la maison).\n\n` +
      'Seule votre dernière position est gardée sur le serveur de l’équipe, sans historique. Vous pouvez arrêter quand vous voulez dans Réglages.',
    [
      { text: 'Annuler', style: 'cancel', onPress: () => onDone(false) },
      {
        text: 'Partager',
        onPress: async () => {
          await setSharing(true);
          onDone(true);
          shareNow(true);
        },
      },
    ],
  );
}

/** Team code + "Partager ma position" switch. Used in Réglages and on the map before setup. */
export function TeamSharingCard({ onChange }: { onChange?: () => void }) {
  const [key, setKey] = useState<string | null>(teamKey());
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [on, setOn] = useState(sharingOn());

  const validate = async () => {
    setBusy(true);
    const r = await saveTeamKey(input);
    setBusy(false);
    if (r === 'ok') {
      setKey(teamKey());
      setInput('');
      onChange?.();
    } else if (r === 'wrongkey') {
      Alert.alert('Code refusé', 'Vérifiez le code d’équipe (il commence par RV-) et réessayez.');
    } else {
      Alert.alert('Pas de connexion', 'Impossible de joindre le serveur de l’équipe. Réessayez quand vous avez du réseau.');
    }
  };

  const toggle = (v: boolean) => {
    if (v) {
      askToShare((ok) => {
        setOn(ok);
        onChange?.();
      });
    } else {
      setOn(false);
      setSharing(false).then(() => onChange?.());
    }
  };

  const forget = () =>
    Alert.alert('Retirer le code d’équipe ?', 'Le partage de votre position s’arrête et la carte ne s’affiche plus sur ce téléphone.', [
      { text: 'Annuler', style: 'cancel' },
      {
        text: 'Retirer',
        style: 'destructive',
        onPress: async () => {
          await clearTeamKey();
          setKey(null);
          setOn(false);
          onChange?.();
        },
      },
    ]);

  if (!key) {
    return (
      <Card style={{ padding: 14, gap: 10 }}>
        <Text style={{ fontFamily: F.semibold, fontSize: 15 }}>Code d’équipe</Text>
        <Text style={s.small}>Demandez-le à un associé. À entrer une seule fois sur ce téléphone.</Text>
        <TextInput
          value={input}
          onChangeText={setInput}
          placeholder="RV-XXXX-XXXX-XXXX-XXXX"
          placeholderTextColor="#8A8580"
          autoCapitalize="characters"
          autoCorrect={false}
          autoComplete="off"
          style={[s.input, { fontFamily: F.semibold, letterSpacing: 1 }]}
          accessibilityLabel="Code d’équipe"
          onSubmitEditing={validate}
        />
        <Btn label={busy ? 'Vérification…' : 'Valider le code'} disabled={busy || input.trim().length < 12} onPress={validate} />
      </Card>
    );
  }

  return (
    <Card>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 14 }}>
        <View style={{ flex: 1 }}>
          <Text style={{ fontFamily: F.semibold, fontSize: 15, color: C.black }}>Partager ma position</Text>
          <Text style={[s.small, { marginTop: 2 }]}>
            {on ? 'Les associés vous voient sur la carte.' : 'Désactivé. Les associés ne vous voient pas.'}
          </Text>
        </View>
        <Switch
          value={on}
          onValueChange={toggle}
          trackColor={{ true: C.orange, false: C.inputBorder }}
          thumbColor={C.white}
          accessibilityLabel="Partager ma position"
        />
      </View>
      <View style={[{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 14 }, s.rowBorder]}>
        <View style={{ flex: 1 }}>
          <Text style={{ fontFamily: F.semibold, fontSize: 15, color: C.black }}>Code d’équipe</Text>
          <Text style={[s.small, { marginTop: 2 }]}>Enregistré sur ce téléphone.</Text>
        </View>
        <Btn small kind="light" label="Retirer" onPress={forget} />
      </View>
    </Card>
  );
}
