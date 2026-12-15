export const C = {
  black: '#141414',
  black2: '#1F1F1F',
  black3: '#262626',
  blackLine: '#2E2E2E',
  orange: '#F97316',
  orangeDark: '#B4470A',
  orangeTint: '#FFEDD5',
  ground: '#F7F5F0',
  card: '#FFFFFF',
  border: '#E7E2D9',
  divider: '#F0ECE5',
  muted: '#5E574F',
  warm: '#3A3530',
  chip: '#EFEBE4',
  inputBorder: '#DDD7CD',
  onDark: '#E7E2D9',
  onDarkMuted: '#BDB6AC',
  tabInactive: '#A8A29E',
  white: '#FFFFFF',
};

export const F = {
  cond700: 'BarlowCondensed_700Bold',
  cond800: 'BarlowCondensed_800ExtraBold',
  regular: 'Inter_400Regular',
  semibold: 'Inter_600SemiBold',
  bold: 'Inter_700Bold',
};

export const DRIVERS = [
  { id: 'mickael', name: 'Mickael', company: 'Ramasse Vite Rive-Sud' },
  { id: 'justin', name: 'Justin', company: 'Ramasse Vite Rive-Sud' },
  { id: 'pavel', name: 'Pavel', company: 'Ramasse Vite Rive-Sud' },
  { id: 'daniel', name: 'Daniel', company: 'Ramasse Vite Montréal' },
] as const;

export type DriverId = (typeof DRIVERS)[number]['id'];

export function driverById(id: string | null | undefined) {
  return DRIVERS.find((d) => d.id === id) ?? null;
}

/** Default shop address per company (used to flag home ↔ shop trips as personal). */
export const DEFAULT_SHOP: Record<string, string | null> = {
  'Ramasse Vite Rive-Sud': '248, rue Kéroack, Saint-Bruno-de-Montarville, QC J3V 5S1',
  'Ramasse Vite Montréal': null,
};
