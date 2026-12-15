/**
 * Pure trip-detection state machine (no Expo imports, so it can be unit-tested).
 *  - A trip starts when the phone moves at driving speed (≥ 15 km/h), or is found
 *    more than 300 m away from where it was parked.
 *  - It ends when the phone has not moved for STOP_MS (parked, at a client, at home).
 *    The trip's end time is the arrival (last movement), not the moment the stop is detected.
 *  - A gap with no positions (tunnel) does not end the trip if the next position shows
 *    the vehicle kept driving.
 *  - A trip is only kept once driving is confirmed (a GPS speed or a fast segment):
 *    this rejects "phantom trips" caused by a Wi-Fi position jumping while parked.
 *
 * Battery mode: while parked the app asks for coarse Wi-Fi/cell positions only
 * (accuracy often 30–200 m). Those can start a trip candidate; the precise GPS
 * points that follow confirm it and measure the distance.
 */

export const START_SPEED = 4.2; // m/s ≈ 15 km/h
export const MOVING_SPEED = 1.5; // m/s
export const STOP_MS = 5 * 60 * 1000; // still for 5 min = trip over
export const TUNNEL_MAX_MS = 15 * 60 * 1000; // a silent gap longer than this always ends the trip
export const TUNNEL_MIN_SPEED = 3; // m/s average across the gap = still driving
export const START_MAX_ACCURACY = 250; // m — coarse positions can start a candidate
export const TRACK_MAX_ACCURACY = 100; // m — positions used to measure distance
export const DEPART_DISTANCE = 300; // m away from the parked spot = we left
export const MAX_SEGMENT_SPEED = 70; // m/s (GPS jumps)
export const MIN_TRIP_M = 500;
export const MIN_TRIP_MS = 90 * 1000;

export type Pt = { lat: number; lng: number; ts: number; speed: number | null; acc: number | null };

export type Active = {
  startTs: number;
  startLat: number;
  startLng: number;
  /** Time of the latest accepted position (moving or not). */
  lastTs: number;
  /** Position of the latest movement: the arrival point once parked. */
  lastLat: number;
  lastLng: number;
  /** Time of the latest movement: the arrival time once parked. */
  lastMovingTs: number;
  distance: number;
  /** Driving confirmed (GPS speed or fast segment). Older saved states have no field = confirmed. */
  confirmed?: boolean;
};

export type EngineState = { active: Active | null; last: Pt | null };

export type ClosedTrip = {
  startTs: number;
  endTs: number;
  startLat: number;
  startLng: number;
  endLat: number;
  endLng: number;
  distance: number;
};

export function haversine(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000;
  const toRad = (x: number) => (x * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

function close(a: Active, out: ClosedTrip[]): void {
  if (a.confirmed === false) return; // never confirmed: phantom trip, drop it
  const endTs = Math.min(a.lastTs, a.lastMovingTs);
  if (a.distance < MIN_TRIP_M || endTs - a.startTs < MIN_TRIP_MS) return;
  out.push({
    startTs: a.startTs,
    endTs,
    startLat: a.startLat,
    startLng: a.startLng,
    endLat: a.lastLat,
    endLng: a.lastLng,
    distance: Math.round(a.distance),
  });
}

/** A point "proves" driving: reported GPS speed, or a fast segment longer than the position error. */
function provesDriving(p: Pt, d: number, dtSec: number): boolean {
  if (p.speed != null && p.speed >= START_SPEED && (p.acc == null || p.acc <= TRACK_MAX_ACCURACY)) return true;
  const minSegment = Math.max(100, 2 * (p.acc ?? 0));
  return d >= minSegment && dtSec > 0 && d / dtSec >= START_SPEED;
}

export function runEngine(state: EngineState, input: Pt[]): { state: EngineState; closed: ClosedTrip[] } {
  const points = input.filter((p) => isFinite(p.lat) && isFinite(p.lng) && isFinite(p.ts)).sort((a, b) => a.ts - b.ts);
  let active: Active | null = state.active ? { ...state.active } : null;
  let last: Pt | null = state.last;
  const closed: ClosedTrip[] = [];

  for (const p of points) {
    if (p.acc != null && p.acc > START_MAX_ACCURACY) continue;
    if (last && p.ts <= last.ts) continue; // duplicate / out of order

    if (active) {
      const goodFix = p.acc == null || p.acc <= TRACK_MAX_ACCURACY;
      const d = haversine(active.lastLat, active.lastLng, p.lat, p.lng);
      const dt = Math.max(1, (p.ts - active.lastTs) / 1000);

      if (p.ts - active.lastTs > STOP_MS) {
        // No positions for a while. Tunnel (still driving far and fast) → continue; otherwise it was parked.
        const tunnel = goodFix && p.ts - active.lastTs <= TUNNEL_MAX_MS && d >= DEPART_DISTANCE && d / dt >= TUNNEL_MIN_SPEED && d / dt <= MAX_SEGMENT_SPEED;
        if (tunnel) {
          active.distance += d;
          active.lastTs = p.ts;
          active.lastLat = p.lat;
          active.lastLng = p.lng;
          active.lastMovingTs = p.ts;
          last = p;
          continue;
        }
        close(active, closed);
        active = null;
      } else {
        if (!goodFix) {
          // Too coarse to measure distance, but it still tells us time passed while parked.
          if (d < (p.acc ?? 0) + 100 && p.ts - active.lastMovingTs > STOP_MS) {
            close(active, closed);
            active = null;
            last = p;
          }
          continue;
        }
        if (d / dt > MAX_SEGMENT_SPEED) continue; // GPS jump
        if (!active.confirmed && provesDriving(p, d, dt)) active.confirmed = true;
        // Moving = GPS speed, or clearly away from the last movement point (more than the position error).
        const jitter = Math.max(40, (p.acc ?? 20) + (last?.acc ?? 20));
        const moving = (p.speed != null && p.speed >= MOVING_SPEED) || d > jitter;
        active.lastTs = p.ts;
        if (moving) {
          active.distance += d;
          active.lastLat = p.lat;
          active.lastLng = p.lng;
          active.lastMovingTs = p.ts;
        } else if (p.ts - active.lastMovingTs > STOP_MS) {
          close(active, closed);
          active = null;
        }
        last = p;
        continue;
      }
    }

    // No trip in progress: does this point start one?
    const goodFix = p.acc == null || p.acc <= TRACK_MAX_ACCURACY;
    let driving = goodFix && p.speed != null && p.speed >= START_SPEED;
    let fromLast = 0;
    let dt = 0;
    if (last) {
      fromLast = haversine(last.lat, last.lng, p.lat, p.lng);
      dt = (p.ts - last.ts) / 1000;
      const errorMargin = (p.acc ?? 0) + (last.acc ?? 0);
      const left = fromLast >= Math.max(DEPART_DISTANCE, errorMargin);
      // Far from the parked spot: either fast, or after a long silence (no updates while parked).
      if (!driving && dt > 0 && left && (dt >= 600 || fromLast / dt >= START_SPEED)) driving = true;
    }
    if (driving) {
      const fromStop = last !== null && fromLast < 3000;
      const startLat = fromStop && last ? last.lat : p.lat;
      const startLng = fromStop && last ? last.lng : p.lng;
      const est = fromStop ? Math.round((fromLast / Math.max(p.speed ?? 0, 8)) * 1000) : 0;
      const startTs = fromStop && last ? Math.max(last.ts, p.ts - est) : p.ts;
      const confirmed = goodFix && p.speed != null && p.speed >= START_SPEED;
      active = {
        startTs,
        startLat,
        startLng,
        lastTs: p.ts,
        lastLat: p.lat,
        lastLng: p.lng,
        lastMovingTs: p.ts,
        distance: fromStop ? fromLast : 0,
        confirmed,
      };
    }
    last = p;
  }

  return { state: { active, last }, closed };
}

/** The driver ended the trip by hand: close it now (same rules: tiny or unconfirmed trips are dropped). */
export function endTripNow(state: EngineState): { state: EngineState; closed: ClosedTrip[] } {
  const closed: ClosedTrip[] = [];
  if (state.active) close(state.active, closed);
  return { state: { active: null, last: state.last }, closed };
}

/** Close the trip in progress if the phone hasn't moved for STOP_MS (e.g. no GPS points since parking). */
export function finalizeIfStale(state: EngineState, now: number): { state: EngineState; closed: ClosedTrip[] } {
  const closed: ClosedTrip[] = [];
  if (state.active && now - state.active.lastMovingTs > STOP_MS) {
    close(state.active, closed);
    return { state: { active: null, last: state.last }, closed };
  }
  return { state, closed };
}
