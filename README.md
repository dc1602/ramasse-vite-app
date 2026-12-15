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
- **Carte des trajets** : la route de chaque trajet sur une carte, et tous les trajets d'une journée avec « Voir la carte ».
- **Rapports** : km affaires, km perso, % d'usage affaires par mois ou par année, registre PDF et export CSV
  à envoyer au comptable. Odomètre du 1er janvier et du 31 décembre dans Réglages.
- **Classer en lot**, **lieux nommés**, **trajet oublié** (saisi à la main), **fusion** de deux trajets,
  **rappel du soir** à 20 h s'il reste des trajets à classer.
- **Mise à jour** : bouton dans Réglages, qui vérifie s'il existe une version plus récente et ouvre le téléchargement.
- **Carte des associés** (optionnelle) : chaque associé peut partager sa position en direct avec les autres.
  Désactivée par défaut ; elle demande le code d'équipe (jamais dans ce dépôt). Seule la dernière position est gardée.
- Les trajets restent sur le téléphone. Seule la position partagée (si activée) passe par le serveur de l'équipe.

## Code

- `src/tripEngine.ts` : détection des trajets (pure, testée par `node test/engine.test.mjs`).
- `src/tracking.ts` : tâche de localisation en arrière-plan, permissions, adresses.
- `src/db.ts` : base SQLite locale.
- `src/report.ts` : statistiques, registre PDF, CSV.
- `src/RouteMap.tsx` : carte d'un ou de plusieurs trajets.
- `src/share.ts` : carte des associés (partage de position, code d'équipe).
- `src/screens/*` : écrans (Activation, Trajets, Classer, En lot, Trajet oublié, Trajet, Carte, Rapports, Réglages).
- `server/` : fonction Neon de la carte (voir `server/README.md`).

Pour travailler sur le projet avec Claude Code : voir `CLAUDE.md`.

## Construire l'APK

Chaque `push` sur `main` lance `.github/workflows/android-apk.yml`, qui construit l'APK et le publie
dans **Releases**. Lien direct : `https://github.com/<compte>/<dépôt>/releases/latest/download/ramasse-vite.apk`.

En local (avec Android Studio installé) : `npm ci`, puis `npx expo run:android`.
