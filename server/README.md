# Serveur de la carte des associés

Fonction Neon `positions` (projet « Ramasse Vite - Carte »). Elle garde **seulement la dernière position** de chaque associé qui partage, sans historique ; une position inutilisée depuis 7 jours est effacée.

- `GET /positions` : dernières positions
- `PUT /positions/:associé` : remplace la position
- `DELETE /positions/:associé` : retire l'associé de la carte (partage désactivé)

Chaque requête doit contenir le code d'équipe dans l'en-tête `x-team-key`. Le code est un secret de la fonction (`TEAM_KEY`) : il n'est **pas** dans ce dépôt ni dans l'application.

Déployer : `npm install`, puis bundler `positions.ts` avec esbuild (`--platform=node --target=node24 --format=esm`) en `index.mjs`, zipper et déployer sur la branche `main`.
