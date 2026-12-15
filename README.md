# Ramasse Vite · suivi des trajets

Application Android pour les propriétaires de Ramasse Vite (Mickael, Justin, Pavel, Daniel).
Elle enregistre chaque déplacement en voiture, en tout temps, et sert de registre de déplacements
pour déclarer l'usage affaires des pickups.

## Ce que fait l'app

- **Suivi toujours actif** : service Android en arrière-plan (notification permanente). Un trajet commence
  quand le téléphone roule à plus de 15 km/h et se termine après 5 minutes immobile, ou quand on touche « Terminer ».
- **À classer** : chaque trajet se classe Affaires ou Perso d'un geste (glisser à droite / à gauche), avec un motif
  (Job client, Écocentre, Matériel, Autre).
- **Domicile** : les trajets qui partent ou arrivent au domicile (entré dans Réglages) sont nommés « Domicile ».
- **Rapports** : km affaires, km perso, % d'usage affaires par mois ou par année, registre PDF et export CSV
  à envoyer au comptable. Odomètre du 1er janvier et du 31 décembre dans Réglages.
- Les données restent sur le téléphone.

## Code

- `src/tripEngine.ts` : détection des trajets (pure, testée par `node test/engine.test.mjs`).
- `src/tracking.ts` : tâche de localisation en arrière-plan, permissions, adresses.
- `src/db.ts` : base SQLite locale.
- `src/report.ts` : statistiques, registre PDF, CSV.
- `src/screens/*` : écrans (Activation, Trajets, Classer, Trajet, Rapports, Réglages).

## Construire l'APK

Chaque `push` sur `main` lance `.github/workflows/android-apk.yml`, qui construit l'APK et le publie
dans **Releases**. Lien direct : `https://github.com/<compte>/<dépôt>/releases/latest/download/ramasse-vite.apk`.

En local (avec Android Studio installé) : `npm ci`, puis `npx expo run:android`.
