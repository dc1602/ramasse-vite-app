// Simulated drives through the trip engine (compiled on the fly with TypeScript's transpiler).
import ts from 'typescript';
import fs from 'node:fs';
const src = fs.readFileSync('src/tripEngine.ts', 'utf8');
const js = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 } }).outputText;
fs.writeFileSync('/tmp/tripEngine.mjs', js);
const E = await import('/tmp/tripEngine.mjs');
let fails = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };

// Helpers: move east along a line at given speed, one point every 15 s.
const M_PER_DEG_LNG = 111320 * Math.cos(45.53 * Math.PI / 180);
function drive(startTs, lat, lng, metres, speed, step = 15) {
  const pts = []; const n = Math.ceil(metres / (speed * step));
  for (let i = 1; i <= n; i++) pts.push({ lat, lng: lng + (speed * step * i) / M_PER_DEG_LNG, ts: startTs + i * step * 1000, speed, acc: 8 });
  return pts;
}
const T0 = Date.UTC(2026, 11, 14, 12, 0, 0);
const home = { lat: 45.53, lng: -73.35 };

// 1) Parked, then a 12 km drive at 50 km/h, then parked (updates stop). Next morning a new drive.
let s = { active: null, last: { ...home, ts: T0, speed: 0, acc: 10 } };
let pts = drive(T0 + 600000, home.lat, home.lng, 12000, 13.9);
let r = E.runEngine(s, pts);
ok(r.closed.length === 0 && r.state.active, 'trip in progress while driving');
const lastPt = pts[pts.length - 1];
// next point arrives 9 hours later when moving again
const next = drive(lastPt.ts + 9 * 3600e3, lastPt.lat, lastPt.lng, 3000, 13.9);
r = E.runEngine(r.state, next);
ok(r.closed.length === 1, 'first trip closed when movement resumes after a long gap');
ok(Math.abs(r.closed[0].distance - 12000) < 400, `distance ≈ 12 km (got ${r.closed[0].distance} m)`);
ok(r.closed[0].startTs >= T0 && r.closed[0].startTs <= T0 + 660000, 'trip start time near departure, not hours earlier');
ok(r.state.active !== null, 'second trip started');

// 2) finalizeIfStale closes a trip when the app opens long after parking
const f = E.finalizeIfStale(r.state, next[next.length - 1].ts + 10 * 60e3);
ok(f.closed.length === 1 && f.state.active === null, 'stale trip finalized on app open');
ok(Math.abs(f.closed[0].distance - 3000) < 300, `second trip ≈ 3 km (got ${f.closed[0].distance} m)`);

// 3) Walking around (1.2 m/s) never starts a trip
s = { active: null, last: { ...home, ts: T0, speed: 0, acc: 10 } };
r = E.runEngine(s, drive(T0 + 60000, home.lat, home.lng, 800, 1.2));
ok(r.state.active === null && r.closed.length === 0, 'walking does not create a trip');

// 4) Stop at a client 20 min with jittery points (speed 0) closes the trip
s = { active: null, last: { ...home, ts: T0, speed: 0, acc: 10 } };
pts = drive(T0 + 60000, home.lat, home.lng, 6000, 12);
const end = pts[pts.length - 1];
const idle = Array.from({ length: 80 }, (_, i) => ({ lat: end.lat + (i % 2) * 0.00002, lng: end.lng, ts: end.ts + (i + 1) * 15000, speed: 0, acc: 12 }));
r = E.runEngine(s, [...pts, ...idle]);
ok(r.closed.length === 1 && r.state.active === null, 'stop with jitter closes the trip');
ok(Math.abs(r.closed[0].distance - 6000) < 300, `jitter not counted as distance (got ${r.closed[0].distance} m)`);

// 5) GPS jump and inaccurate fixes are ignored
s = { active: null, last: { ...home, ts: T0, speed: 0, acc: 10 } };
pts = drive(T0 + 60000, home.lat, home.lng, 5000, 14);
pts.splice(10, 0, { lat: home.lat + 0.5, lng: home.lng, ts: pts[9].ts + 5000, speed: 14, acc: 8 }); // 55 km jump
pts.splice(20, 0, { lat: home.lat + 0.01, lng: pts[19].lng, ts: pts[19].ts + 5000, speed: 14, acc: 300 }); // bad accuracy
r = E.finalizeIfStale(E.runEngine(s, pts).state, pts[pts.length - 1].ts + 3600e3);
ok(r.closed.length === 1 && Math.abs(r.closed[0].distance - 5000) < 300, `jumps ignored (got ${r.closed[0]?.distance} m)`);

// 6) Tiny move (parking lot, 300 m) is discarded
s = { active: null, last: { ...home, ts: T0, speed: 0, acc: 10 } };
r = E.runEngine(s, drive(T0 + 60000, home.lat, home.lng, 350, 6));
r = E.finalizeIfStale(r.state, T0 + 3600e3);
ok(r.closed.length === 0, 'very short move discarded');

console.log(fails ? `${fails} FAILED` : 'ALL PASSED');
process.exit(fails ? 1 : 0);
