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
import { AppState } from 'react-native';
import {
  addressFixAt,
  emitTripsChanged,
  getSetting,
  insertTrip,
  logEvent,
  Place,
  placeNameAt,
  saveTripPath,
  setSetting,
  tripsMissingLabels,
  updateTrip,
} from './db';
import { updateReminder } from './reminder';
import { sharePosition } from './share';
import { Active, ClosedTrip, EngineResult, EngineState, endTripNow, finalizeIfStale, haversine, nextProbe, Probe, Pt, runEngine } from './tripEngine';

export const LOCATION_TASK = 'ramassevite-location-task';
const PLACE_RADIUS = 250; // m — "at home"

function near(place: Place | null, lat: number, lng: number): boolean {
  return !!place && haversine(place.lat, place.lng, lat, lng) <= PLACE_RADIUS;
}

function loadState(): EngineState {
  return {
    active: getSetting<Active | null>('activeTrip', null),
    last: getSetting<Pt | null>('lastPoint', null),
    anchor: getSetting<Pt | null>('anchorPoint', null),
    awayTs: getSetting<number | null>('awayTs', null),
    ref: getSetting<Pt | null>('refPoint', null),
  };
}

function saveState(s: EngineState): void {
  setSetting('activeTrip', s.active);
  setSetting('lastPoint', s.last);
  setSetting('anchorPoint', s.anchor ?? null);
  setSetting('awayTs', s.awayTs ?? null);
  setSetting('refPoint', s.ref ?? null);
}

/** Name we already know for this spot: home, a named place, or an address the driver corrected. */
function knownLabel(lat: number, lng: number): string | null {
  if (near(getSetting<Place | null>('home', null), lat, lng)) return 'Domicile';
  return placeNameAt(lat, lng) ?? addressFixAt(lat, lng);
}

function saveClosed(closed: ClosedTrip[]): void {
  if (closed.length === 0) return;
  for (const c of closed) {
    const id = insertTrip({
      start_ts: c.startTs,
      end_ts: c.endTs,
      start_lat: c.startLat,
      start_lng: c.startLng,
      end_lat: c.endLat,
      end_lng: c.endLng,
      start_label: knownLabel(c.startLat, c.startLng),
      end_label: knownLabel(c.endLat, c.endLng),
      distance_m: c.distance,
      category: 'unclassified',
      purpose: null,
      note: null,
      auto: 0,
    });
    saveTripPath(id, c.path);
    logEvent('trajet', { id, debut: c.startTs, fin: c.endTs, m: c.distance, points: c.path.length });
  }
  emitTripsChanged();
  updateReminder().catch(() => {});
}

/** Log what the engine decided: a trip candidate started, or one that was not saved and why. */
function logEngine(before: EngineState, r: EngineResult, how: string): void {
  if (!before.active && r.state.active) logEvent('depart', { debut: r.state.active.startTs, confirme: r.state.active.confirmed !== false });
  for (const d of r.dropped) logEvent('ignore', { raison: d.reason, debut: d.startTs, fin: d.endTs, m: d.distance, par: how });
}

export function processPoints(points: Pt[]): void {
  const before = loadState();
  const r = runEngine(before, points);
  const { state, closed } = r;
  saveState(state);
  logEngine(before, r, 'gps');
  const now = Date.now();
  if (points.length > 0) {
    const newest = points.reduce((a, b) => (b.ts > a.ts ? b : a));
    // No position for a long time: the phone stopped the tracking (battery saving, app killed…).
    const prev = getSetting<{ ts: number } | null>('lastFix', null);
    if (prev && newest.ts - prev.ts > 10 * 60 * 1000) logEvent('silence', { depuis: prev.ts, jusqua: newest.ts, mode: getSetting('gpsMode', null) }, newest.ts);
    setSetting('lastFix', { ts: newest.ts, acc: newest.acc });
    setSetting('gpsProbe', nextProbe(state, getSetting<Probe | null>('gpsProbe', null), newest, now));
  }
  saveClosed(closed);
}

/* ---------- battery mode: coarse positions while parked, precise GPS while driving ---------- */

/** 'day' = parked during work hours (departures seen faster), 'idle' = parked the rest of the time. */
type GpsMode = 'trip' | 'day' | 'idle';

const WORK_START_H = 6;
const WORK_END_H = 20;

function workHours(): boolean {
  const h = new Date().getHours();
  return h >= WORK_START_H && h < WORK_END_H;
}

const FOREGROUND_SERVICE = {
  // Required by Android. Kept plain: a notificationColor would paint the whole notification.
  notificationTitle: 'Suivi des trajets actif',
  notificationBody: 'Pour masquer : app › Réglages › Notification de suivi.',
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
    ? // 3 s: the route on the map follows the streets (about 40 m between points in town). 0 m: positions keep coming once parked, so the stop is seen.
      { ...common, accuracy: Location.Accuracy.High, timeInterval: 3000, distanceInterval: 0 }
    : // 0 m here too: a parked phone must keep receiving positions, else it would not notice that it is 6 h or 20 h.
      { ...common, accuracy: Location.Accuracy.Balanced, timeInterval: mode === 'day' ? 15000 : 60000, distanceInterval: 0 };
}

export function batterySaverOn(): boolean {
  return getSetting('batterySaver', true);
}

function desiredMode(): GpsMode {
  const probe = getSetting<Probe | null>('gpsProbe', null);
  if (!batterySaverOn() || getActiveTrip() || (probe && Date.now() < probe.until)) return 'trip';
  return workHours() ? 'day' : 'idle';
}

/**
 * Apply a GPS mode to the running request.
 *
 * expo-location refuses `startLocationUpdatesAsync` with a `foregroundService` option while the app is in
 * the background. Without that option the request is updated and the service already running stays up.
 * In the foreground the option is required: leaving it out would stop the service.
 * (Before 1.2.0 the background call always failed, so drives with the app closed never got precise GPS.)
 */
async function applyMode(mode: GpsMode): Promise<void> {
  const options = optionsFor(mode);
  try {
    await Location.startLocationUpdatesAsync(LOCATION_TASK, options);
  } catch (e) {
    if (AppState.currentState === 'active') {
      logEvent('mode', { vers: mode, erreur: String(e) });
      throw e;
    }
    const { foregroundService: _running, ...background } = options;
    try {
      await Location.startLocationUpdatesAsync(LOCATION_TASK, background);
    } catch (e2) {
      logEvent('mode', { vers: mode, erreur: String(e2) });
      throw e2;
    }
  }
  if (getSetting<GpsMode | null>('gpsMode', null) !== mode) logEvent('mode', { vers: mode });
  setSetting('gpsMode', mode);
}

let modeQueue: Promise<void> = Promise.resolve();

/** Switch the GPS request between parked and driving modes when needed. Safe to call often. */
export function syncGpsMode(force = false): Promise<void> {
  modeQueue = modeQueue.then(async () => {
    try {
      const want = desiredMode();
      if (!force && getSetting<GpsMode | null>('gpsMode', null) === want) return;
      if (!(await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK))) return;
      await applyMode(want);
    } catch {
      // Keep the current mode; we'll try again with the next position.
    }
  });
  return modeQueue;
}

/** Newest position received and GPS mode, shown in Réglages to check a phone that misses trips. */
export function trackingHealth(): { lastFix: { ts: number; acc: number | null } | null; precise: boolean } {
  return {
    lastFix: getSetting<{ ts: number; acc: number | null } | null>('lastFix', null),
    precise: getSetting<GpsMode | null>('gpsMode', null) === 'trip',
  };
}

export function getActiveTrip(): Active | null {
  return getSetting<Active | null>('activeTrip', null);
}

/** "Terminer" button: end the trip in progress now. Returns false if it was too short to keep. */
export function stopActiveTrip(): boolean {
  const before = loadState();
  const r = endTripNow(before);
  const { state, closed } = r;
  saveState(state);
  logEngine(before, r, 'terminer');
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
  const r = finalizeIfStale(before, now);
  const { state, closed } = r;
  if (closed.length || state.active === null) saveState(state);
  logEngine(before, r, 'ouverture');
  saveClosed(closed);
  if (before.active && !state.active) shareParked(state);
  syncGpsMode().catch(() => {});
}

TaskManager.defineTask<{ locations: Location.LocationObject[] }>(LOCATION_TASK, async ({ data, error }) => {
  if (error) logEvent('erreur', { ou: 'gps', message: String(error.message ?? error) });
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
  } catch (e) {
    // Never let the background task crash.
    logEvent('erreur', { ou: 'tache', message: String(e) });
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

/** False when Android only gives an approximate position (± 2 km): no trip can be detected then. */
export async function precisePermission(): Promise<boolean> {
  const fg = await Location.getForegroundPermissionsAsync();
  return !fg.granted || fg.android?.accuracy !== 'coarse';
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
    // Always re-apply here: it restores the foreground service option dropped by background mode changes.
    await syncGpsMode(true);
    return;
  }
  const mode = desiredMode();
  await Location.startLocationUpdatesAsync(LOCATION_TASK, optionsFor(mode));
  setSetting('gpsMode', mode);
}

/** Restart tracking if it should be on (after an update, a crash, a reboot…). Must run with the app in the foreground. */
export async function ensureTracking(): Promise<boolean> {
  if (!getSetting('onboarded', false)) return false;
  const permission = await locationPermission();
  const precise = await precisePermission().catch(() => null);
  const wasRunning = await isTracking();
  let ok = permission === 'always';
  let error: string | null = null;
  if (ok) {
    try {
      await startTracking();
    } catch (e) {
      ok = false;
      error = String(e);
    }
  }
  logEvent('ouverture', { position: permission, exacte: precise, suiviActif: wasRunning, ok, ...(error ? { erreur: error } : {}) });
  return ok;
}

/* ---------- addresses ---------- */

function formatAddress(a: Location.LocationGeocodedAddress | undefined): string | null {
  if (!a) return null;
  const street = [a.streetNumber, a.street].filter(Boolean).join(' ') || a.formattedAddress?.split(',')[0]?.trim() || a.name || '';
  const city = a.city || a.district || a.subregion || '';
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
    // No answer (offline): leave it empty, the next opening of the app tries again.
    if (!t.start_label && t.start_lat != null && t.start_lng != null) {
      patch.start_label = knownLabel(t.start_lat, t.start_lng) ?? (await addressFor(t.start_lat, t.start_lng)) ?? undefined;
    }
    if (!t.end_label && t.end_lat != null && t.end_lng != null) {
      patch.end_label = knownLabel(t.end_lat, t.end_lng) ?? (await addressFor(t.end_lat, t.end_lng)) ?? undefined;
    }
    if (!patch.start_label) delete patch.start_label;
    if (!patch.end_label) delete patch.end_label;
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
