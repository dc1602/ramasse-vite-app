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

// Metres between a position and a closed trip's start/end.
const metres = (lat1, lng1, lat2, lng2) => Math.round(E.haversine(lat1, lng1, lat2, lng2));
const noise = (i) => ((i * 7) % 5 - 2) * 0.00003; // ± 7 m, repeatable

// 18) App closed and the phone stays on coarse positions (one per minute, ± 120–180 m): the drive is still saved.
//     This is how a whole trip was lost on 2026-12-15.
for (const acc of [60, 120, 180]) {
  s = { active: null, last: { ...home, ts: T0, speed: 0, acc: 20 } };
  const coarseDrive = Array.from({ length: 12 }, (_, i) => ({ lat: home.lat, lng: home.lng + ((i + 1) * 667) / M_PER_DEG_LNG, ts: T0 + 3600e3 + (i + 1) * 60e3, speed: null, acc }));
  r = E.runEngine(s, coarseDrive);
  r = E.finalizeIfStale(r.state, T0 + 3 * 3600e3);
  ok(r.closed.length === 1 && Math.abs(r.closed[0].distance - 8000) < 400, `coarse-only drive (± ${acc} m) is saved (got ${r.closed[0]?.distance} m)`);
}

// 19) A larger Wi-Fi jump (700 m) with precise GPS showing the phone at home: no phantom trip
s = { active: null, last: { ...home, ts: T0, speed: null, acc: 40 } };
const jump2 = { lat: home.lat + 700 / 111320, lng: home.lng, ts: T0 + 2 * 3600e3, speed: null, acc: 120 };
const still2 = Array.from({ length: 40 }, (_, i) => ({ lat: home.lat + noise(i), lng: home.lng, ts: jump2.ts + (i + 1) * 15000, speed: 0, acc: 9 }));
r = E.runEngine(s, [jump2, ...still2]);
r = E.finalizeIfStale(r.state, jump2.ts + 3600e3);
ok(r.closed.length === 0 && r.state.active === null, '700 m Wi-Fi jump creates no phantom trip');
// Same with coarse positions only: jump away, then back
r = E.runEngine(s, [jump2, ...Array.from({ length: 10 }, (_, i) => ({ ...home, ts: jump2.ts + (i + 1) * 60e3, speed: null, acc: 120 }))]);
r = E.finalizeIfStale(r.state, jump2.ts + 3600e3);
ok(r.closed.length === 0, 'coarse jump and return creates no phantom trip');

// 20) At the client the owner walks around the truck for 40 min (phone in pocket): the trip ends at the truck
s = { active: null, last: { ...home, ts: T0, speed: 0, acc: 10 } };
const j1 = drive(T0 + 60000, home.lat, home.lng, 6000, 13.9);
const truck = j1[j1.length - 1];
const stopFixes = Array.from({ length: 3 }, (_, i) => ({ lat: truck.lat + noise(i), lng: truck.lng + noise(i + 2), ts: truck.ts + (i + 1) * 10000, speed: 0, acc: 8 }));
const walk = Array.from({ length: 230 }, (_, i) => ({ lat: truck.lat + (70 * Math.sin(i / 5)) / 111320, lng: truck.lng + (70 * (1 - Math.cos(i / 5))) / 2 / M_PER_DEG_LNG, ts: truck.ts + 30000 + (i + 1) * 10000, speed: 1.6, acc: 10 }));
r = E.runEngine(s, [...j1, ...stopFixes, ...walk]);
ok(r.closed.length === 1 && r.state.active === null, 'walking around the truck does not keep the trip open');
ok(r.closed[0]?.endTs === truck.ts && Math.abs(r.closed[0].distance - 6000) < 300, `arrival time and distance are the truck's (got ${r.closed[0]?.distance} m)`);
ok(metres(r.closed[0].endLat, r.closed[0].endLng, truck.lat, truck.lng) <= 15, `arrival address within 15 m of the truck (got ${metres(r.closed[0].endLat, r.closed[0].endLng, truck.lat, truck.lng)} m)`);

// 21) The next trip starts where the truck was, even after coarse idle positions and a slow exit
let back = r.state;
const lastWalk = walk[walk.length - 1].ts;
back = E.runEngine(back, [{ lat: truck.lat + 0.0008, lng: truck.lng, ts: lastWalk + 600e3, speed: null, acc: 180 }]).state;
const exit0 = lastWalk + 900e3;
const slowExit = Array.from({ length: 6 }, (_, i) => ({ lat: truck.lat, lng: truck.lng + ((i + 1) * 25) / M_PER_DEG_LNG, ts: exit0 + i * 10000, speed: 2.5, acc: 8 }));
const j2 = drive(exit0 + 60000, truck.lat, truck.lng + 150 / M_PER_DEG_LNG, 5000, 13.9, 10);
r = E.runEngine(back, [...slowExit, ...j2]);
r = E.finalizeIfStale(r.state, j2[j2.length - 1].ts + 3600e3);
ok(r.closed.length === 1 && metres(r.closed[0].startLat, r.closed[0].startLng, truck.lat, truck.lng) <= 15, `departure address within 15 m of the truck (got ${r.closed[0] ? metres(r.closed[0].startLat, r.closed[0].startLng, truck.lat, truck.lng) : '?'} m)`);
ok(Math.abs(r.closed[0]?.distance - 5150) < 250, `slow exit counted once (got ${r.closed[0]?.distance} m)`);

// 22) The vehicle stops 35 m after the last moving fix: the arrival is the parked spot, not the last moving fix
s = { active: null, last: { ...home, ts: T0, speed: 0, acc: 10 } };
const k1 = drive(T0 + 60000, home.lat, home.lng, 4000, 13.9);
const ke = k1[k1.length - 1];
const spot = { lat: ke.lat, lng: ke.lng + 35 / M_PER_DEG_LNG };
r = E.runEngine(s, [...k1, ...Array.from({ length: 35 }, (_, i) => ({ lat: spot.lat + noise(i), lng: spot.lng + noise(i + 3), ts: ke.ts + (i + 1) * 10000, speed: 0, acc: 8 }))]);
ok(r.closed.length === 1 && metres(r.closed[0].endLat, r.closed[0].endLng, spot.lat, spot.lng) <= 10, `arrival is the parked spot (got ${r.closed[0] ? metres(r.closed[0].endLat, r.closed[0].endLng, spot.lat, spot.lng) : '?'} m away)`);

// 23) The route is kept for the map: from start to end, along the way, and bounded
const route = r.closed[0].path;
ok(route.length > 15 && metres(route[0][0], route[0][1], home.lat, home.lng) < 5 && metres(route[route.length - 1][0], route[route.length - 1][1], r.closed[0].endLat, r.closed[0].endLng) < 5, `route recorded (${route.length} points)`);
s = { active: null, last: { ...home, ts: T0, speed: 0, acc: 10 } };
const long = drive(T0 + 60000, home.lat, home.lng, 900000, 28, 10);
r = E.runEngine(s, long);
r = E.finalizeIfStale(r.state, long[long.length - 1].ts + 3600e3);
ok(r.closed.length === 1 && r.closed[0].path.length <= E.PATH_MAX_POINTS + 1, `very long route stays bounded (${r.closed[0].path.length} points)`);

// 24) Asking for precise GPS when a parked phone seems to have left
const parkedState = { active: null, last: { ...home, ts: T0, speed: 0, acc: 10 }, anchor: { ...home, ts: T0, speed: 0, acc: 10 } };
const at = (m, acc) => ({ lat: home.lat, lng: home.lng + m / M_PER_DEG_LNG, ts: T0 + 3600e3, speed: null, acc });
const t24 = T0 + 3600e3;
ok(E.nextProbe(parkedState, null, at(60, 40), t24) === null, 'no GPS check when still near the truck');
ok(E.nextProbe(parkedState, null, at(700, 900), t24) === null, 'no GPS check when the move is within the error');
const probe = E.nextProbe(parkedState, null, at(650, 400), t24);
ok(probe && probe.until === t24 + E.PROBE_MS, 'very coarse position away from the truck asks for precise GPS');
ok(E.nextProbe(parkedState, probe, at(650, 100), probe.until + 60e3) === probe, 'no new check right after one that found nothing');
ok(E.nextProbe(parkedState, probe, at(1400, 100), probe.until + 60e3) !== probe, 'new check if the phone is clearly elsewhere');
// 25) Trip mode gives a fix every 3 s. Repeatable GPS noise (about ± 4 m) on a drive described as [seconds, m/s] legs.
let seed = 1;
const rnd = () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296;
const gps = () => Math.sqrt(-2 * Math.log(rnd() + 1e-9)) * Math.cos(2 * Math.PI * rnd()) * 4;
function fixes3s(legs, { noSpeed = false, badSpeed = 0 } = {}) {
  const res = [];
  let x = 0;
  let t = 0;
  for (const [sec, v] of legs) {
    for (let k = 0; k < sec; k++) {
      x += v;
      t++;
      if (t % 3 === 0) res.push({ lat: home.lat + gps() / 111320, lng: home.lng + (x + gps()) / M_PER_DEG_LNG, ts: T0 + 600e3 + t * 1000, speed: noSpeed ? null : v === 0 && rnd() < badSpeed ? 4.5 : v, acc: 8 });
    }
  }
  return { pts: res, metres: x };
}
// One batch per fix, like the phone.
function live(points) {
  let st = { active: null, last: { ...home, ts: T0, speed: 0, acc: 10 } };
  const closed = [];
  for (const p of points) { const step = E.runEngine(st, [p]); st = step.state; closed.push(...step.closed); }
  return { closed, state: st };
}
let d3 = fixes3s([[60, 13.9], [1200, 2.2], [60, 13.9], [600, 0]]);
r = live(d3.pts);
ok(r.closed.length === 1 && Math.abs(r.closed[0].distance / d3.metres - 1) < 0.05, `20 min of slow traffic: GPS noise not counted as distance (got ${r.closed[0]?.distance} m for ${Math.round(d3.metres)} m)`);
d3 = fixes3s([[600, 12.5], [600, 0]], { noSpeed: true });
r = live(d3.pts);
ok(r.closed.length === 1 && Math.abs(r.closed[0].distance / d3.metres - 1) < 0.05, `phone without GPS speed: trip saved (got ${r.closed[0]?.distance} m for ${Math.round(d3.metres)} m)`);
d3 = fixes3s([[600, 13.9], [900, 0]], { badSpeed: 0.05 });
r = live(d3.pts);
ok(r.closed.length === 1 && r.state.active === null && r.closed[0].endTs - (T0 + 1200e3) < 10e3, 'wrong speeds while parked do not keep the trip open');

// 26) Parked, precise GPS jumps 600 m away for 2 min then comes back: no phantom trip
const bounce = Array.from({ length: 200 }, (_, i) => ({ lat: home.lat + (i >= 40 && i < 80 ? 600 / 111320 : 0) + gps() / 111320, lng: home.lng + gps() / M_PER_DEG_LNG, ts: T0 + 60e3 + i * 3000, speed: i % 2 ? null : 0, acc: 30 }));
r = live(bounce);
r = { closed: [...r.closed, ...E.finalizeIfStale(r.state, T0 + 3600e3).closed] };
ok(r.closed.length === 0, 'GPS jump and return while parked creates no phantom trip');

// 27) The route drawn on the map follows street corners (blocks of 200 m at 40 km/h)
const corner = (m) => { const leg = Math.floor(m / 200); const rest = m - leg * 200; const e = Math.ceil(leg / 2) * 200; const n = Math.floor(leg / 2) * 200; return leg % 2 ? [e, n + rest] : [e + rest, n]; };
const blocks = Array.from({ length: 120 }, (_, i) => { const [e, n] = corner((i + 1) * 3 * 11.1); return { lat: home.lat + n / 111320, lng: home.lng + e / M_PER_DEG_LNG, ts: T0 + 600e3 + (i + 1) * 3000, speed: 11.1, acc: 8 }; });
r = E.endTripNow(live(blocks).state);
const toXY = ([lat, lng]) => [(lng - home.lng) * M_PER_DEG_LNG, (lat - home.lat) * 111320];
const line = r.closed[0].path.map(toXY);
const toLine = ([x, y]) => Math.min(...line.slice(1).map(([bx, by], i) => { const [ax, ay] = line[i]; const l2 = (bx - ax) ** 2 + (by - ay) ** 2 || 1; const k = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / l2)); return Math.hypot(x - ax - k * (bx - ax), y - ay - k * (by - ay)); }));
let worst = 0;
for (let m = 400; m < 3600; m += 5) worst = Math.max(worst, toLine(corner(m)));
ok(worst <= 15, `route stays within 15 m of the streets (worst ${Math.round(worst)} m)`);
// 28) The GPS check stops as soon as precise GPS shows the truck is still there, and can start again a minute later
const gpsAt = (m, speed) => ({ ...at(m, 8), speed });
const ended = E.nextProbe(parkedState, probe, gpsAt(15, 0), t24 + 8e3);
ok(ended.until === t24 + 8e3, 'GPS check ends early when the truck has not moved');
ok(E.nextProbe(parkedState, probe, gpsAt(40, 5), t24 + 8e3) === probe, 'GPS check goes on when the truck is pulling away');
ok(E.nextProbe(parkedState, probe, at(650, 400), t24 + 8e3) === probe, 'GPS check goes on until precise GPS comes');
ok(E.nextProbe(parkedState, ended, at(200, 60), t24 + 30e3) === ended, 'no new check within a minute');
ok(E.nextProbe(parkedState, ended, at(200, 60), t24 + 70e3) !== ended, 'a real departure is checked again after a minute');
// 29) Every trip that is not saved says why, for the tracking log (a missed trip must be explainable)
s = { active: null, last: { ...home, ts: T0, speed: 0, acc: 10 } };
r = E.endTripNow(E.runEngine(s, drive(T0 + 60000, home.lat, home.lng, 200, 13.9)).state);
ok(r.dropped.length === 1 && r.dropped[0].reason === 'short', 'too short a trip is reported as short');
s = { active: null, last: { ...home, ts: T0, speed: null, acc: 40 } };
r = E.runEngine(s, [jump2, ...still2]);
ok(r.dropped.length === 1 && r.dropped[0].reason === 'phantom', 'Wi-Fi jump disproved by GPS is reported as phantom');
r = E.runEngine(s, [jump2]);
r = E.finalizeIfStale(r.state, jump2.ts + 3600e3);
ok(r.dropped.length === 1 && r.dropped[0].reason === 'unconfirmed', 'candidate never confirmed is reported as unconfirmed');
r = live(d3.pts);
ok(r.closed.length === 1, 'a saved trip is not reported as dropped');
console.log(fails ? `${fails} FAILED` : 'ALL PASSED');
process.exit(fails ? 1 : 0);
