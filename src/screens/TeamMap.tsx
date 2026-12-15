import { Feather } from '@expo/vector-icons';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Pressable, ScrollView, Text, View } from 'react-native';
import type { WebViewMessageEvent } from 'react-native-webview';
import { getSetting } from '../db';
import { time } from '../format';
import { MapHandle, MapWebView } from '../RouteMap';
import { fetchTeam, sharingOn, TeamPosition, TeamResult, teamKey } from '../share';
import { C, DRIVERS, F } from '../theme';
import { shareNow } from '../tracking';
import { BlackHeader, Btn, Card, H1, s } from '../ui';
import { askToShare, TeamSharingCard } from './TeamSharing';
import type { Nav } from './types';

const REFRESH_MS = 5 * 1000;

const FRESH_MS = 3 * 60 * 1000; // newer than this = "live"
const STALE_MS = 2 * 60 * 60 * 1000; // older than this = greyed out

type Member = { id: string; name: string; me: boolean; pos: TeamPosition | null };
type Look = 'moving' | 'parked' | 'stale' | 'off';

function lookOf(m: Member, now: number): Look {
  if (!m.pos) return 'off';
  const age = now - m.pos.ts;
  if (age > STALE_MS) return 'stale';
  return m.pos.moving && age < FRESH_MS ? 'moving' : 'parked';
}

function ago(ts: number, now: number): string {
  const min = Math.round((now - ts) / 60000);
  if (min < 1) return 'à l’instant';
  if (min < 60) return `il y a ${min} min`;
  const d = new Date(ts);
  const today = new Date(now);
  if (d.toDateString() === today.toDateString()) return `à ${time(ts)}`;
  const y = new Date(now - 86400000);
  if (d.toDateString() === y.toDateString()) return `hier, ${time(ts)}`;
  return d.toLocaleDateString('fr-CA', { day: 'numeric', month: 'short' });
}

function statusText(m: Member, now: number): string {
  const look = lookOf(m, now);
  if (look === 'off' || !m.pos) return 'Ne partage pas sa position';
  if (look === 'moving') {
    const kmh = m.pos.speed != null ? Math.round(m.pos.speed * 3.6) : null;
    return kmh != null && kmh >= 5 ? `En route · ${kmh} km/h` : 'En route';
  }
  if (look === 'stale') return `Dernière position ${ago(m.pos.ts, now)}`;
  return `Arrêté · ${ago(m.pos.ts, now)}`;
}

const DOT: Record<Look, { bg: string; fg: string }> = {
  moving: { bg: C.orange, fg: C.black },
  parked: { bg: C.black, fg: C.white },
  stale: { bg: '#9A948C', fg: C.white },
  off: { bg: '#E7E2D9', fg: '#8A8580' },
};

/** The map page inside the WebView: MapLibre + OpenFreeMap (no key). Positions are pushed in with setPositions(). */
const MAP_HTML = `<!doctype html><html><head>
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
<link href="https://cdn.jsdelivr.net/npm/maplibre-gl@5.24.2/dist/maplibre-gl.css" rel="stylesheet">
<script src="https://cdn.jsdelivr.net/npm/maplibre-gl@5.24.2/dist/maplibre-gl.js"></script>
<style>
html,body,#map{margin:0;height:100%;background:#E9E6E0;font-family:sans-serif}
.pin{display:flex;flex-direction:column;align-items:center;cursor:pointer}
.dot{width:34px;height:34px;border-radius:50%;border:3px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,.35);display:flex;align-items:center;justify-content:center;font:800 16px sans-serif}
.name{margin-top:3px;background:#141414;color:#fff;font:600 11px sans-serif;padding:2px 7px;border-radius:7px;white-space:nowrap}
.me .name{background:#F97316;color:#141414}
</style></head><body><div id="map"></div><script>
var post=function(m){window.ReactNativeWebView&&window.ReactNativeWebView.postMessage(m)};
if(!window.maplibregl){post('error');}else{
var map=new maplibregl.Map({container:'map',style:'https://tiles.openfreemap.org/styles/positron',center:[-73.40,45.53],zoom:9.5,attributionControl:{compact:true}});
var markers={},fitted=false;
function fit(list){if(!list.length)return;var b=new maplibregl.LngLatBounds();list.forEach(function(p){b.extend([p.lng,p.lat])});
 if(list.length===1){map.jumpTo({center:[list[0].lng,list[0].lat],zoom:13})}else{map.fitBounds(b,{padding:70,maxZoom:14,duration:0})}}
// Slide to the new position (short moves only), so a driving owner moves smoothly on the map.
function glide(m,p){var a=m.getLngLat(),dx=p.lng-a.lng,dy=p.lat-a.lat;if(m.raf)cancelAnimationFrame(m.raf);
 if(!dx&&!dy)return;if(Math.abs(dx)+Math.abs(dy)>0.05){m.setLngLat([p.lng,p.lat]);return}
 var t0=performance.now();(function step(t){var k=Math.min(1,Math.max(0,(t-t0)/1500));m.setLngLat([a.lng+dx*k,a.lat+dy*k]);if(k<1)m.raf=requestAnimationFrame(step)})(t0);}
window.setPositions=function(list){var seen={};list.forEach(function(p){seen[p.id]=1;var m=markers[p.id];
  if(!m){var el=document.createElement('div');el.className='pin'+(p.me?' me':'');el.innerHTML='<div class="dot"></div><div class="name"></div>';
   el.onclick=function(){post('tap:'+p.id)};m=new maplibregl.Marker({element:el,anchor:'top',offset:[0,-17]}).setLngLat([p.lng,p.lat]).addTo(map);markers[p.id]=m;}
  var e=m.getElement();var d=e.firstChild;d.style.background=p.bg;d.style.color=p.fg;d.textContent=p.initial;e.lastChild.textContent=p.label;
  glide(m,p);});
 Object.keys(markers).forEach(function(id){if(!seen[id]){markers[id].remove();delete markers[id]}});
 if(!fitted&&list.length){fit(list);fitted=true}};
window.fitAll=function(list){fit(list)};
window.focusOn=function(id){var m=markers[id];if(m)map.flyTo({center:m.getLngLat(),zoom:14,duration:600})};
map.on('load',function(){post('ready')});
map.on('error',function(){post('tiles')});}
</script></body></html>`;

export function TeamMapScreen({ goTab }: Nav) {
  const web = useRef<MapHandle>(null);
  const busy = useRef(false);
  const [ready, setReady] = useState(false);
  const [mapError, setMapError] = useState(false);
  const [data, setData] = useState<TeamResult | null>(null);
  const [now, setNow] = useState(Date.now());
  const [hasKey, setHasKey] = useState(!!teamKey());
  const [sharing, setSharingState] = useState(sharingOn());
  const me = getSetting<string | null>('driverId', null);

  const refresh = useCallback(async () => {
    setHasKey(!!teamKey());
    setSharingState(sharingOn());
    if (!teamKey() || busy.current) return;
    busy.current = true;
    try {
      const r = await fetchTeam();
      setNow(Date.now());
      setData(r);
    } finally {
      busy.current = false;
    }
  }, []);

  // Poll while this tab is open and the app is in front.
  useEffect(() => {
    if (sharingOn()) shareNow(false);
    refresh();
    const id = setInterval(() => AppState.currentState === 'active' && refresh(), REFRESH_MS);
    const sub = AppState.addEventListener('change', (st) => st === 'active' && refresh());
    return () => {
      clearInterval(id);
      sub.remove();
    };
  }, [refresh]);

  const positions = data && data.ok ? data.positions : [];
  const members: Member[] = DRIVERS.map((d) => ({
    id: d.id,
    name: d.name,
    me: d.id === me,
    pos: positions.find((p) => p.driver === d.id) ?? null,
  }));
  const onMap = members.filter((m) => m.pos);
  const pins = onMap.map((m) => {
    const look = lookOf(m, now);
    return {
      id: m.id,
      lat: m.pos!.lat,
      lng: m.pos!.lng,
      me: m.me,
      initial: m.name.charAt(0),
      label: m.me ? `${m.name} (vous)` : m.name,
      bg: DOT[look].bg,
      fg: DOT[look].fg,
    };
  });
  const pinsJson = JSON.stringify(pins);

  useEffect(() => {
    if (ready) web.current?.injectJavaScript(`window.setPositions(${pinsJson});true;`);
  }, [ready, pinsJson]);

  const onMessage = (e: WebViewMessageEvent) => {
    const msg = e.nativeEvent.data;
    if (msg === 'ready') setReady(true);
    else if (msg === 'error') setMapError(true);
    else if (msg.startsWith('tap:')) web.current?.injectJavaScript(`window.focusOn(${JSON.stringify(msg.slice(4))});true;`);
  };

  const focus = (id: string) => web.current?.injectJavaScript(`window.focusOn(${JSON.stringify(id)});true;`);
  const fitAll = () => web.current?.injectJavaScript(`window.fitAll(${pinsJson});true;`);

  const header = (
    <BlackHeader>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end' }}>
        <H1>Carte</H1>
        {hasKey ? (
          <Text style={{ fontFamily: F.semibold, fontSize: 13, color: C.onDark, marginBottom: 4 }}>
            {!data ? 'Chargement…' : data.ok ? `À jour · ${time(now)}` : data.reason === 'wrongkey' ? 'Code refusé' : 'Hors ligne'}
          </Text>
        ) : null}
      </View>
    </BlackHeader>
  );

  if (!hasKey) {
    return (
      <View style={{ flex: 1, backgroundColor: C.ground }}>
        {header}
        <ScrollView contentContainerStyle={{ padding: 16, gap: 12 }} keyboardShouldPersistTaps="handled">
          <Card style={{ padding: 16, gap: 8 }}>
            <Feather name="map" size={26} color={C.orange} />
            <Text style={{ fontFamily: F.cond800, fontSize: 20, textTransform: 'uppercase' }}>Voir les associés en direct</Text>
            <Text style={[s.small, { fontSize: 14 }]}>
              Entrez le code d’équipe pour voir la carte. Chaque associé choisit ensuite s’il partage sa position.
            </Text>
          </Card>
          <TeamSharingCard onChange={refresh} />
        </ScrollView>
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: C.ground }}>
      {header}
      <View style={{ flex: 1 }}>
        <MapWebView
          ref={web}
          source={{ html: MAP_HTML, baseUrl: 'https://ramassevite.com/' }}
          originWhitelist={['*']}
          onMessage={onMessage}
          javaScriptEnabled
          domStorageEnabled
          style={{ flex: 1, backgroundColor: '#E9E6E0' }}
        />
        {mapError ? (
          <View style={{ position: 'absolute', top: 12, left: 12, right: 12, backgroundColor: C.white, borderRadius: 12, padding: 12 }}>
            <Text style={{ fontFamily: F.semibold, fontSize: 14 }}>La carte n’a pas pu se charger. Vérifiez votre connexion.</Text>
          </View>
        ) : null}
        {pins.length > 1 ? (
          <Pressable
            onPress={fitAll}
            accessibilityRole="button"
            accessibilityLabel="Voir tout le monde"
            style={{
              position: 'absolute',
              right: 12,
              top: 12,
              width: 44,
              height: 44,
              borderRadius: 22,
              backgroundColor: C.white,
              alignItems: 'center',
              justifyContent: 'center',
              elevation: 3,
            }}
          >
            <Feather name="maximize" size={20} color={C.black} />
          </Pressable>
        ) : null}
      </View>

      <View style={{ maxHeight: '46%', borderTopWidth: 1, borderTopColor: C.border, backgroundColor: C.ground }}>
        <ScrollView contentContainerStyle={{ padding: 12, gap: 10 }}>
          {!sharing ? (
            <Card style={{ padding: 12, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <Text style={[s.small, { flex: 1, fontSize: 13 }]}>Vous ne partagez pas votre position. Les autres ne vous voient pas.</Text>
              <Btn small label="Partager" onPress={() => askToShare(() => refresh())} />
            </Card>
          ) : null}
          <Card>
            {members.map((m, i) => {
              const look = lookOf(m, now);
              return (
                <Pressable
                  key={m.id}
                  onPress={() => m.pos && focus(m.id)}
                  disabled={!m.pos}
                  accessibilityRole="button"
                  style={({ pressed }) => [s.row, i > 0 && s.rowBorder, pressed && { backgroundColor: C.ground }]}
                >
                  <View
                    style={{
                      width: 36,
                      height: 36,
                      borderRadius: 18,
                      backgroundColor: DOT[look].bg,
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <Text style={{ fontFamily: F.cond800, fontSize: 18, color: DOT[look].fg }}>{m.name.charAt(0)}</Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={s.rowTitle}>{m.me ? `${m.name} (vous)` : m.name}</Text>
                    <Text style={[s.meta, { marginTop: 2 }]}>{statusText(m, now)}</Text>
                  </View>
                  {m.pos ? <Feather name="crosshair" size={18} color={C.muted} /> : null}
                </Pressable>
              );
            })}
          </Card>
          {data && !data.ok && data.reason === 'wrongkey' ? (
            <Btn kind="outline" small label="Changer le code d’équipe" onPress={() => goTab('settings')} />
          ) : null}
        </ScrollView>
      </View>
    </View>
  );
}
