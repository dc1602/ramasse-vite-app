/**
 * Pure trip-detection state machine (no Expo imports, so it can be unit-tested).
 *  - A trip starts when the phone moves at driving speed (≥ 15 km/h).
 *  - It ends when the phone has not moved for STOP_MS (parked, at a client, at home).
 */

export const START_SPEED = 4.2; // m/s ≈ 15 km/h
export const MOVING_SPEED = 1.5; // m/s
export const STOP_MS = 4 * 60 * 1000;
export const MAX_ACCURACY = 60; // m
export const MAX_SEGMENT_SPEED = 70; // m/s (GPS jumps)
export const MIN_TRIP_M = 500;
export const MIN_TRIP_MS = 90 * 1000;

export type Pt = { lat: number; lng: number; ts: number; speed: number | null; acc: number | null };

export type Active = {
  startTs: number;
  startLat: number;
  startLng: number;
  lastTs: number;
  lastLat: number;
  lastLng: number;
  lastMovingTs: number;
  distance: number;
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
  if (a.distance < MIN_TRIP_M || a.lastTs - a.startTs < MIN_TRIP_MS) return;
  out.push({
    startTs: a.startTs,
    endTs: a.lastTs,
    startLat: a.startLat,
    startLng: a.startLng,
    endLat: a.lastLat,
    endLng: a.lastLng,
    distance: Math.round(a.distance),
  });
}

export function runEngine(state: EngineState, input: Pt[]): { state: EngineState; closed: ClosedTrip[] } {
  const points = input.filter((p) => isFinite(p.lat) && isFinite(p.lng) && isFinite(p.ts)).sort((a, b) => a.ts - b.ts);
  let active: Active | null = state.active ? { ...state.active } : null;
  let last: Pt | null = state.last;
  const closed: ClosedTrip[] = [];

  for (const p of points) {
    if (p.acc != null && p.acc > MAX_ACCURACY) continue;
    if (last && p.ts <= last.ts) continue; // duplicate / out of order

    if (active) {
      if (p.ts - active.lastTs > STOP_MS) {
        // No points for a while: the vehicle was parked. Close, then check whether this point starts a new trip.
        close(active, closed);
        active = null;
      } else {
        const d = haversine(active.lastLat, active.lastLng, p.lat, p.lng);
        const dt = Math.max(1, (p.ts - active.lastTs) / 1000);
        if (d / dt > MAX_SEGMENT_SPEED) continue; // GPS jump
        active.distance += d;
        active.lastTs = p.ts;
        active.lastLat = p.lat;
        active.lastLng = p.lng;
        const speed = p.speed != null && p.speed >= 0 ? p.speed : d / dt;
        if (speed >= MOVING_SPEED || d > 40) {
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
    let driving = p.speed != null && p.speed >= START_SPEED;
    let fromLast = 0;
    if (last) {
      fromLast = haversine(last.lat, last.lng, p.lat, p.lng);
      const dt = (p.ts - last.ts) / 1000;
      if (!driving && dt > 0 && dt < 600 && fromLast >= 300 && fromLast / dt >= START_SPEED) driving = true;
    }
    if (driving) {
      const fromStop = last !== null && fromLast < 2000;
      const startLat = fromStop && last ? last.lat : p.lat;
      const startLng = fromStop && last ? last.lng : p.lng;
      const est = fromStop ? Math.round((fromLast / Math.max(p.speed ?? 0, 8)) * 1000) : 0;
      const startTs = fromStop && last ? Math.max(last.ts, p.ts - est) : p.ts;
      active = {
        startTs,
        startLat,
        startLng,
        lastTs: p.ts,
        lastLat: p.lat,
        lastLng: p.lng,
        lastMovingTs: p.ts,
        distance: fromStop ? fromLast : 0,
      };
    }
    last = p;
  }

  return { state: { active, last }, closed };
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
