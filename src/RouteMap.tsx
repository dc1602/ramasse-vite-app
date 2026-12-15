/**
 * Map of one or several trips: MapLibre + OpenFreeMap "liberty" (colours close to Google Maps, free, no key).
 * The routes stay on the phone: only map tiles are downloaded.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { StyleProp, Text, View, ViewStyle } from 'react-native';
import { WebView, WebViewMessageEvent, WebViewProps } from 'react-native-webview';
import { Trip, tripPath } from './db';
import type { PathPoint } from './tripEngine';
import { C, F } from './theme';

// react-native-webview 14 types its props as `WebViewProps & undefined` (= never) by default; give it the real props.
export type MapHandle = { injectJavaScript: (script: string) => void };
export const MapWebView = WebView as unknown as React.ComponentType<WebViewProps & { ref?: React.Ref<MapHandle> }>;

type Route = { points: PathPoint[]; recorded: boolean; color: string; label: string };

const COLOR = { business: C.orange, personal: C.black, unclassified: '#2563EB' } as const;

/** Route of a trip, or a straight line for trips saved before routes were recorded. Null without any position. */
export function routeOf(t: Trip, label = ''): Route | null {
  const path = tripPath(t.id);
  const color = COLOR[t.category];
  if (path && path.length >= 2) return { points: path, recorded: path.length > 2, color, label };
  if (t.start_lat == null || t.start_lng == null || t.end_lat == null || t.end_lng == null) return null;
  return {
    points: [
      [t.start_lat, t.start_lng],
      [t.end_lat, t.end_lng],
    ],
    recorded: false,
    color,
    label,
  };
}

const MAP_HTML = `<!doctype html><html><head>
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
<link href="https://cdn.jsdelivr.net/npm/maplibre-gl@5.24.2/dist/maplibre-gl.css" rel="stylesheet">
<script src="https://cdn.jsdelivr.net/npm/maplibre-gl@5.24.2/dist/maplibre-gl.js"></script>
<style>
html,body,#map{margin:0;height:100%;background:#E9E6E0;font-family:sans-serif}
.start{width:14px;height:14px;border-radius:50%;background:#fff;border:4px solid #141414;box-shadow:0 1px 4px rgba(0,0,0,.4)}
.end{min-width:24px;height:24px;box-sizing:border-box;border-radius:12px;border:3px solid #fff;color:#fff;font:800 12px/18px sans-serif;text-align:center;box-shadow:0 2px 6px rgba(0,0,0,.45)}
</style></head><body><div id="map"></div><script>
var post=function(m){window.ReactNativeWebView&&window.ReactNativeWebView.postMessage(m)};
if(!window.maplibregl){post('error');}else{
var map=new maplibregl.Map({container:'map',style:'https://tiles.openfreemap.org/styles/liberty',center:[-73.40,45.53],zoom:9.5,pitchWithRotate:false,dragRotate:false,attributionControl:{compact:true}});
map.touchZoomRotate.disableRotation();
var markers=[],count=0;
function add(cls,p,text,color){var el=document.createElement('div');el.className=cls;if(text)el.textContent=text;if(color)el.style.background=color;
 markers.push(new maplibregl.Marker({element:el}).setLngLat([p[1],p[0]]).addTo(map));}
window.setRoutes=function(list){
 markers.forEach(function(m){m.remove()});markers=[];
 for(var i=0;i<count;i++){map.removeLayer('r'+i);map.removeLayer('c'+i);map.removeSource('s'+i)}
 count=list.length;if(!count)return;
 var b=new maplibregl.LngLatBounds();
 list.forEach(function(r,i){var line=r.points.map(function(p){b.extend([p[1],p[0]]);return [p[1],p[0]]});
  map.addSource('s'+i,{type:'geojson',data:{type:'Feature',properties:{},geometry:{type:'LineString',coordinates:line}}});
  var layout={'line-join':'round','line-cap':'round'};
  map.addLayer({id:'c'+i,type:'line',source:'s'+i,layout:layout,paint:{'line-color':'#fff','line-width':r.recorded?9:0}});
  var paint={'line-color':r.color,'line-width':r.recorded?5:3};if(!r.recorded)paint['line-dasharray']=[1,2];
  map.addLayer({id:'r'+i,type:'line',source:'s'+i,layout:layout,paint:paint});});
 list.forEach(function(r){add('start',r.points[0]);add('end',r.points[r.points.length-1],r.label,r.color)});
 map.fitBounds(b,{padding:42,maxZoom:16,duration:0});};
map.once('style.load',function(){post('ready')});}
</script></body></html>`;

export function RouteMap({ trips, style, interactive = true }: { trips: Trip[]; style?: StyleProp<ViewStyle>; interactive?: boolean }) {
  const web = useRef<MapHandle>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const routes = useMemo(
    () => trips.map((t, i) => routeOf(t, trips.length > 1 ? String(i + 1) : '')).filter((r): r is Route => r !== null),
    [trips],
  );
  const json = JSON.stringify(routes);

  useEffect(() => {
    if (ready) web.current?.injectJavaScript(`window.setRoutes(${json});true;`);
  }, [ready, json]);

  const onMessage = (e: WebViewMessageEvent) => {
    if (e.nativeEvent.data === 'ready') setReady(true);
    else if (e.nativeEvent.data === 'error') setFailed(true);
  };

  return (
    <View style={[{ backgroundColor: '#E9E6E0', overflow: 'hidden' }, style]} pointerEvents={interactive ? 'auto' : 'none'}>
      <MapWebView
        ref={web}
        source={{ html: MAP_HTML, baseUrl: 'https://ramassevite.com/' }}
        originWhitelist={['*']}
        onMessage={onMessage}
        javaScriptEnabled
        domStorageEnabled
        style={{ flex: 1, backgroundColor: '#E9E6E0' }}
      />
      {failed ? (
        <View style={{ position: 'absolute', top: 12, left: 12, right: 12, backgroundColor: C.white, borderRadius: 12, padding: 12 }}>
          <Text style={{ fontFamily: F.semibold, fontSize: 14 }}>La carte n’a pas pu se charger. Vérifiez votre connexion.</Text>
        </View>
      ) : null}
    </View>
  );
}
