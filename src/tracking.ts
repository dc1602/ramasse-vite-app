/**
 * Always-on trip tracking.
 *
 * A background location task (Android foreground service with a permanent notification)
 * receives GPS points and feeds them to the trip engine (tripEngine.ts).
 * Every finished trip is saved "à classer"; the driver classifies it Affaires or Perso.
 *
 * Imported once at the top of index.ts so the task is defined in the global scope
 * (required for background execution and restart after the phone reboots).
 */
import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import { emitTripsChanged, getSetting, insertTrip, Place, placeNameAt, setSetting, tripsMissingLabels, updateTrip } from './db';
import { updateReminder } from './reminder';
import { sharePosition } from './share';
import { Active, ClosedTrip, EngineState, endTripNow, finalizeIfStale, haversine, Pt, runEngine } from './tripEngine';

export const LOCATION_TASK = 'ramassevite-location-task';
const PLACE_RADIUS = 250; // m — "at home"

function near(place: Place | null, lat: number, lng: number): boolean {
  return !!place && haversine(place.lat, place.lng, lat, lng) <= PLACE_RADIUS;
}

function loadState(): EngineState {
  return {
    active: getSetting<Active | null>('activeTrip', null),
    last: getSetting<Pt | null>('lastPoint', null),
  };
}

function saveState(s: EngineState): void {
  setSetting('activeTrip', s.active);
  setSetting('lastPoint', s.last);
}

function saveClosed(closed: ClosedTrip[]): void {
  if (closed.length === 0) return;
  const home = getSetting<Place | null>('home', null);
  for (const c of closed) {
    insertTrip({
      start_ts: c.startTs,
      end_ts: c.endTs,
      start_lat: c.startLat,
      start_lng: c.startLng,
      end_lat: c.endLat,
      end_lng: c.endLng,
      start_label: near(home, c.startLat, c.startLng) ? 'Domicile' : placeNameAt(c.startLat, c.startLng),
      end_label: near(home, c.endLat, c.endLng) ? 'Domicile' : placeNameAt(c.endLat, c.endLng),
      distance_m: c.distance,
      category: 'unclassified',
      purpose: null,
      note: null,
      auto: 0,
    });
  }
  emitTripsChanged();
  updateReminder().catch(() => {});
}

export function processPoints(points: Pt[]): void {
  const { state, closed } = runEngine(loadState(), points);
  saveState(state);
  setSetting('lastFixTs', Date.now());
  saveClosed(closed);
}

/* ---------- battery mode: coarse positions while parked, precise GPS while driving ---------- */

type GpsMode = 'trip' | 'idle';

const FOREGROUND_SERVICE = {
  notificationTitle: 'Ramasse Vite · suivi actif',
  notificationBody: 'Vos trajets sont enregistrés automatiquement.',
  notificationColor: '#F97316',
  killServiceOnDestroy: false,
};

function optionsFor(mode: GpsMode): Location.LocationTaskOptions {
  const common = {
    pausesUpdatesAutomatically: false,
    activityType: Location.ActivityType.AutomotiveNavigation,
    showsBackgroundLocationIndicator: false,
    foregroundService: FOREGROUND_SERVICE,
  };
  return mode === 'trip'
    ? { ...common, accuracy: Location.Accuracy.High, timeInterval: 15000, distanceInterval: 0 } // 0: keep receiving positions once parked, so the stop is seen
    : { ...common, accuracy: Location.Accuracy.Balanced, timeInterval: 60000, distanceInterval: 100 };
}

export function batterySaverOn(): boolean {
  return getSetting('batterySaver', true);
}

function desiredMode(): GpsMode {
  return !batterySaverOn() || getActiveTrip() ? 'trip' : 'idle';
}

/** Switch the GPS request between parked and driving modes when needed. Safe to call often. */
export async function syncGpsMode(force = false): Promise<void> {
  const want = desiredMode();
  if (!force && getSetting<GpsMode | null>('gpsMode', null) === want) return;
  try {
    if (!(await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK))) return;
    await Location.startLocationUpdatesAsync(LOCATION_TASK, optionsFor(want)); // updates the running request
    setSetting('gpsMode', want);
  } catch {
    // Keep the current mode; we'll try again with the next position.
  }
}

export function getActiveTrip(): Active | null {
  return getSetting<Active | null>('activeTrip', null);
}

/** "Terminer" button: end the trip in progress now. Returns false if it was too short to keep. */
export function stopActiveTrip(): boolean {
  const { state, closed } = endTripNow(loadState());
  saveState(state);
  saveClosed(closed);
  emitTripsChanged();
  syncGpsMode().catch(() => {});
  shareParked(state);
  return closed.length > 0;
}

/** Send this phone's position to the live map now (when sharing is turned on, or when the app opens). */
export async function shareNow(force = false): Promise<void> {
  try {
    const l =
      (await Location.getLastKnownPositionAsync({ maxAge: 5 * 60 * 1000 })) ??
      (await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }));
    if (!l) return;
    const a = getActiveTrip();
    await sharePosition(
      { lat: l.coords.latitude, lng: l.coords.longitude, ts: l.timestamp, speed: l.coords.speed, acc: l.coords.accuracy },
      !!a && a.confirmed !== false,
      force,
    );
  } catch {
    /* no position or offline */
  }
}

/** Tell the live map right away that this owner is now parked (no new GPS point may come for a while). */
function shareParked(state: EngineState): void {
  if (state.last) sharePosition(state.last, false, true).catch(() => {});
}

/** Close a trip whose last movement is old (called whenever the app comes to the foreground). */
export function finalizeStaleTrip(now = Date.now()): void {
  const before = loadState();
  const { state, closed } = finalizeIfStale(before, now);
  if (closed.length || state.active === null) saveState(state);
  saveClosed(closed);
  if (before.active && !state.active) shareParked(state);
  syncGpsMode().catch(() => {});
}

TaskManager.defineTask<{ locations: Location.LocationObject[] }>(LOCATION_TASK, async ({ data, error }) => {
  if (error || !data?.locations?.length) return;
  try {
    const points = data.locations.map((l) => ({
      lat: l.coords.latitude,
      lng: l.coords.longitude,
      ts: l.timestamp,
      speed: l.coords.speed,
      acc: l.coords.accuracy,
    }));
    processPoints(points);
    await syncGpsMode();
    // Live map (only if this owner turned sharing on). Newest position; "moving" = a confirmed trip in progress.
    const newest = points.reduce((a, b) => (b.ts > a.ts ? b : a));
    const active = getActiveTrip();
    await sharePosition(newest, !!active && active.confirmed !== false);
  } catch {
    // Never let the background task crash.
  }
});

/* ---------- permissions & service control ---------- */

export type LocationPermission = 'always' | 'foreground' | 'denied';

export async function locationPermission(): Promise<LocationPermission> {
  const fg = await Location.getForegroundPermissionsAsync();
  if (!fg.granted) return 'denied';
  const bg = await Location.getBackgroundPermissionsAsync();
  return bg.granted ? 'always' : 'foreground';
}

export async function requestAlwaysPermission(): Promise<LocationPermission> {
  const fg = await Location.requestForegroundPermissionsAsync();
  if (!fg.granted) return 'denied';
  const bg = await Location.requestBackgroundPermissionsAsync();
  return bg.granted ? 'always' : 'foreground';
}

export async function isTracking(): Promise<boolean> {
  try {
    return await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK);
  } catch {
    return false;
  }
}

export async function startTracking(): Promise<void> {
  if (await isTracking()) {
    await syncGpsMode();
    return;
  }
  const mode = desiredMode();
  await Location.startLocationUpdatesAsync(LOCATION_TASK, optionsFor(mode));
  setSetting('gpsMode', mode);
}

/** Restart tracking if it should be on (after an update, a crash, a reboot…). Must run with the app in the foreground. */
export async function ensureTracking(): Promise<boolean> {
  if (!getSetting('onboarded', false)) return false;
  if ((await locationPermission()) !== 'always') return false;
  try {
    await startTracking();
    return true;
  } catch {
    return false;
  }
}

/* ---------- addresses ---------- */

function formatAddress(a: Location.LocationGeocodedAddress | undefined): string | null {
  if (!a) return null;
  const street = [a.streetNumber, a.street].filter(Boolean).join(' ') || a.name || '';
  const city = a.city || a.subregion || a.district || '';
  const label = [street, city].filter(Boolean).join(', ');
  return label || null;
}

export async function addressFor(lat: number, lng: number): Promise<string | null> {
  try {
    const res = await Location.reverseGeocodeAsync({ latitude: lat, longitude: lng });
    return formatAddress(res[0]);
  } catch {
    return null;
  }
}

/** Fill in street addresses for trips that don't have them yet (needs network; runs when the app is open). */
export async function fillMissingLabels(): Promise<void> {
  const trips = tripsMissingLabels(15);
  for (const t of trips) {
    const patch: { start_label?: string; end_label?: string } = {};
    if (!t.start_label && t.start_lat != null && t.start_lng != null) {
      patch.start_label = placeNameAt(t.start_lat, t.start_lng) ?? (await addressFor(t.start_lat, t.start_lng)) ?? 'Adresse inconnue';
    }
    if (!t.end_label && t.end_lat != null && t.end_lng != null) {
      patch.end_label = placeNameAt(t.end_lat, t.end_lng) ?? (await addressFor(t.end_lat, t.end_lng)) ?? 'Adresse inconnue';
    }
    if (patch.start_label || patch.end_label) updateTrip(t.id, patch);
  }
}

export async function geocodePlace(address: string): Promise<Place | null> {
  try {
    const res = await Location.geocodeAsync(address);
    if (!res[0]) return null;
    return { lat: res[0].latitude, lng: res[0].longitude, label: address };
  } catch {
    return null;
  }
}

export async function currentPlace(): Promise<Place | null> {
  try {
    const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
    const label = (await addressFor(pos.coords.latitude, pos.coords.longitude)) ?? 'Position actuelle';
    return { lat: pos.coords.latitude, lng: pos.coords.longitude, label };
  } catch {
    return null;
  }
}
