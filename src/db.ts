import * as SQLite from 'expo-sqlite';
import type { PathPoint } from './tripEngine';

export type Category = 'unclassified' | 'business' | 'personal';
export type Purpose = 'job' | 'ecocentre' | 'materiel' | 'autre';

export const PURPOSES: { id: Purpose; label: string }[] = [
  { id: 'job', label: 'Job client' },
  { id: 'ecocentre', label: 'Écocentre' },
  { id: 'materiel', label: 'Matériel' },
  { id: 'autre', label: 'Autre' },
];

export function purposeLabel(p: Purpose | null | undefined): string {
  return PURPOSES.find((x) => x.id === p)?.label ?? 'Affaires';
}

export interface Trip {
  id: number;
  start_ts: number;
  end_ts: number;
  start_lat: number | null;
  start_lng: number | null;
  end_lat: number | null;
  end_lng: number | null;
  start_label: string | null;
  end_label: string | null;
  distance_m: number;
  category: Category;
  purpose: Purpose | null;
  note: string | null;
  auto: number;
  source: TripSource;
  created_at: number;
}

export type TripSource = 'gps' | 'manual' | 'merged';

export type NewTrip = Omit<Trip, 'id' | 'created_at' | 'source'> & { source?: TripSource };

export interface NamedPlace {
  id: number;
  name: string;
  lat: number;
  lng: number;
  created_at: number;
}

export interface Place {
  lat: number;
  lng: number;
  label: string;
}

let database: SQLite.SQLiteDatabase | null = null;

export function db(): SQLite.SQLiteDatabase {
  if (!database) {
    database = SQLite.openDatabaseSync('ramassevite.db');
    database.execSync(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY NOT NULL, value TEXT);
      CREATE TABLE IF NOT EXISTS trips (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        start_ts INTEGER NOT NULL,
        end_ts INTEGER NOT NULL,
        start_lat REAL, start_lng REAL, end_lat REAL, end_lng REAL,
        start_label TEXT, end_label TEXT,
        distance_m REAL NOT NULL DEFAULT 0,
        category TEXT NOT NULL DEFAULT 'unclassified',
        purpose TEXT, note TEXT,
        auto INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS trips_start_ts ON trips(start_ts);
      CREATE TABLE IF NOT EXISTS places (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        lat REAL NOT NULL,
        lng REAL NOT NULL,
        created_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS trip_paths (trip_id INTEGER PRIMARY KEY NOT NULL, path TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS events (ts INTEGER NOT NULL, kind TEXT NOT NULL, detail TEXT);
      CREATE INDEX IF NOT EXISTS events_ts ON events(ts);
      CREATE TABLE IF NOT EXISTS address_fixes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        label TEXT NOT NULL,
        lat REAL NOT NULL,
        lng REAL NOT NULL
      );
    `);
    const cols = database.getAllSync<{ name: string }>('PRAGMA table_info(trips)');
    if (!cols.some((c) => c.name === 'source')) {
      database.execSync("ALTER TABLE trips ADD COLUMN source TEXT NOT NULL DEFAULT 'gps'");
    }
    // Before 1.2.0 an address looked up without network was saved as unknown for good: look it up again.
    database.execSync(`
      UPDATE trips SET start_label = NULL WHERE start_label = 'Adresse inconnue' AND start_lat IS NOT NULL;
      UPDATE trips SET end_label = NULL WHERE end_label = 'Adresse inconnue' AND end_lat IS NOT NULL;
    `);
  }
  return database;
}

/* ---------- tracking log (stays on the phone; sent only with « Envoyer un diagnostic ») ---------- */

export const LOG_DAYS = 30;
export type LogEvent = { ts: number; kind: string; detail: Record<string, unknown> | null };

let logCount = 0;

/** Note what the tracking did, to explain a missed or odd trip later. Never throws. */
export function logEvent(kind: string, detail?: Record<string, unknown>, ts = Date.now()): void {
  try {
    db().runSync('INSERT INTO events (ts, kind, detail) VALUES (?, ?, ?)', [ts, kind, detail ? JSON.stringify(detail) : null]);
    if (logCount++ % 200 === 0) db().runSync('DELETE FROM events WHERE ts < ?', [Date.now() - LOG_DAYS * 86400e3]);
  } catch {
    /* the log must never break tracking */
  }
}

export function eventsSince(ts: number): LogEvent[] {
  return db()
    .getAllSync<{ ts: number; kind: string; detail: string | null }>('SELECT ts, kind, detail FROM events WHERE ts >= ? ORDER BY ts', [ts])
    .map((e) => ({ ts: e.ts, kind: e.kind, detail: e.detail ? (JSON.parse(e.detail) as Record<string, unknown>) : null }));
}

/* ---------- settings ---------- */

export function getSetting<T>(key: string, fallback: T): T {
  const row = db().getFirstSync<{ value: string | null }>('SELECT value FROM settings WHERE key = ?', key);
  if (!row || row.value == null) return fallback;
  try {
    return JSON.parse(row.value) as T;
  } catch {
    return fallback;
  }
}

export function setSetting(key: string, value: unknown): void {
  db().runSync(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    key,
    JSON.stringify(value ?? null),
  );
}

/* ---------- trips ---------- */

export function insertTrip(t: NewTrip): number {
  const r = db().runSync(
    `INSERT INTO trips (start_ts, end_ts, start_lat, start_lng, end_lat, end_lng, start_label, end_label,
      distance_m, category, purpose, note, auto, source, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    t.start_ts, t.end_ts, t.start_lat, t.start_lng, t.end_lat, t.end_lng, t.start_label, t.end_label,
    t.distance_m, t.category, t.purpose, t.note, t.auto, t.source ?? 'gps', Date.now(),
  );
  return Number(r.lastInsertRowId);
}

/** Route of a trip for the map. Kept apart from `trips` so the lists stay light. */
export function saveTripPath(tripId: number, path: PathPoint[]): void {
  if (path.length < 2) return;
  db().runSync('INSERT OR REPLACE INTO trip_paths (trip_id, path) VALUES (?, ?)', tripId, JSON.stringify(path));
}

export function tripPath(tripId: number): PathPoint[] | null {
  const row = db().getFirstSync<{ path: string }>('SELECT path FROM trip_paths WHERE trip_id = ?', tripId);
  if (!row) return null;
  try {
    return JSON.parse(row.path) as PathPoint[];
  } catch {
    return null;
  }
}

export function tripsBetween(from: number, to: number): Trip[] {
  return db().getAllSync<Trip>('SELECT * FROM trips WHERE start_ts >= ? AND start_ts < ? ORDER BY start_ts DESC', from, to);
}

export function recentTrips(limit = 60): Trip[] {
  return db().getAllSync<Trip>('SELECT * FROM trips ORDER BY start_ts DESC LIMIT ?', limit);
}

export function unclassifiedTrips(): Trip[] {
  return db().getAllSync<Trip>("SELECT * FROM trips WHERE category = 'unclassified' ORDER BY start_ts ASC");
}

export function getTrip(id: number): Trip | null {
  return db().getFirstSync<Trip>('SELECT * FROM trips WHERE id = ?', id);
}

export function updateTrip(
  id: number,
  patch: Partial<Pick<Trip, 'category' | 'purpose' | 'note' | 'start_label' | 'end_label' | 'auto'>>,
): void {
  const keys = Object.keys(patch) as (keyof typeof patch)[];
  if (keys.length === 0) return;
  const sets = keys.map((k) => `${k} = ?`).join(', ');
  const values = keys.map((k) => (patch[k] === undefined ? null : patch[k])) as (string | number | null)[];
  db().runSync(`UPDATE trips SET ${sets} WHERE id = ?`, ...values, id);
  emitTripsChanged();
}

/** Classify several trips at once (one refresh at the end). */
export function bulkUpdateTrips(ids: number[], patch: { category: Category; purpose: Purpose | null }): void {
  if (ids.length === 0) return;
  db().withTransactionSync(() => {
    for (const id of ids) {
      db().runSync('UPDATE trips SET category = ?, purpose = ?, auto = 0 WHERE id = ?', patch.category, patch.purpose, id);
    }
  });
  emitTripsChanged();
}

export function neighborTrips(t: Trip): { prev: Trip | null; next: Trip | null } {
  const prev = db().getFirstSync<Trip>('SELECT * FROM trips WHERE start_ts < ? ORDER BY start_ts DESC LIMIT 1', t.start_ts);
  const next = db().getFirstSync<Trip>('SELECT * FROM trips WHERE start_ts > ? ORDER BY start_ts ASC LIMIT 1', t.start_ts);
  return { prev, next };
}

/** Start and end of a trip without a recorded route (before 1.2.0, or typed by hand). */
function endpoints(t: Trip): PathPoint[] {
  const out: PathPoint[] = [];
  if (t.start_lat != null && t.start_lng != null) out.push([t.start_lat, t.start_lng]);
  if (t.end_lat != null && t.end_lng != null) out.push([t.end_lat, t.end_lng]);
  return out;
}

/** Merge two trips (e.g. split by a short stop). Keeps the earlier one, returns its id. */
export function mergeTrips(a: Trip, b: Trip): number {
  const [first, second] = a.start_ts <= b.start_ts ? [a, b] : [b, a];
  const category: Category = first.category !== 'unclassified' ? first.category : second.category;
  const purpose = category === 'business' ? first.purpose ?? second.purpose ?? 'job' : null;
  const note = [first.note, second.note].filter(Boolean).join(' · ') || null;
  const path = [first, second].flatMap((t) => tripPath(t.id) ?? endpoints(t));
  db().withTransactionSync(() => {
    db().runSync(
      `UPDATE trips SET end_ts = ?, end_lat = ?, end_lng = ?, end_label = ?, distance_m = ?,
        category = ?, purpose = ?, note = ?, auto = 0, source = 'merged' WHERE id = ?`,
      Math.max(first.end_ts, second.end_ts),
      second.end_lat,
      second.end_lng,
      second.end_label,
      first.distance_m + second.distance_m,
      category,
      purpose,
      note,
      first.id,
    );
    db().runSync('DELETE FROM trips WHERE id = ?', second.id);
    db().runSync('DELETE FROM trip_paths WHERE trip_id = ?', second.id);
    saveTripPath(first.id, path);
  });
  emitTripsChanged();
  return first.id;
}

export function deleteTrip(id: number): void {
  db().runSync('DELETE FROM trips WHERE id = ?', id);
  db().runSync('DELETE FROM trip_paths WHERE trip_id = ?', id);
  emitTripsChanged();
}

export function tripsMissingLabels(limit = 15): Trip[] {
  return db().getAllSync<Trip>(
    'SELECT * FROM trips WHERE start_label IS NULL OR end_label IS NULL ORDER BY start_ts DESC LIMIT ?',
    limit,
  );
}

/* ---------- named places ---------- */

export const NAMED_PLACE_RADIUS = 150; // m

function distanceM(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000;
  const toRad = (x: number) => (x * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

export function listPlaces(): NamedPlace[] {
  return db().getAllSync<NamedPlace>('SELECT * FROM places ORDER BY name COLLATE NOCASE');
}

/** Name of the closest named place within NAMED_PLACE_RADIUS, if any. */
export function placeNameAt(lat: number | null, lng: number | null): string | null {
  if (lat == null || lng == null) return null;
  let best: { name: string; d: number } | null = null;
  for (const p of listPlaces()) {
    const d = distanceM(p.lat, p.lng, lat, lng);
    if (d <= NAMED_PLACE_RADIUS && (!best || d < best.d)) best = { name: p.name, d };
  }
  return best?.name ?? null;
}

/** Save a named place and rename every trip (past ones too) that starts or ends there. */
export function addPlace(name: string, lat: number, lng: number): void {
  const d = db();
  d.runSync('INSERT INTO places (name, lat, lng, created_at) VALUES (?, ?, ?, ?)', name, lat, lng, Date.now());
  const trips = d.getAllSync<Trip>('SELECT * FROM trips WHERE start_lat IS NOT NULL OR end_lat IS NOT NULL');
  d.withTransactionSync(() => {
    for (const t of trips) {
      if (t.start_lat != null && t.start_lng != null && distanceM(lat, lng, t.start_lat, t.start_lng) <= NAMED_PLACE_RADIUS) {
        d.runSync('UPDATE trips SET start_label = ? WHERE id = ?', name, t.id);
      }
      if (t.end_lat != null && t.end_lng != null && distanceM(lat, lng, t.end_lat, t.end_lng) <= NAMED_PLACE_RADIUS) {
        d.runSync('UPDATE trips SET end_label = ? WHERE id = ?', name, t.id);
      }
    }
  });
  emitTripsChanged();
}

export function deletePlace(id: number): void {
  db().runSync('DELETE FROM places WHERE id = ?', id);
  emitTripsChanged();
}

/* ---------- corrected addresses ---------- */

export const ADDRESS_FIX_RADIUS = 60; // m

/** The driver corrected the address found here: use it for the next trips at the same spot. */
export function saveAddressFix(label: string, lat: number, lng: number): void {
  const d = db();
  for (const f of d.getAllSync<{ id: number; lat: number; lng: number }>('SELECT id, lat, lng FROM address_fixes')) {
    if (distanceM(f.lat, f.lng, lat, lng) <= ADDRESS_FIX_RADIUS / 2) d.runSync('DELETE FROM address_fixes WHERE id = ?', f.id);
  }
  d.runSync('INSERT INTO address_fixes (label, lat, lng) VALUES (?, ?, ?)', label, lat, lng);
}

export function addressFixAt(lat: number, lng: number): string | null {
  let best: { label: string; d: number } | null = null;
  for (const f of db().getAllSync<{ label: string; lat: number; lng: number }>('SELECT label, lat, lng FROM address_fixes')) {
    const d = distanceM(f.lat, f.lng, lat, lng);
    if (d <= ADDRESS_FIX_RADIUS && (!best || d < best.d)) best = { label: f.label, d };
  }
  return best?.label ?? null;
}

/* ---------- change events (UI refresh) ---------- */

const listeners = new Set<() => void>();

export function onTripsChanged(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function emitTripsChanged(): void {
  listeners.forEach((cb) => {
    try {
      cb();
    } catch {
      /* ignore listener errors */
    }
  });
}
