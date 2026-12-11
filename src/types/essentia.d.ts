declare module 'essentia.js/dist/essentia-wasm.es.js' {
  export const EssentiaWASM: unknown;
}

declare module 'essentia.js/dist/essentia.js-core.es.js' {
  export interface EssentiaVector {
    size?: () => number;
    delete: () => void;
  }

  export default class Essentia {
    constructor(wasmModule: unknown, isDebug?: boolean);
    arrayToVector(arr: Float32Array): EssentiaVector;
    vectorToArray(vec: EssentiaVector): Float32Array;
    PercivalBpmEstimator(
      signal: EssentiaVector,
      frameSize?: number,
      hopSize?: number,
      frameSizeOss?: number,
      hopSizeOss?: number,
      maxBpm?: number,
      minBpm?: number,
      sampleRate?: number,
    ): { bpm: number };
    KeyExtractor(
      signal: EssentiaVector,
      averageDetuningCorrection?: boolean,
      frameSize?: number,
      hopSize?: number,
      hpcpSize?: number,
      maxFrequency?: number,
      minFrequency?: number,
      pcpThreshold?: number,
      profileType?: string | number,
      windowType?: string,
      sampleRate?: number,
    ): { key: string; scale: string; strength: number };
    TuningFrequencyExtractor(
      signal: EssentiaVector,
      frameSize?: number,
      hopSize?: number,
    ): { tuningFrequency: EssentiaVector };
    LoudnessEBUR128(
      left: EssentiaVector,
      right: EssentiaVector,
      hopSizeSec?: number,
      sampleRate?: number,
      startAtZero?: boolean,
    ): {
      momentaryLoudness?: EssentiaVector;
      shortTermLoudness?: EssentiaVector;
      integratedLoudness: number;
      loudnessRange: number;
    };
  }
}
