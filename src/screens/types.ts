import type { Tab } from '../ui';

export type Nav = {
  tick: number;
  openTrip: (id: number) => void;
  openClassify: () => void;
  goTab: (t: Tab) => void;
  back: () => void;
};
