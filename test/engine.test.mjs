// Simulated drives through the trip engine (compiled on the fly with TypeScript's transpiler).
import ts from 'typescript';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const src = fs.readFileSync('src/tripEngine.ts', 'utf8');
const js = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 } }).outputText;
// System temp folder, so the test also runs on Windows (no /tmp there).
const out = path.join(os.tmpdir(), 'tripEngine.mjs');
fs.writeFileSync(out, js);
const E = await import(pathToFileURL(out).href);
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


// 7) Battery mode: parked 2 h, first coarse Wi-Fi point 800 m away (no speed), then precise GPS → confirmed trip
s = { active: null, last: { ...home, ts: T0, speed: null, acc: 40 } };
const coarse = { lat: home.lat, lng: home.lng + 800 / M_PER_DEG_LNG, ts: T0 + 2 * 3600e3, speed: null, acc: 90 };
r = E.runEngine(s, [coarse]);
ok(r.state.active && r.state.active.confirmed === false, 'coarse departure starts an unconfirmed candidate');
pts = drive(coarse.ts, coarse.lat, coarse.lng, 9000, 13.9);
r = E.runEngine(r.state, pts);
ok(r.state.active && r.state.active.confirmed === true, 'precise GPS confirms the drive');
r = E.finalizeIfStale(r.state, pts[pts.length - 1].ts + 3600e3);
ok(r.closed.length === 1 && Math.abs(r.closed[0].distance - 9800) < 400, `battery-mode trip ≈ 9,8 km (got ${r.closed[0]?.distance} m)`);
ok(r.closed[0].startTs < coarse.ts && r.closed[0].startTs > coarse.ts - 5 * 60e3, 'start time estimated just before the first coarse point');

// 8) Phantom trip: Wi-Fi position jumps 450 m while parked, then GPS shows the phone never moved
s = { active: null, last: { ...home, ts: T0, speed: null, acc: 40 } };
const jump = { lat: home.lat + 450 / 111320, lng: home.lng, ts: T0 + 2 * 3600e3, speed: null, acc: 120 };
const still = Array.from({ length: 30 }, (_, i) => ({ lat: home.lat + (i % 2) * 0.00003, lng: home.lng, ts: jump.ts + (i + 1) * 15000, speed: 0, acc: 9 }));
r = E.runEngine(s, [jump, ...still]);
r = E.finalizeIfStale(r.state, jump.ts + 3600e3);
ok(r.closed.length === 0, 'Wi-Fi jump while parked creates no trip');

// 9) Coarse jitter smaller than the error margin does not start anything
s = { active: null, last: { ...home, ts: T0, speed: null, acc: 200 } };
r = E.runEngine(s, [{ lat: home.lat + 320 / 111320, lng: home.lng, ts: T0 + 3600e3, speed: null, acc: 180 }]);
ok(r.state.active === null, 'jump within the combined position error is ignored');

// 10) Old saved state without the confirmed field still closes normally
r = E.finalizeIfStale({ active: { startTs: T0, startLat: home.lat, startLng: home.lng, lastTs: T0 + 600e3, lastLat: home.lat, lastLng: home.lng + 0.05, lastMovingTs: T0 + 600e3, distance: 4000 }, last: null }, T0 + 3600e3);
ok(r.closed.length === 1, 'trip saved by an older version is still kept');

// 11) Arrival with GPS still reporting every 15 s: stop seen within ~2 min, end time = arrival
s = { active: null, last: { ...home, ts: T0, speed: 0, acc: 10 } };
pts = drive(T0 + 60000, home.lat, home.lng, 8000, 13.9);
const arrive = pts[pts.length - 1];
const parked = Array.from({ length: 40 }, (_, i) => ({ lat: arrive.lat + ((i % 3) - 1) * 0.00008, lng: arrive.lng, ts: arrive.ts + (i + 1) * 15000, speed: 0, acc: 9 }));
let closedAt = null;
let st = s;
for (const p of [...pts, ...parked]) {
  const step = E.runEngine(st, [p]);
  st = step.state;
  if (step.closed.length && closedAt === null) { closedAt = p.ts; r = step; }
}
ok(closedAt !== null && closedAt - arrive.ts <= E.STOP_MS + 20000, `stop detected ${closedAt ? Math.round((closedAt - arrive.ts) / 1000) : '?'} s after arrival`);
ok(r.closed[0].endTs === arrive.ts, 'end time is the arrival, not the detection');
ok(Math.abs(r.closed[0].distance - 8000) < 300, `parked jitter not counted (got ${r.closed[0].distance} m)`);

// 12) A 100 s red light does not split the trip
s = { active: null, last: { ...home, ts: T0, speed: 0, acc: 10 } };
const leg1 = drive(T0 + 60000, home.lat, home.lng, 3000, 13.9);
const l1 = leg1[leg1.length - 1];
const light = Array.from({ length: 6 }, (_, i) => ({ lat: l1.lat, lng: l1.lng, ts: l1.ts + (i + 1) * 15000, speed: 0, acc: 8 }));
const leg2 = drive(light[light.length - 1].ts + 10000, l1.lat, l1.lng, 3000, 13.9);
r = E.runEngine(s, [...leg1, ...light, ...leg2]);
ok(r.closed.length === 0 && r.state.active, 'red light keeps one trip');
r = E.finalizeIfStale(r.state, leg2[leg2.length - 1].ts + 10 * 60e3);
ok(r.closed.length === 1 && Math.abs(r.closed[0].distance - 6000) < 300, `one 6 km trip (got ${r.closed[0]?.distance} m)`);

// 13) Tunnel: no positions for 3 min, then still driving 2 km further → same trip
s = { active: null, last: { ...home, ts: T0, speed: 0, acc: 10 } };
const t1 = drive(T0 + 60000, home.lat, home.lng, 4000, 15);
const te = t1[t1.length - 1];
const t2 = drive(te.ts + 180000, te.lat, te.lng + 2700 / M_PER_DEG_LNG, 3000, 15);
r = E.runEngine(s, [...t1, ...t2]);
ok(r.closed.length === 0 && r.state.active, 'tunnel does not end the trip');
r = E.finalizeIfStale(r.state, t2[t2.length - 1].ts + 10 * 60e3);
ok(r.closed.length === 1 && Math.abs(r.closed[0].distance - 9700) < 400, `tunnel distance kept (got ${r.closed[0]?.distance} m)`);

// 14) Underground garage: no positions for 25 min, then drive off → two trips
s = { active: null, last: { ...home, ts: T0, speed: 0, acc: 10 } };
const g1 = drive(T0 + 60000, home.lat, home.lng, 5000, 13.9);
const ge = g1[g1.length - 1];
const g2 = drive(ge.ts + 25 * 60e3, ge.lat, ge.lng, 4000, 13.9);
r = E.runEngine(s, [...g1, ...g2]);
ok(r.closed.length === 1 && r.closed[0].endTs === ge.ts, 'long silent stop ends the first trip at arrival');
ok(r.state.active !== null, 'driving off starts a new trip');

// 15) Only coarse positions while parked still end the trip
s = { active: null, last: { ...home, ts: T0, speed: 0, acc: 10 } };
const c1 = drive(T0 + 60000, home.lat, home.lng, 5000, 13.9);
const ce = c1[c1.length - 1];
const coarseParked = Array.from({ length: 24 }, (_, i) => ({ lat: ce.lat + 0.0004, lng: ce.lng, ts: ce.ts + (i + 1) * 15000, speed: null, acc: 160 }));
r = E.runEngine(s, [...c1, ...coarseParked]);
ok(r.closed.length === 1 && r.state.active === null, 'coarse positions while parked end the trip');

// 16) Sitting still 4 min (long wait) keeps one trip; 6 min ends it
s = { active: null, last: { ...home, ts: T0, speed: 0, acc: 10 } };
const w1 = drive(T0 + 60000, home.lat, home.lng, 3000, 13.9);
const we = w1[w1.length - 1];
const wait4 = Array.from({ length: 16 }, (_, i) => ({ lat: we.lat, lng: we.lng, ts: we.ts + (i + 1) * 15000, speed: 0, acc: 8 }));
const w2 = drive(wait4[wait4.length - 1].ts + 10000, we.lat, we.lng, 2000, 13.9);
r = E.runEngine(s, [...w1, ...wait4, ...w2]);
ok(r.closed.length === 0 && r.state.active, '4 min still keeps the trip going');
const w2e = w2[w2.length - 1];
const wait6 = Array.from({ length: 24 }, (_, i) => ({ lat: w2e.lat, lng: w2e.lng, ts: w2e.ts + (i + 1) * 15000, speed: 0, acc: 8 }));
r = E.runEngine(r.state, wait6);
ok(r.closed.length === 1 && r.closed[0].endTs === w2e.ts, '6 min still ends it, at the arrival time');

// 17) Manual stop: ends the trip now; a tiny one is dropped
s = { active: null, last: { ...home, ts: T0, speed: 0, acc: 10 } };
r = E.runEngine(s, drive(T0 + 60000, home.lat, home.lng, 4000, 13.9));
r = E.endTripNow(r.state);
ok(r.closed.length === 1 && r.state.active === null && Math.abs(r.closed[0].distance - 4000) < 300, 'manual stop saves the trip');
r = E.endTripNow(E.runEngine(s, drive(T0 + 60000, home.lat, home.lng, 200, 13.9)).state);
ok(r.closed.length === 0 && r.state.active === null, 'manual stop of a tiny move saves nothing');

console.log(fails ? `${fails} FAILED` : 'ALL PASSED');
process.exit(fails ? 1 : 0);
