import * as SQLite from 'expo-sqlite';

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
  created_at: number;
}

export type NewTrip = Omit<Trip, 'id' | 'created_at'>;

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
    `);
  }
  return database;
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
      distance_m, category, purpose, note, auto, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    t.start_ts, t.end_ts, t.start_lat, t.start_lng, t.end_lat, t.end_lng, t.start_label, t.end_label,
    t.distance_m, t.category, t.purpose, t.note, t.auto, Date.now(),
  );
  return Number(r.lastInsertRowId);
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

export function deleteTrip(id: number): void {
  db().runSync('DELETE FROM trips WHERE id = ?', id);
  emitTripsChanged();
}

export function tripsMissingLabels(limit = 15): Trip[] {
  return db().getAllSync<Trip>(
    'SELECT * FROM trips WHERE start_label IS NULL OR end_label IS NULL ORDER BY start_ts DESC LIMIT ?',
    limit,
  );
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
