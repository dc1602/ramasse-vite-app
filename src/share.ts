/**
 * Live map of the owners: optional position sharing through the team server (Neon Function).
 *
 * - Off by default (Loi 25, art. 8.1): each owner turns it on in Réglages and can turn it off anytime.
 * - Needs the private team code, typed once per phone. The code is never in the app or the public repo.
 * - The server keeps only the latest position of each owner, no history.
 * - Sent from the background task: about every 20 s while driving, every 5 min while parked,
 *   and right away when the owner starts or stops driving.
 */
import { getSetting, setSetting } from './db';

export const MAP_API = 'https://br-shy-breeze-aqw5czzc-positions.compute.c-8.us-east-1.aws.neon.tech';

const SEND_MOVING_MS = 18 * 1000; // GPS gives a position every 3 s while driving: this sends one about every 18 s
const SEND_PARKED_MS = 5 * 60 * 1000;
const TIMEOUT_MS = 10 * 1000;

export type TeamPosition = {
  driver: string;
  lat: number;
  lng: number;
  accuracy: number | null;
  speed: number | null;
  moving: boolean;
  ts: number;
  updated: number;
};

export type TeamResult = { ok: true; now: number; positions: TeamPosition[] } | { ok: false; reason: 'nokey' | 'wrongkey' | 'offline' };

export const normalizeKey = (k: string) => k.toUpperCase().replace(/[^A-Z0-9]/g, '');

export function teamKey(): string | null {
  return getSetting<string | null>('teamKey', null);
}

export function sharingOn(): boolean {
  return getSetting('shareOn', false) && !!teamKey() && !!getSetting<string | null>('driverId', null);
}

async function call(path: string, init: RequestInit = {}, key = teamKey()): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    return await fetch(MAP_API + path, {
      ...init,
      signal: ctrl.signal,
      headers: { 'x-team-key': key ?? '', 'content-type': 'application/json', ...(init.headers as Record<string, string>) },
    });
  } finally {
    clearTimeout(timer);
  }
}

/** Check a code typed in Réglages; saves it if the server accepts it. */
export async function saveTeamKey(input: string): Promise<'ok' | 'wrongkey' | 'offline'> {
  const key = normalizeKey(input);
  if (key.length < 12) return 'wrongkey';
  try {
    const res = await call('/positions', {}, key);
    if (res.status === 401) return 'wrongkey';
    if (!res.ok) return 'offline';
    setSetting('teamKey', key);
    return 'ok';
  } catch {
    return 'offline';
  }
}

export async function fetchTeam(): Promise<TeamResult> {
  if (!teamKey()) return { ok: false, reason: 'nokey' };
  try {
    const res = await call('/positions');
    if (res.status === 401) return { ok: false, reason: 'wrongkey' };
    if (!res.ok) return { ok: false, reason: 'offline' };
    const body = (await res.json()) as { now: number; positions: TeamPosition[] };
    return { ok: true, now: body.now, positions: body.positions ?? [] };
  } catch {
    return { ok: false, reason: 'offline' };
  }
}

type Fix = { lat: number; lng: number; acc: number | null; speed: number | null; ts: number };

/** Called by the background task with the newest position. Throttled; never throws. */
export async function sharePosition(fix: Fix, moving: boolean, force = false): Promise<void> {
  if (!sharingOn()) return;
  const driver = getSetting<string | null>('driverId', null);
  const last = getSetting<{ ts: number; moving: boolean } | null>('shareLast', null);
  const now = Date.now();
  const wait = moving ? SEND_MOVING_MS : SEND_PARKED_MS;
  if (!force && last && last.moving === moving && now - last.ts < wait) return;
  try {
    const res = await call(`/positions/${driver}`, {
      method: 'PUT',
      body: JSON.stringify({
        lat: fix.lat,
        lng: fix.lng,
        accuracy: fix.acc != null && fix.acc >= 0 ? fix.acc : null,
        speed: fix.speed != null && fix.speed >= 0 ? fix.speed : null,
        moving,
        ts: Math.min(fix.ts, now),
      }),
    });
    if (res.ok) setSetting('shareLast', { ts: now, moving });
  } catch {
    /* offline: try again with the next position */
  }
}

/** Turn sharing on or off. Off removes this owner from the map right away. */
export async function setSharing(on: boolean): Promise<void> {
  setSetting('shareOn', on);
  setSetting('shareLast', null);
  if (on) return;
  const driver = getSetting<string | null>('driverId', null);
  if (!driver || !teamKey()) return;
  try {
    await call(`/positions/${driver}`, { method: 'DELETE' });
  } catch {
    /* offline: the position will expire on its own */
  }
}

/** Forget the team code (and stop sharing). */
export async function clearTeamKey(): Promise<void> {
  await setSharing(false);
  setSetting('teamKey', null);
}
