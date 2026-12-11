export type DspModuleId =
  | 'inputTrim'
  | 'highPass'
  | 'lowPass'
  | 'parametricEq'
  | 'dynamicEq'
  | 'spectralDeResonator'
  | 'deEsser'
  | 'reverbReducer'
  | 'transientShaper'
  | 'sectionLeveler'
  | 'compressor'
  | 'analogColor'
  | 'stereoBalance'
  | 'stereoWidth'
  | 'peakNormalizer'
  | 'limiter';

export interface EqBandParams {
  id: string;
  label: string;
  type: 'lowshelf' | 'peaking' | 'highshelf';
  enabled: boolean;
  frequencyHz: number;
  gainDb: number;
  q: number;
}

export interface DspChainConfig {
  inputTrim: {
    enabled: boolean;
    gainDb: number; // -12..+6
    removeDc: boolean;
  };
  highPass: {
    enabled: boolean;
    frequencyHz: number; // 20..160
  };
  lowPass: {
    enabled: boolean;
    frequencyHz: number; // 6000..20000
  };
  parametricEq: {
    enabled: boolean;
    bands: [EqBandParams, EqBandParams, EqBandParams, EqBandParams];
  };
  dynamicEq: {
    enabled: boolean;
    mudFreqHz: number; // 180..450
    mudThresholdDb: number; // -36..-10
    mudMaxCutDb: number; // 0..6
    harshFreqHz: number; // 2400..5500
    harshThresholdDb: number; // -36..-10
    harshMaxCutDb: number; // 0..6
  };
  spectralDeResonator: {
    enabled: boolean;
    sensitivityDb: number; // 4..10 (excess dB above local median to trigger suppression)
    maxReductionDb: number; // 1..9
    amount: number; // 0..1 wet blend
  };
  deEsser: {
    enabled: boolean;
    frequencyHz: number; // 4000..10000
    thresholdDb: number; // -36..-6
    maxReductionDb: number; // 0..9
  };
  reverbReducer: {
    enabled: boolean;
    amount: number; // 0..0.6 (conservative Side-energy attenuation)
    cutoffHz: number; // 200..1000
  };
  transientShaper: {
    enabled: boolean;
    attackBoost: number; // -0.5..+0.8 (Low & Mid punch without amplifying >4kHz fizz)
    sustainTrim: number; // -0.5..+0.4
    highAirProtect: boolean; // Keep >3.5 kHz transient neutral so AI fizz isn't pumped
  };
  sectionLeveler: {
    enabled: boolean;
    maxGainDb: number; // 0..4 (smooth macro-section leveling)
    smoothBalance: boolean; // Smooth gradual L/R drift
  };
  compressor: {
    enabled: boolean;
    thresholdDb: number; // -36..0
    ratio: number; // 1.2..6.0
    kneeDb: number; // 0..12
    attackMs: number; // 5..80
    releaseMs: number; // 40..400
    makeupDb: number; // 0..6
  };
  analogColor: {
    enabled: boolean;
    drive: number; // 0..0.35 (subtle harmonic density)
    warmthDb: number; // 0..2.0 (gentle low-mid warmth)
    brightnessDb: number; // -1.5..+1.5
  };
  stereoBalance: {
    enabled: boolean;
    balanceDb: number; // -6..+6 (+ shifts right, - shifts left)
  };
  stereoWidth: {
    enabled: boolean;
    width: number; // 0.5..1.5
    bassMonoEnabled: boolean;
    bassMonoHz: number; // 60..200
  };
  peakNormalizer: {
    enabled: boolean;
    targetPeakDb: number; // -6..-0.3
  };
  limiter: {
    enabled: boolean;
    ceilingDb: number; // -3..-0.1
    releaseMs: number; // 20..250
  };
}

export function createDefaultDspChain(): DspChainConfig {
  return {
    inputTrim: { enabled: true, gainDb: 0, removeDc: true },
    highPass: { enabled: false, frequencyHz: 30 },
    lowPass: { enabled: false, frequencyHz: 18000 },
    parametricEq: {
      enabled: false,
      bands: [
        { id: 'low', label: 'Low', type: 'lowshelf', enabled: true, frequencyHz: 95, gainDb: 0, q: 0.7 },
        { id: 'lowMid', label: 'Low-Mid', type: 'peaking', enabled: true, frequencyHz: 300, gainDb: 0, q: 1.2 },
        { id: 'highMid', label: 'High-Mid', type: 'peaking', enabled: true, frequencyHz: 2800, gainDb: 0, q: 1.1 },
        { id: 'air', label: 'Air', type: 'highshelf', enabled: true, frequencyHz: 10000, gainDb: 0, q: 0.7 },
      ],
    },
    dynamicEq: {
      enabled: false,
      mudFreqHz: 290,
      mudThresholdDb: -22,
      mudMaxCutDb: 3.0,
      harshFreqHz: 3400,
      harshThresholdDb: -20,
      harshMaxCutDb: 3.0,
    },
    spectralDeResonator: {
      enabled: false,
      sensitivityDb: 5.5,
      maxReductionDb: 5.5,
      amount: 0.75,
    },
    deEsser: {
      enabled: false,
      frequencyHz: 6800,
      thresholdDb: -18,
      maxReductionDb: 3.5,
    },
    reverbReducer: {
      enabled: false,
      amount: 0.25,
      cutoffHz: 350,
    },
    transientShaper: {
      enabled: false,
      attackBoost: 0.25,
      sustainTrim: -0.1,
      highAirProtect: true,
    },
    sectionLeveler: {
      enabled: false,
      maxGainDb: 2.5,
      smoothBalance: true,
    },
    compressor: {
      enabled: false,
      thresholdDb: -18,
      ratio: 2.0,
      kneeDb: 4.0,
      attackMs: 18,
      releaseMs: 140,
      makeupDb: 0,
    },
    analogColor: {
      enabled: false,
      drive: 0.12,
      warmthDb: 0.6,
      brightnessDb: 0,
    },
    stereoBalance: {
      enabled: false,
      balanceDb: 0,
    },
    stereoWidth: {
      enabled: false,
      width: 1.0,
      bassMonoEnabled: true,
      bassMonoHz: 120,
    },
    peakNormalizer: {
      enabled: false,
      targetPeakDb: -1.0,
    },
    limiter: {
      enabled: true,
      ceilingDb: -1.0,
      releaseMs: 60,
    },
  };
}
