import type { Tab } from '../ui';

export type Nav = {
  tick: number;
  openTrip: (id: number) => void;
  openDay: (ts: number) => void;
  openClassify: () => void;
  openBulk: () => void;
  openAddTrip: () => void;
  goTab: (t: Tab) => void;
  back: () => void;
};
