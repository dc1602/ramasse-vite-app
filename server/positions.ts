/**
 * Neon Function "positions": live map of the Ramasse Vite owners.
 *
 *   GET    /positions          → latest position of each owner who shares
 *   PUT    /positions/:driver  → replace that owner's latest position
 *   DELETE /positions/:driver  → remove it (sharing paused or turned off)
 *
 * Every request must carry the private team code in the "x-team-key" header
 * (secret TEAM_KEY, set at deploy, never in this public repo).
 * Only the latest position per owner is kept: no history. Rows unused for 7 days are deleted.
 */
import { timingSafeEqual } from 'node:crypto';

const DRIVERS = new Set(['mickael', 'justin', 'pavel', 'daniel']);
const STALE_DAYS = 7;

/** Minimal client for Neon's HTTP SQL endpoint (what @neondatabase/serverless calls). Values come back as text. */
async function query(text: string, params: (string | null)[] = []): Promise<(string | null)[][]> {
  const conn = process.env.DATABASE_URL!;
  const host = new URL(conn).hostname.replace(/^[^.]+\./, 'api.');
  const res = await fetch(`https://${host}/sql`, {
    method: 'POST',
    headers: {
      'Neon-Connection-String': conn,
      'Neon-Raw-Text-Output': 'true',
      'Neon-Array-Mode': 'true',
      'content-type': 'application/json',
    },
    body: JSON.stringify({ query: text, params }),
  });
  if (!res.ok) throw new Error(`database ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const body = (await res.json()) as { rows?: (string | null)[][] };
  return body.rows ?? [];
}

const normalize = (k: string) => k.toUpperCase().replace(/[^A-Z0-9]/g, '');

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  });
}

function authorized(req: Request): boolean {
  const expected = normalize(process.env.TEAM_KEY ?? '');
  const given = normalize(req.headers.get('x-team-key') ?? '');
  if (expected.length < 12 || given.length !== expected.length) return false;
  return timingSafeEqual(Buffer.from(given), Buffer.from(expected));
}

const num = (v: unknown, min: number, max: number): number | null =>
  typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? v : null;
const str = (v: number | null) => (v == null ? null : String(v));
const toNum = (v: string | null) => (v == null ? null : Number(v));

async function route(req: Request): Promise<Response> {
  const path = new URL(req.url).pathname.replace(/\/+$/, '');

  if (req.method === 'GET' && path === '/positions') {
    await query('DELETE FROM positions WHERE updated_at < now() - make_interval(days => $1::int)', [String(STALE_DAYS)]);
    const rows = await query(
      `SELECT driver_id, lat, lng, accuracy, speed, moving::int,
              (extract(epoch FROM fix_at) * 1000)::bigint, (extract(epoch FROM updated_at) * 1000)::bigint
       FROM positions ORDER BY driver_id`,
    );
    const positions = rows.map((r) => ({
      driver: r[0],
      lat: toNum(r[1]),
      lng: toNum(r[2]),
      accuracy: toNum(r[3]),
      speed: toNum(r[4]),
      moving: r[5] === '1',
      ts: toNum(r[6]),
      updated: toNum(r[7]),
    }));
    return json({ now: Date.now(), positions });
  }

  const m = path.match(/^\/positions\/([a-z]+)$/);
  if (!m || !DRIVERS.has(m[1])) return json({ error: 'not found' }, 404);
  const driver = m[1];

  if (req.method === 'DELETE') {
    await query('DELETE FROM positions WHERE driver_id = $1', [driver]);
    return json({ ok: true });
  }

  if (req.method === 'PUT') {
    const b = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    const lat = num(b?.lat, -90, 90);
    const lng = num(b?.lng, -180, 180);
    const fix = num(b?.ts, Date.now() - 86400e3, Date.now() + 120e3);
    if (lat == null || lng == null || fix == null) return json({ error: 'bad position' }, 400);
    const accuracy = num(b?.accuracy, 0, 100000);
    const speed = num(b?.speed, 0, 200);
    const moving = b?.moving === true;
    // Never let an older position (sent late) overwrite a newer one.
    await query(
      `INSERT INTO positions (driver_id, lat, lng, accuracy, speed, moving, fix_at, updated_at)
       VALUES ($1, $2::float8, $3::float8, $4::real, $5::real, $6::boolean, $7::timestamptz, now())
       ON CONFLICT (driver_id) DO UPDATE SET
         lat = EXCLUDED.lat, lng = EXCLUDED.lng, accuracy = EXCLUDED.accuracy, speed = EXCLUDED.speed,
         moving = EXCLUDED.moving, fix_at = EXCLUDED.fix_at, updated_at = now()
       WHERE positions.fix_at <= EXCLUDED.fix_at`,
      [driver, String(lat), String(lng), str(accuracy), str(speed), String(moving), new Date(fix).toISOString()],
    );
    return json({ ok: true });
  }

  return json({ error: 'method not allowed' }, 405);
}

async function handler(req: Request): Promise<Response> {
  if (!authorized(req)) return json({ error: 'unauthorized' }, 401);
  try {
    return await route(req);
  } catch (e) {
    console.error(e);
    return json({ error: 'server error' }, 500);
  }
}

export default { fetch: handler };
