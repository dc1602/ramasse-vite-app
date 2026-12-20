# Ramasse Vite · trip logger (Android app)

@AGENTS.md — generic Expo guidance. **Where it disagrees with this file, this file wins** (no Expo Router, no EAS here).

## What this is

A MileIQ-style Android app for the 4 owners of Ramasse Vite (junk removal, Rive-Sud of Montréal):
**Mickael, Justin, Pavel** (Ramasse Vite Rive-Sud) and **Daniel** (Ramasse Vite Montréal).
Each drives a pickup for both personal and business use. The phone logs every car trip, always on, so they can
declare business vs personal use accurately (CRA logbook rules; Québec logbook copy due to the employer within
10 days after year end). Owners only, no employees.

- UI language: **Québec French**. Time format `7 h 48`, decimal comma, `km`. Keep copy short and plain.
- Owner of the repo/app: Mickael (GitHub `dc1602`). The repo is **public**: never commit secrets.
- Design reference (read-only, on claude.ai): https://claude.ai/artifact/FH4D6fywpvkVeT8Rsr9uDp
  Brand: black `#141414`, orange `#F97316`, dark orange `#B4470A`, ground `#F7F5F0`; fonts Barlow Condensed 700/800 + Inter.

## Commands

```bash
npm ci                         # install
npx tsc --noEmit               # typecheck (must pass)
npm test                       # trip-engine simulations: node test/engine.test.mjs (must print ALL PASSED)
npx expo export --platform android --output-dir /tmp/export   # quick JS bundle check
npx expo install <pkg>         # add deps (SDK-compatible versions), never plain npm install for Expo libs
```

There is no local Android build requirement: **pushing to `main` builds the APK** (see Release).
To try on a phone locally you need Android Studio: `npx expo run:android`.

## Stack

Expo SDK 58 (`expo ~58.1.3`), React Native 0.88, React 19.3, TypeScript, Continuous Native Generation
(**never create or edit `android/` or `ios/`**; configure in `app.json`). Bare `blank-typescript` template.

Main modules: expo-location + expo-task-manager (background tracking, Android foreground service),
expo-sqlite (sync API), expo-notifications, expo-print + expo-sharing + expo-file-system (PDF/CSV),
expo-intent-launcher (battery-optimisation screen), react-native-webview (map).

## Architecture

Navigation is **custom state in `App.tsx`**, not Expo Router: 4 tabs (`trips`, `map`, `reports`, `settings`)
plus overlays (`classify`, `bulk`, `add`, `trip`, `day`). `index.ts` imports `src/tracking` first so the background task
is defined at global scope.

| File | Role |
| - | - |
| `src/tripEngine.ts` | **Pure** trip-detection state machine (no Expo imports). Unit-tested by `test/engine.test.mjs`. |
| `src/tracking.ts` | Background location task, GPS modes, saving closed trips, permissions, reverse geocoding, `stopActiveTrip`, `shareNow`. |
| `src/db.ts` | SQLite: `settings` (key → JSON), `trips`, `trip_paths` (route per trip), `places`, `address_fixes` (addresses corrected by the driver, 60 m). Migrations inline (e.g. `source` column). Change events. |
| `src/report.ts` | Stats, logbook PDF (HTML → expo-print), CSV (`;`, BOM). |
| `src/reminder.ts` | Evening reminder notification (20 h 00) when trips are unclassified. Fixed identifier `rappel-du-soir` + one update at a time: there must never be more than one (1.2.3 and before could ring several times). |
| `src/trackingNotification.ts` | « Masquer » button (Réglages): finds expo-location's notification channel and opens its Android settings page. |
| `src/diagnostic.ts` | « Envoyer un diagnostic » (Réglages): JSON with 30 days of trips + routes + the tracking log (`events` table), shared by the driver. Settings are whitelisted: never the team code. |
| `src/share.ts` | Live map client: team code, opt-in sharing, throttled uploads, fetch team positions. |
| `src/update.ts` | « Mise à jour » button (Réglages): compares the installed versionCode with the release's `version.json`, opens the APK link in the browser. |
| `src/RouteMap.tsx` | Map of one or several trips (WebView, MapLibre + OpenFreeMap `liberty`), and the `MapWebView` cast. |
| `src/theme.ts`, `src/format.ts`, `src/ui.tsx` | Colours, fonts, `DRIVERS`, French formatting, shared components. |
| `src/screens/*` | Onboarding, Trips, Classify (swipe one by one), Bulk, AddTrip, TripDetail, DayMap, Reports, Settings, TeamMap, TeamSharing. |
| `server/positions.ts` | Neon Function for the live map (deployed separately, see Backend). Excluded from the app `tsconfig`. |

### Trip detection (tripEngine.ts) — decisions already made with the user

- Start: GPS speed ≥ 15 km/h (good fix), or left the parked spot by ≥ 300 m (beyond position error).
- A candidate must be **confirmed** by real GPS driving (speed or fast segment) or it is dropped ("phantom" Wi-Fi jumps).
- End: **still for 5 minutes** (`STOP_MS`, user's choice), or manual **Terminer** button (`endTripNow`).
  End time = arrival (last movement), not detection time. Parked jitter is not counted as distance.
- A silent gap (tunnel) ≤ 15 min that shows continued driving keeps the trip; longer/slow gaps split it.
- Trips < 500 m or < 90 s are discarded.
- Coarse positions (100–250 m) that keep getting farther from the start (≥ 800 m) also confirm and measure a trip:
  a real drive must never be lost because precise GPS did not come.
- Start address = `anchor`, the best known parked spot (normally the end of the previous trip). End address = average of
  the fixes in the first minute after the stop. Walking within 150 m of the parked truck neither extends the trip nor
  moves the spot.
- Fixes 3 s apart: distance and route only advance by steps ≥ 20 m (else GPS noise inflates the km in traffic), speed without
  a GPS speed is measured over ≥ 9 s (`ref`), and while parked a driving speed only counts once the position follows.
- Any change here: add a simulation to `test/engine.test.mjs` and keep all tests passing.

### GPS / battery

- Parked: Balanced accuracy, every 15 s from 6 h to 20 h (mode `day`: the user wants departures seen in under a minute), every 60 s
  otherwise (`idle`). distanceInterval 0 in both, else a parked phone gets no position and never notices that it is 6 h. Trip mode: High accuracy, 3 s (so the route on the map follows the streets), **distanceInterval 0** (needed so the
  stop is seen while parked — with 30 m the trip never closed until the app was opened). Switched from the task via
  `syncGpsMode`. "Économie de batterie" setting can force trip mode always.
- **expo-location refuses `startLocationUpdatesAsync` with `foregroundService` while the app is in the background**
  (`LocationModule.kt`). `applyMode` retries without that option, which updates the request and leaves the running
  service up; in the foreground the option is mandatory (without it the service stops), so `startTracking` re-applies it
  at every opening. Until 1.1.0 this error was swallowed: with the app closed, drives never got precise GPS and some were lost.
- `nextProbe`: a coarse position away from the parked spot turns precise GPS on for up to 3 min (5 min cooldown) to check a departure.
  It stops at once (1 min cooldown) when precise GPS shows the truck is still there.
- The tracking notification is required by Android and the app cannot hide it itself (a foreground-service channel is forced back to
  LOW importance). The user finds it annoying: keep it plain (no `notificationColor`) and let the owner block its channel from Réglages;
  the service keeps running. Don't ask for the notification permission "for tracking": only the 20 h reminder needs it.
- Tracking log (`logEvent`, table `events`, 30 days, French keys): app openings with permissions, GPS mode changes and errors,
  trip starts, saved trips, candidates dropped and why (`Dropped`: phantom / unconfirmed / short), silences > 10 min, task errors.
  To analyse a missed trip, ask the owner for « Envoyer un diagnostic ».
- Réglages shows the last position received, its accuracy and the GPS mode, to check a phone that misses trips.

### Features the user asked for (keep them)

Swipe the "À classer" card right = Affaires, left = Perso (buttons too); classify one by one or **en lot**;
named places (150 m radius, relabels past trips); "Domicile" label (250 m); add a forgotten trip (`source = manual`);
merge with previous/next trip (`source = merged`); evening reminder at **20 h**; PDF logbook marks manual trips,
CSV has a `Source` column; odometer Jan 1 / Dec 31 in Réglages;
route of each trip on a Google-Maps-like map (tap = full screen) and « Voir la carte » per day. Trips from before 1.2.0 show a dashed straight line.

### Things the user removed — do not bring back

Bluetooth pickup detection, the "atelier"/shop address, the "Comparer" screen, the company name under owner names.
Onboarding asks **« Qui êtes-vous ? »**.

### Privacy

Trips stay on the phone (SQLite). The only data leaving the phone is the **opt-in** live map position.
Location sharing is **off by default** (Loi 25 art. 8.1); each owner turns it on with a consent dialog and can turn
it off (which deletes their row on the server). Only the latest position per owner is stored, no history;
rows unused for 7 days are deleted.

## Live map backend (Neon)

- Neon project **"Ramasse Vite - Carte"** `quiet-sound-25541693`, branch `main` = `br-shy-breeze-aqw5czzc`, region aws-us-east-1.
  History retention 0 (no point-in-time copies of positions).
- Table `positions(driver_id PK in ('mickael','justin','pavel','daniel'), lat, lng, accuracy, speed, moving, fix_at, updated_at)`.
- Function slug `positions`, URL `https://br-shy-breeze-aqw5czzc-positions.compute.c-8.us-east-1.aws.neon.tech`
  (also in `src/share.ts` as `MAP_API`). Routes: `GET /positions`, `PUT /positions/:driver`, `DELETE /positions/:driver`.
  An older fix never overwrites a newer one.
- Auth: header `x-team-key` must match the function secret **`TEAM_KEY`** (format `RV-XXXX-XXXX-XXXX-XXXX`,
  normalised to A–Z0–9). It is **not** in the repo or the app; owners type it once in the app.
  If you need it locally, keep it in `.env.local` (gitignored) — never commit it.
- Phones upload about every 20 s while driving, every 5 min parked, immediately on start/stop; the map polls every 5 s
  while its tab is open.
- Deploy: `cd server && npm install`, then
  `npx esbuild positions.ts --bundle --minify --platform=node --target=node24 --format=esm --outfile=dist/index.mjs`,
  `zip -j function.zip dist/index.mjs`, deploy with the Neon MCP `deploy_function` (base64 zip) or `neon functions deploy positions --src dist/index.mjs --no-bundle`.
  Omitting `environment` keeps the existing `TEAM_KEY`. To rotate the code, redeploy with a new `TEAM_KEY`; every owner re-enters it.
- Neon MCP in Claude Code: `claude mcp add --transport http neon https://mcp.neon.tech/mcp` (OAuth sign-in on first use).
- Map rendering: MapLibre GL JS **5.24.2** (UMD from jsDelivr; v6 is ESM-only) + OpenFreeMap `positron` tiles
  (free, no key; keep the OSM attribution). `react-native-webview` 14 types default props as never: use the
  `MapWebView` cast in `RouteMap.tsx`.

## Release

- **Every release: bump `expo.version` and `expo.android.versionCode` (must increase) in `app.json`.**
  Current: 1.2.4 / versionCode 16.
- Push to `main` → `.github/workflows/android-apk.yml`: `npm ci`, typecheck, engine tests, `expo prebuild`,
  `gradlew assembleRelease` (arm64-v8a, armeabi-v7a), GitHub release `build-<run>`
  with `ramasse-vite.apk` and `version.json` (read by the « Mise à jour » button: without a versionCode bump, phones see nothing new).
- Permanent download link (send this to the owners):
  https://github.com/dc1602/ramasse-vite-app/releases/latest/download/ramasse-vite.apk
- The release APK is signed with the debug keystore that prebuild generates from the template, so updates install
  over the previous version. Don't switch keystores without planning it: every phone would have to uninstall
  (and lose its local trips).
- Commit identity used so far: `Ramasse Vite <dev@ramassevite.com>`. Commit messages in French, prefixed with the version.

## Open items / ideas

- Background position sharing has not been field-tested yet with two phones.
- The 1.2.0 switch to precise GPS with the app closed was checked against the expo-location source, not yet on a real drive.
- No backup/sync of trips between phones (each phone is the record for its owner); no iOS build yet
  (would need an Apple developer account).
- Long red lights/train crossings over 5 min split a trip; the user merges them by hand.
