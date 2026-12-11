export type MonitorProfileId = 'flat' | 'headphones' | 'earphones' | 'party' | 'phone';

export interface MonitorFilterSpec {
  type: BiquadFilterType;
  frequencyHz: number;
  q: number;
  gainDb: number;
}

export interface MonitorProfile {
  id: MonitorProfileId;
  label: string;
  shortDesc: string;
  filters: MonitorFilterSpec[];
}

export const MONITOR_PROFILES: readonly MonitorProfile[] = [
  {
    id: 'flat',
    label: 'Studio Reference (Flat)',
    shortDesc: 'Uncolored studio monitor path — zero monitoring EQ.',
    filters: [],
  },
  {
    id: 'headphones',
    label: 'Headphones',
    shortDesc: 'Simulates consumer over-ear headphone bass + upper clarity curve.',
    filters: [
      { type: 'lowshelf', frequencyHz: 85, q: 0.7, gainDb: 2.2 },
      { type: 'peaking', frequencyHz: 3200, q: 1.0, gainDb: 1.8 },
    ],
  },
  {
    id: 'earphones',
    label: 'Earphones / In-Ear',
    shortDesc: 'Simulates compact in-ear drivers (tighter sub, boosted vocal presence).',
    filters: [
      { type: 'highpass', frequencyHz: 55, q: 0.7, gainDb: 0 },
      { type: 'peaking', frequencyHz: 2600, q: 1.1, gainDb: 2.8 },
      { type: 'highshelf', frequencyHz: 9000, q: 0.7, gainDb: 1.5 },
    ],
  },
  {
    id: 'party',
    label: 'Party / Club PA',
    shortDesc: 'Simulates high-SPL club speakers (heavy sub & crisp top — checks boom/harshness).',
    filters: [
      { type: 'lowshelf', frequencyHz: 95, q: 0.75, gainDb: 4.5 },
      { type: 'peaking', frequencyHz: 320, q: 1.1, gainDb: -1.5 },
      { type: 'highshelf', frequencyHz: 8500, q: 0.7, gainDb: 3.0 },
    ],
  },
  {
    id: 'phone',
    label: 'Phone Speaker',
    shortDesc: 'Band-limited small speaker check (240 Hz–5 kHz) to verify vocal cut-through.',
    filters: [
      { type: 'highpass', frequencyHz: 240, q: 0.7, gainDb: 0 },
      { type: 'lowpass', frequencyHz: 5200, q: 0.7, gainDb: 0 },
      { type: 'peaking', frequencyHz: 1800, q: 1.0, gainDb: 2.5 },
    ],
  },
];

export function getMonitorProfile(id: MonitorProfileId): MonitorProfile {
  return MONITOR_PROFILES.find((p) => p.id === id) ?? MONITOR_PROFILES[0];
}
