export type StemEngineId = 'hpss_spectral' | 'htdemucs_onnx';

export type StemId = 'vocals' | 'drums' | 'bass' | 'other';

export interface StemSet {
  engine: StemEngineId;
  sampleRate: number;
  lengthSamples: number;
  durationSec: number;
  vocals: Float32Array[];
  drums: Float32Array[];
  bass: Float32Array[];
  other: Float32Array[];
  notes: string[];
}

export interface StemMixConfig {
  enabled: boolean;
  gainsDb: Record<StemId, number>;
  soloStem: StemId | null;
  mutedStems: Record<StemId, boolean>;
  vocalDeEssAmount: number; // 0..1 (applied strictly to Vocal stem)
  vocalDeReverbAmount: number; // 0..0.75 (applied strictly to Vocal stem)
  vocalPresenceDb: number; // -3..+4 (applied strictly to Vocal stem)
  bassMonoTighten: boolean; // lock bass stem < 120 Hz to strict mono
  drumPunchAmount: number; // 0..0.8 (transient attack boost strictly on Drums stem)
}

export function createDefaultStemMixConfig(): StemMixConfig {
  return {
    enabled: false,
    gainsDb: {
      vocals: 0,
      drums: 0,
      bass: 0,
      other: 0,
    },
    soloStem: null,
    mutedStems: {
      vocals: false,
      drums: false,
      bass: false,
      other: false,
    },
    vocalDeEssAmount: 0,
    vocalDeReverbAmount: 0,
    vocalPresenceDb: 0,
    bassMonoTighten: false,
    drumPunchAmount: 0,
  };
}
