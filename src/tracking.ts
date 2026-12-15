/**
 * Always-on trip tracking.
 *
 * A background location task (Android foreground service with a permanent notification)
 * receives GPS points and feeds them to the trip engine (tripEngine.ts).
 * Finished trips are saved "à classer", except home ↔ shop trips, which are saved as
 * personal automatically.
 *
 * Imported once at the top of index.ts so the task is defined in the global scope
 * (required for background execution and restart after the phone reboots).
 */
import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import { emitTripsChanged, getSetting, insertTrip, Place, setSetting, tripsMissingLabels, updateTrip } from './db';
import { DEFAULT_SHOP } from './theme';
import { Active, ClosedTrip, EngineState, finalizeIfStale, haversine, Pt, runEngine } from './tripEngine';

export const LOCATION_TASK = 'ramassevite-location-task';
const PLACE_RADIUS = 250; // m — "at home" / "at the shop"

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
  const shop = getSetting<Place | null>('shop', null);
  for (const c of closed) {
    const startHome = near(home, c.startLat, c.startLng);
    const startShop = near(shop, c.startLat, c.startLng);
    const endHome = near(home, c.endLat, c.endLng);
    const endShop = near(shop, c.endLat, c.endLng);
    const commute = (startHome && endShop) || (startShop && endHome);
    insertTrip({
      start_ts: c.startTs,
      end_ts: c.endTs,
      start_lat: c.startLat,
      start_lng: c.startLng,
      end_lat: c.endLat,
      end_lng: c.endLng,
      start_label: startHome ? 'Domicile' : startShop ? 'Atelier' : null,
      end_label: endHome ? 'Domicile' : endShop ? 'Atelier' : null,
      distance_m: c.distance,
      category: commute ? 'personal' : 'unclassified',
      purpose: null,
      note: commute ? 'Domicile ↔ atelier (classé automatiquement)' : null,
      auto: commute ? 1 : 0,
    });
  }
  emitTripsChanged();
}

export function processPoints(points: Pt[]): void {
  const { state, closed } = runEngine(loadState(), points);
  saveState(state);
  setSetting('lastFixTs', Date.now());
  saveClosed(closed);
}

export function getActiveTrip(): Active | null {
  return getSetting<Active | null>('activeTrip', null);
}

/** Close a trip whose last movement is old (called whenever the app comes to the foreground). */
export function finalizeStaleTrip(now = Date.now()): void {
  const { state, closed } = finalizeIfStale(loadState(), now);
  if (closed.length || state.active === null) saveState(state);
  saveClosed(closed);
}

TaskManager.defineTask<{ locations: Location.LocationObject[] }>(LOCATION_TASK, async ({ data, error }) => {
  if (error || !data?.locations?.length) return;
  try {
    processPoints(
      data.locations.map((l) => ({
        lat: l.coords.latitude,
        lng: l.coords.longitude,
        ts: l.timestamp,
        speed: l.coords.speed,
        acc: l.coords.accuracy,
      })),
    );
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
  if (await isTracking()) return;
  await Location.startLocationUpdatesAsync(LOCATION_TASK, {
    accuracy: Location.Accuracy.High,
    timeInterval: 15000,
    distanceInterval: 30,
    pausesUpdatesAutomatically: false,
    activityType: Location.ActivityType.AutomotiveNavigation,
    showsBackgroundLocationIndicator: false,
    foregroundService: {
      notificationTitle: 'Ramasse Vite · suivi actif',
      notificationBody: 'Vos trajets sont enregistrés automatiquement.',
      notificationColor: '#F97316',
      killServiceOnDestroy: false,
    },
  });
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
      patch.start_label = (await addressFor(t.start_lat, t.start_lng)) ?? 'Adresse inconnue';
    }
    if (!t.end_label && t.end_lat != null && t.end_lng != null) {
      patch.end_label = (await addressFor(t.end_lat, t.end_lng)) ?? 'Adresse inconnue';
    }
    if (patch.start_label || patch.end_label) updateTrip(t.id, patch);
  }
}

/**
 * The shop address is fixed per company (not editable in the app).
 * Keeps the saved shop location in step with the driver's company.
 */
export async function ensureShopForCompany(company: string | null | undefined): Promise<void> {
  const addr = company ? DEFAULT_SHOP[company] ?? null : null;
  const cur = getSetting<Place | null>('shop', null);
  if (!addr) {
    if (cur) setSetting('shop', null);
    return;
  }
  if (cur && cur.label === addr) return;
  const place = await geocodePlace(addr);
  if (place) setSetting('shop', { ...place, label: addr });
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
