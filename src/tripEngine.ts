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
 * points that follow confirm it and measure the distance. If precise GPS never comes,
 * coarse positions that keep getting farther from the start also confirm it: a real
 * drive must never be lost because the phone stayed on Wi-Fi/cell positions.
 *
 * Addresses: the start of a trip is the `anchor` (best known parked spot, normally where the
 * previous trip ended) and its end is the averaged position just after the vehicle stopped.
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
export const PARK_RADIUS = 150; // m — moving on foot around the parked vehicle is not driving
export const PARK_AVERAGE_MS = 60 * 1000; // fixes averaged right after the stop = arrival point
export const COARSE_MIN_MS = 45 * 1000; // coarse positions only count when precise ones are missing
export const COARSE_CONFIRM_M = 800; // m from the start, still growing = really driving
export const LEFT_ANCHOR_MS = 3 * 60 * 1000; // away on foot this long = the parked spot moved
export const PATH_STEP_M = 20; // m between two measured points (distance and route): shorter steps are mostly GPS noise
export const REF_MS = 9 * 1000; // fixes come every 3 s: speed without a GPS speed is measured over at least this long
export const PATH_MAX_POINTS = 1500;
export const PROBE_MS = 3 * 60 * 1000; // precise GPS this long to check a possible departure
export const PROBE_COOLDOWN_MS = 5 * 60 * 1000;
export const PROBE_STILL_COOLDOWN_MS = 60 * 1000; // after a check that quickly proved the vehicle is still there
export const MIN_TRIP_M = 500;
export const MIN_TRIP_MS = 90 * 1000;

export type Pt = { lat: number; lng: number; ts: number; speed: number | null; acc: number | null };

/** [lat, lng], rounded to about 1 m. */
export type PathPoint = [number, number];

/** Where and when the vehicle stopped, averaged from the first fixes after the stop. */
export type Park = { lat: number; lng: number; weight: number; ts: number; distance: number };

export type Active = {
  startTs: number;
  startLat: number;
  startLng: number;
  /** Time of the latest accepted position (moving or not). */
  lastTs: number;
  /** Position of the latest movement. */
  lastLat: number;
  lastLng: number;
  /** Accuracy of that position. */
  lastAcc?: number | null;
  /** Time of the latest movement: the arrival time once parked. */
  lastMovingTs: number;
  distance: number;
  /** Driving confirmed (GPS speed or fast segment). Older saved states have no field = confirmed. */
  confirmed?: boolean;
  /** Set while the vehicle is stopped; cleared when it drives again. */
  park?: Park | null;
  path?: PathPoint[];
};

export type EngineState = {
  active: Active | null;
  last: Pt | null;
  /** Best known position of the parked vehicle: the start of the next trip. */
  anchor?: Pt | null;
  /** When the phone was first seen away from the anchor without driving. */
  awayTs?: number | null;
  /** A fix at least REF_MS older than the newest ones, to measure a speed over more than 3 s. */
  ref?: Pt | null;
};

export type ClosedTrip = {
  startTs: number;
  endTs: number;
  startLat: number;
  startLng: number;
  endLat: number;
  endLng: number;
  distance: number;
  path: PathPoint[];
};
/** A trip candidate that was not saved, and why (written to the tracking log, to explain a missed trip). */
export type Dropped = {
  reason: 'phantom' | 'unconfirmed' | 'short';
  startTs: number;
  endTs: number;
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

const round5 = (x: number) => Math.round(x * 1e5) / 1e5;

function addToPath(path: PathPoint[] | undefined, lat: number, lng: number, force = false): PathPoint[] {
  const out = path ?? [];
  const prev = out[out.length - 1];
  if (prev && !force && haversine(prev[0], prev[1], lat, lng) < PATH_STEP_M) return out;
  const next: PathPoint[] = [...out, [round5(lat), round5(lng)]];
  // Very long trip: keep every second point rather than growing without limit.
  return next.length > PATH_MAX_POINTS ? next.filter((_, i) => i % 2 === 0 || i === next.length - 1) : next;
}

/** Arrival point: the averaged parked position if the stop was seen, else the last movement. */
function endOf(a: Active): { lat: number; lng: number; ts: number; distance: number; acc: number | null } {
  if (a.park) return { lat: a.park.lat, lng: a.park.lng, ts: a.park.ts, distance: a.park.distance, acc: 10 };
  return { lat: a.lastLat, lng: a.lastLng, ts: Math.min(a.lastTs, a.lastMovingTs), distance: a.distance, acc: a.lastAcc ?? null };
}

/** End the trip. Returns the new parked spot, or null if the trip never really happened. */
function close(a: Active, out: ClosedTrip[], dropped: Dropped[]): Pt | null {
  if (a.confirmed === false) {
    // never confirmed: phantom trip, drop it
    dropped.push({ reason: 'unconfirmed', startTs: a.startTs, endTs: a.lastMovingTs, distance: Math.round(a.distance) });
    return null;
  }
  const end = endOf(a);
  if (end.distance < MIN_TRIP_M || end.ts - a.startTs < MIN_TRIP_MS) {
    dropped.push({ reason: 'short', startTs: a.startTs, endTs: end.ts, distance: Math.round(end.distance) });
  } else {
    out.push({
      startTs: a.startTs,
      endTs: end.ts,
      startLat: a.startLat,
      startLng: a.startLng,
      endLat: end.lat,
      endLng: end.lng,
      distance: Math.round(end.distance),
      path: a.path ? addToPath(a.path, end.lat, end.lng, true) : [],
    });
  }
  return { lat: end.lat, lng: end.lng, ts: end.ts, speed: 0, acc: end.acc };
}

/** Driving speed between two fixes, over a distance longer than their position error. */
function fastSegment(from: Pt | null, p: Pt): boolean {
  if (!from) return false;
  const d = haversine(from.lat, from.lng, p.lat, p.lng);
  const dt = (p.ts - from.ts) / 1000;
  return dt > 0 && d >= Math.max(100, (p.acc ?? 0) + (from.acc ?? 0)) && d / dt >= START_SPEED && d / dt <= MAX_SEGMENT_SPEED;
}

const gpsDriving = (p: Pt) => p.speed != null && p.speed >= START_SPEED;

export type EngineResult = { state: EngineState; closed: ClosedTrip[]; dropped: Dropped[] };

export function runEngine(state: EngineState, input: Pt[]): EngineResult {
  const points = input.filter((p) => isFinite(p.lat) && isFinite(p.lng) && isFinite(p.ts)).sort((a, b) => a.ts - b.ts);
  let active: Active | null = state.active ? { ...state.active, park: state.active.park ? { ...state.active.park } : null } : null;
  let last: Pt | null = state.last;
  let anchor: Pt | null = state.anchor ?? state.last;
  let awayTs: number | null = state.awayTs ?? null;
  let ref: Pt | null = state.ref ?? state.last;
  const closed: ClosedTrip[] = [];
  const dropped: Dropped[] = [];

  const finish = (a: Active) => {
    anchor = close(a, closed, dropped) ?? anchor;
    awayTs = null;
    active = null;
  };
  const seen = (p: Pt) => {
    last = p;
    if (!ref || p.ts - ref.ts >= REF_MS) ref = p;
  };
  const move = (a: Active, p: Pt, d: number) => {
    a.lastTs = p.ts;
    a.lastMovingTs = p.ts;
    a.park = null;
    // Wait for a real step before measuring: in slow traffic, adding up 3 s steps would mostly add GPS noise.
    if (d < PATH_STEP_M) return;
    a.distance += d;
    a.lastLat = p.lat;
    a.lastLng = p.lng;
    a.lastAcc = p.acc;
    a.path = addToPath(a.path, p.lat, p.lng);
  };

  for (const p of points) {
    if (p.acc != null && p.acc > START_MAX_ACCURACY) continue;
    if (last && p.ts <= last.ts) continue; // duplicate / out of order
    const goodFix = p.acc == null || p.acc <= TRACK_MAX_ACCURACY;

    if (active) {
      const a: Active = active;
      const d = haversine(a.lastLat, a.lastLng, p.lat, p.lng);
      const dt = Math.max(1, (p.ts - a.lastTs) / 1000);

      if (p.ts - a.lastTs > STOP_MS) {
        // No positions for a while. Tunnel (still driving far and fast) → continue; otherwise it was parked.
        const tunnel = goodFix && p.ts - a.lastTs <= TUNNEL_MAX_MS && d >= DEPART_DISTANCE && d / dt >= TUNNEL_MIN_SPEED && d / dt <= MAX_SEGMENT_SPEED;
        if (tunnel) {
          move(a, p, d);
          seen(p);
          continue;
        }
        finish(a);
      } else if (!goodFix) {
        // Precise GPS is missing (app closed, GPS refused, indoors…). Coarse positions still show a real drive.
        const far = d >= Math.max(DEPART_DISTANCE, 2 * (p.acc ?? 0));
        const speedOk = d / dt >= TUNNEL_MIN_SPEED && d / dt <= MAX_SEGMENT_SPEED;
        if (p.ts - a.lastTs >= COARSE_MIN_MS && far && speedOk) {
          const net = haversine(a.startLat, a.startLng, p.lat, p.lng);
          const netBefore = haversine(a.startLat, a.startLng, a.lastLat, a.lastLng);
          const leaving = net >= Math.max(COARSE_CONFIRM_M, 3 * (p.acc ?? 0)) && net >= netBefore + 200;
          if (a.confirmed !== false || leaving) {
            a.confirmed = true;
            move(a, p, d);
            seen(p);
            continue;
          }
        }
        // It still tells us time passed while parked.
        if (d < (p.acc ?? 0) + 100 && p.ts - a.lastMovingTs > STOP_MS) {
          finish(a);
          seen(p);
        }
        continue;
      } else {
        if (d / dt > MAX_SEGMENT_SPEED) continue; // GPS jump
        const driving = gpsDriving(p) || fastSegment(ref, p);
        if (a.confirmed === false) {
          // Precise GPS shows the phone never left: the first coarse position was wrong.
          const back = Math.min(
            haversine(a.startLat, a.startLng, p.lat, p.lng),
            anchor ? haversine(anchor.lat, anchor.lng, p.lat, p.lng) : Infinity,
          );
          if (back <= Math.max(100, 2 * (p.acc ?? 0)) && !gpsDriving(p)) {
            dropped.push({ reason: 'phantom', startTs: a.startTs, endTs: p.ts, distance: Math.round(a.distance) });
            active = null;
            seen(p);
            continue;
          }
          if (gpsDriving(p) || (driving && haversine(a.startLat, a.startLng, p.lat, p.lng) >= DEPART_DISTANCE)) a.confirmed = true;
        }
        // Moving = GPS speed, or clearly away from the last movement point (more than the position error).
        const jitter = Math.max(40, (p.acc ?? 20) + (last?.acc ?? 20));
        const moving = (p.speed != null && p.speed >= MOVING_SPEED) || d > jitter;
        const offPark = a.park ? haversine(a.park.lat, a.park.lng, p.lat, p.lng) : 0;
        // Parked, a driving speed only counts once the position follows: it is sometimes wrong for one fix.
        const leftPark = !a.park || offPark > Math.max(PATH_STEP_M, p.acc ?? 20);
        if ((driving && leftPark) || (moving && (!a.park || offPark > PARK_RADIUS))) {
          move(a, p, d);
        } else {
          a.lastTs = p.ts;
          const weight = 1 / Math.max(5, p.acc ?? 20) ** 2;
          if (!a.park) {
            a.park = { lat: p.lat, lng: p.lng, weight, ts: a.lastMovingTs, distance: a.distance };
          } else if (!moving && offPark <= 40 && p.ts - a.park.ts <= PARK_AVERAGE_MS) {
            const total = a.park.weight + weight;
            a.park.lat += ((p.lat - a.park.lat) * weight) / total;
            a.park.lng += ((p.lng - a.park.lng) * weight) / total;
            a.park.weight = total;
          }
          if (p.ts - a.lastMovingTs > STOP_MS) finish(a);
        }
        seen(p);
        continue;
      }
    }

    // No trip in progress: does this point start one?
    const spot = anchor as Pt | null;
    const offSpot = spot ? haversine(spot.lat, spot.lng, p.lat, p.lng) : Infinity;
    let driving = goodFix && gpsDriving(p) && offSpot > Math.max(PATH_STEP_M, p.acc ?? 20); // one wrong speed on the spot is not a departure
    if (last) {
      const fromLast = haversine(last.lat, last.lng, p.lat, p.lng);
      const dt = (p.ts - last.ts) / 1000;
      const errorMargin = (p.acc ?? 0) + (last.acc ?? 0);
      const left = fromLast >= Math.max(DEPART_DISTANCE, errorMargin);
      // Far from the parked spot: either fast, or after a long silence (no updates while parked).
      if (!driving && dt > 0 && left && (dt >= 600 || fromLast / dt >= START_SPEED)) driving = true;
    }
    // Phone that reports no speed: fixes 3 s apart are never far from each other, so look over a longer time.
    if (!driving && goodFix && spot && offSpot >= DEPART_DISTANCE && fastSegment(ref, p)) driving = true;
    if (driving) {
      const fromSpot = spot ? haversine(spot.lat, spot.lng, p.lat, p.lng) : 0;
      const known = spot !== null && last !== null && fromSpot < 3000;
      const est = known ? Math.round((fromSpot / Math.max(p.speed ?? 0, 8)) * 1000) : 0;
      const startLat = known ? spot.lat : p.lat;
      const startLng = known ? spot.lng : p.lng;
      active = {
        startTs: known && last ? Math.max(awayTs ?? last.ts, p.ts - est) : p.ts,
        startLat,
        startLng,
        lastTs: p.ts,
        lastLat: p.lat,
        lastLng: p.lng,
        lastAcc: p.acc,
        lastMovingTs: p.ts,
        distance: known ? fromSpot : 0,
        confirmed: goodFix && gpsDriving(p),
        park: null,
        path: addToPath(addToPath([], startLat, startLng), p.lat, p.lng),
      };
      ref = p; // confirming without a GPS speed needs new movement, not the same jump counted twice
    } else if (!spot) {
      anchor = p;
    } else {
      // Parked or on foot: keep the best position of the vehicle, so the next trip starts at the right address.
      const away = haversine(spot.lat, spot.lng, p.lat, p.lng);
      const around = (spot.acc ?? 999) <= 30 ? PARK_RADIUS : 60;
      if (away <= Math.max(around, (p.acc ?? 0) + (spot.acc ?? 0))) {
        awayTs = null;
        // Only refine a vague spot: a precise one stays put while the driver walks around it.
        if ((spot.acc ?? 999) > 30 && (p.acc ?? 999) < (spot.acc ?? 999)) anchor = p;
      } else {
        awayTs = awayTs ?? p.ts;
        if (p.ts - awayTs >= LEFT_ANCHOR_MS) {
          anchor = p;
          awayTs = null;
        }
      }
    }
    seen(p);
  }

  return { state: { active, last, anchor, awayTs, ref }, closed, dropped };
}

/** The driver ended the trip by hand: close it now (same rules: tiny or unconfirmed trips are dropped). */
export function endTripNow(state: EngineState): EngineResult {
  const closed: ClosedTrip[] = [];
  const dropped: Dropped[] = [];
  const spot = state.active ? close(state.active, closed, dropped) : null;
  return { state: { active: null, last: state.last, anchor: spot ?? state.anchor ?? null, awayTs: null }, closed, dropped };
}

/** Close the trip in progress if the phone hasn't moved for STOP_MS (e.g. no GPS points since parking). */
export function finalizeIfStale(state: EngineState, now: number): EngineResult {
  if (state.active && now - state.active.lastMovingTs > STOP_MS) return endTripNow(state);
  return { state, closed: [], dropped: [] };
}

/** A short burst of precise GPS, asked when a parked phone seems to have left. */
export type Probe = { until: number; lat: number; lng: number; still?: boolean };

/**
 * While parked the phone only gets coarse positions, sometimes too coarse to start a trip.
 * If one of them is away from the parked spot (beyond its own error), ask for precise GPS for
 * a few minutes: it either confirms the drive or shows the phone is still there (then stop at once,
 * to save the battery and be ready for the real departure).
 */
export function nextProbe(state: EngineState, prev: Probe | null, newest: Pt, now: number): Probe | null {
  if (state.active) return null;
  const spot = state.anchor ?? state.last;
  const away = spot ? haversine(spot.lat, spot.lng, newest.lat, newest.lng) : 0;
  if (prev && now < prev.until) {
    const still = spot && (newest.acc ?? 999) <= 30 && away <= 60 && (newest.speed ?? 0) < MOVING_SPEED;
    return still ? { ...prev, until: now, still: true } : prev;
  }
  if (!spot) return prev;
  const error = newest.acc ?? 0;
  if (away < Math.max(100, error)) return prev;
  // Nothing found last time: wait a bit, unless the phone is now clearly somewhere else.
  const cooldown = prev?.still ? PROBE_STILL_COOLDOWN_MS : PROBE_COOLDOWN_MS;
  if (prev && now - prev.until < cooldown && haversine(prev.lat, prev.lng, newest.lat, newest.lng) < Math.max(500, error)) return prev;
  return { until: now + PROBE_MS, lat: newest.lat, lng: newest.lng };
}
