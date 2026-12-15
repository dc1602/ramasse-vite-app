const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const MONTHS_SHORT = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
const DAYS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];

const pad = (n: number) => String(n).padStart(2, '0');

export function capitalize(s: string) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function thousands(n: number): string {
  const s = Math.round(n).toString();
  return s.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

/** Distance in metres -> "12,6 km" (or "1 284 km" when large). */
export function km(m: number): string {
  const v = m / 1000;
  if (v >= 100) return `${thousands(v)} km`;
  return `${v.toFixed(1).replace('.', ',')} km`;
}

export function kmNumber(m: number, decimals = 1): string {
  return (m / 1000).toFixed(decimals).replace('.', ',');
}

export function time(ts: number): string {
  const d = new Date(ts);
  return `${d.getHours()} h ${pad(d.getMinutes())}`;
}

export function duration(ms: number): string {
  const min = Math.max(1, Math.round(ms / 60000));
  if (min < 60) return `${min} min`;
  return `${Math.floor(min / 60)} h ${pad(min % 60)}`;
}

export function startOfDay(ts: number): number {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

export function dayLabel(ts: number, now = Date.now()): string {
  const day = startOfDay(ts);
  const today = startOfDay(now);
  if (day === today) return "Aujourd'hui";
  if (day === today - 86400000 || (today - day > 0 && today - day < 26 * 3600000)) return 'Hier';
  const d = new Date(ts);
  return `${capitalize(DAYS[d.getDay()])} ${d.getDate()} ${MONTHS[d.getMonth()]}`;
}

export function longDate(ts: number): string {
  const d = new Date(ts);
  return `${capitalize(DAYS[d.getDay()])} ${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

export function shortDate(ts: number): string {
  const d = new Date(ts);
  return `${d.getDate()} ${MONTHS_SHORT[d.getMonth()]} ${d.getFullYear()}`;
}

export function isoDate(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function monthLabel(year: number, month: number): string {
  return `${capitalize(MONTHS[month])} ${year}`;
}

export function pct(x: number): string {
  if (!isFinite(x)) return '—';
  return `${Math.round(x * 100)} %`;
}
