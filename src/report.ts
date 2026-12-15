import { File, Paths } from 'expo-file-system';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { purposeLabel, Trip } from './db';
import { duration, isoDate, km, kmNumber, pct, shortDate, time } from './format';

export type Stats = {
  businessM: number;
  personalM: number;
  unclassifiedM: number;
  trips: number;
  unclassified: number;
  businessShare: number; // business / (business + personal)
  byPurpose: { label: string; m: number }[];
};

export function computeStats(trips: Trip[]): Stats {
  let businessM = 0;
  let personalM = 0;
  let unclassifiedM = 0;
  let unclassified = 0;
  const purpose = new Map<string, number>();
  for (const t of trips) {
    if (t.category === 'business') {
      businessM += t.distance_m;
      const l = purposeLabel(t.purpose);
      purpose.set(l, (purpose.get(l) ?? 0) + t.distance_m);
    } else if (t.category === 'personal') personalM += t.distance_m;
    else {
      unclassifiedM += t.distance_m;
      unclassified += 1;
    }
  }
  const classified = businessM + personalM;
  return {
    businessM,
    personalM,
    unclassifiedM,
    trips: trips.length,
    unclassified,
    businessShare: classified > 0 ? businessM / classified : NaN,
    byPurpose: [...purpose.entries()].map(([label, m]) => ({ label, m })).sort((a, b) => b.m - a.m),
  };
}

export type Odometer = { start?: number | null; end?: number | null };

type LogbookInput = {
  driver: string;
  company: string;
  periodLabel: string;
  trips: Trip[];
  stats: Stats;
  odometer?: Odometer;
  year?: number;
};

const esc = (s: string | null | undefined) =>
  (s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function logbookHtml(i: LogbookInput): string {
  const business = [...i.trips].filter((t) => t.category === 'business').sort((a, b) => a.start_ts - b.start_ts);
  const odo = i.odometer;
  const odoTotal = odo?.start != null && odo?.end != null && odo.end > odo.start ? odo.end - odo.start : null;
  const odoShare = odoTotal ? i.stats.businessM / 1000 / odoTotal : null;
  const rows = business
    .map(
      (t) => `<tr>
        <td>${esc(isoDate(t.start_ts))}</td>
        <td>${esc(time(t.start_ts))} – ${esc(time(t.end_ts))}</td>
        <td>${esc(t.start_label ?? 'Adresse inconnue')}</td>
        <td>${esc(t.end_label ?? 'Adresse inconnue')}</td>
        <td>${esc(purposeLabel(t.purpose))}${t.note ? ` — ${esc(t.note)}` : ''}${t.source === 'manual' ? ' <i>(saisi à la main)</i>' : ''}</td>
        <td class="n">${esc(kmNumber(t.distance_m))}</td>
      </tr>`,
    )
    .join('');
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><style>
    body{font-family:Helvetica,Arial,sans-serif;color:#141414;margin:28px;font-size:11px}
    .bar{background:#141414;color:#fff;padding:16px 18px;border-bottom:4px dashed #F97316}
    .bar h1{margin:0;font-size:22px;letter-spacing:.5px;text-transform:uppercase}
    .bar p{margin:4px 0 0;color:#E7E2D9;font-size:12px}
    .grid{display:flex;gap:10px;margin:16px 0}
    .tile{flex:1;border:1px solid #E7E2D9;border-radius:8px;padding:10px}
    .tile b{display:block;font-size:18px}
    .tile span{color:#5E574F}
    table{width:100%;border-collapse:collapse;margin-top:8px}
    th{background:#F7F5F0;text-align:left;padding:6px;border-bottom:2px solid #141414;font-size:10px;text-transform:uppercase}
    td{padding:6px;border-bottom:1px solid #F0ECE5;vertical-align:top}
    td.n,th.n{text-align:right;white-space:nowrap}
    tfoot td{font-weight:bold;border-top:2px solid #141414}
    .note{color:#5E574F;margin-top:14px;font-size:10px;line-height:1.5}
  </style></head><body>
  <div class="bar"><h1>Registre des déplacements</h1>
  <p>${esc(i.company)} · Conducteur : ${esc(i.driver)} · ${esc(i.periodLabel)}</p></div>
  <div class="grid">
    <div class="tile"><b>${esc(km(i.stats.businessM))}</b><span>Affaires</span></div>
    <div class="tile"><b>${esc(km(i.stats.personalM))}</b><span>Personnel</span></div>
    <div class="tile"><b>${esc(pct(odoShare ?? i.stats.businessShare))}</b><span>Usage affaires${odoShare ? ' (selon odomètre)' : ''}</span></div>
    <div class="tile"><b>${business.length}</b><span>Trajets d'affaires</span></div>
  </div>
  ${
    odo && (odo.start != null || odo.end != null)
      ? `<p>Odomètre ${i.year ?? ''} — 1<sup>er</sup> janvier : <b>${odo.start ?? '—'} km</b> · 31 décembre : <b>${odo.end ?? '—'} km</b>${
          odoTotal ? ` · Total parcouru : <b>${odoTotal} km</b>` : ''
        }</p>`
      : ''
  }
  ${i.stats.unclassified ? `<p><b>Attention :</b> ${i.stats.unclassified} trajet(s) (${esc(km(i.stats.unclassifiedM))}) ne sont pas encore classés et ne sont pas comptés.</p>` : ''}
  <table><thead><tr><th>Date</th><th>Heures</th><th>Départ</th><th>Destination</th><th>Motif</th><th class="n">Km</th></tr></thead>
  <tbody>${rows || '<tr><td colspan="6">Aucun trajet d\'affaires pour cette période.</td></tr>'}</tbody>
  <tfoot><tr><td colspan="5">Total affaires</td><td class="n">${esc(kmNumber(i.stats.businessM))}</td></tr></tfoot></table>
  <p class="note">Distances mesurées par GPS (application Ramasse Vite). Chaque trajet d'affaires indique la date, la destination, le motif et la distance. Généré le ${esc(shortDate(Date.now()))}.</p>
  </body></html>`;
}

export async function shareLogbookPdf(i: LogbookInput): Promise<void> {
  const { uri } = await Print.printToFileAsync({ html: logbookHtml(i) });
  await Sharing.shareAsync(uri, { mimeType: 'application/pdf', dialogTitle: 'Envoyer le registre' });
}

const csvCell = (s: string) => `"${s.replace(/"/g, '""')}"`;

export async function shareCsv(trips: Trip[], fileName: string): Promise<void> {
  const header = ['Date', 'Début', 'Fin', 'Durée', 'Départ', 'Destination', 'Km', 'Catégorie', 'Motif', 'Note', 'Source'];
  const src = (t: Trip) => (t.source === 'manual' ? 'Saisi à la main' : t.source === 'merged' ? 'GPS (fusionné)' : 'GPS');
  const cat = (t: Trip) => (t.category === 'business' ? 'Affaires' : t.category === 'personal' ? 'Personnel' : 'À classer');
  const lines = [...trips]
    .sort((a, b) => a.start_ts - b.start_ts)
    .map((t) =>
      [
        isoDate(t.start_ts),
        time(t.start_ts),
        time(t.end_ts),
        duration(t.end_ts - t.start_ts),
        t.start_label ?? 'Adresse inconnue',
        t.end_label ?? 'Adresse inconnue',
        kmNumber(t.distance_m),
        cat(t),
        t.category === 'business' ? purposeLabel(t.purpose) : '',
        t.note ?? '',
        src(t),
      ]
        .map(csvCell)
        .join(';'),
    );
  const csv = '﻿' + [header.map(csvCell).join(';'), ...lines].join('\r\n');
  const file = new File(Paths.cache, fileName);
  if (file.exists) file.delete();
  file.writeSync(csv);
  await Sharing.shareAsync(file.uri, { mimeType: 'text/csv', dialogTitle: 'Exporter les trajets' });
}
