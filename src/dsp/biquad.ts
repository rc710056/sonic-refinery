export type BiquadType = 'highpass' | 'lowpass' | 'bandpass' | 'peaking' | 'lowshelf' | 'highshelf';

export interface BiquadCoefficients {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
}

export function designBiquad(
  type: BiquadType,
  frequencyHz: number,
  sampleRate: number,
  q = Math.SQRT1_2,
  gainDb = 0,
): BiquadCoefficients {
  const safeFreq = Math.max(10, Math.min(sampleRate * 0.48, frequencyHz));
  const safeQ = Math.max(0.1, Math.min(18, q));
  const w0 = (2 * Math.PI * safeFreq) / sampleRate;
  const cosW0 = Math.cos(w0);
  const sinW0 = Math.sin(w0);
  const alpha = sinW0 / (2 * safeQ);
  const a = Math.pow(10, gainDb / 40);

  let b0 = 1, b1 = 0, b2 = 0, a0 = 1, a1 = 0, a2 = 0;

  switch (type) {
    case 'highpass': {
      b0 = (1 + cosW0) / 2;
      b1 = -(1 + cosW0);
      b2 = (1 + cosW0) / 2;
      a0 = 1 + alpha;
      a1 = -2 * cosW0;
      a2 = 1 - alpha;
      break;
    }
    case 'lowpass': {
      b0 = (1 - cosW0) / 2;
      b1 = 1 - cosW0;
      b2 = (1 - cosW0) / 2;
      a0 = 1 + alpha;
      a1 = -2 * cosW0;
      a2 = 1 - alpha;
      break;
    }
    case 'bandpass': {
      b0 = alpha;
      b1 = 0;
      b2 = -alpha;
      a0 = 1 + alpha;
      a1 = -2 * cosW0;
      a2 = 1 - alpha;
      break;
    }
    case 'peaking': {
      b0 = 1 + alpha * a;
      b1 = -2 * cosW0;
      b2 = 1 - alpha * a;
      a0 = 1 + alpha / a;
      a1 = -2 * cosW0;
      a2 = 1 - alpha / a;
      break;
    }
    case 'lowshelf': {
      const twoSqrtAAlpha = 2 * Math.sqrt(a) * alpha;
      b0 = a * (a + 1 - (a - 1) * cosW0 + twoSqrtAAlpha);
      b1 = 2 * a * (a - 1 - (a + 1) * cosW0);
      b2 = a * (a + 1 - (a - 1) * cosW0 - twoSqrtAAlpha);
      a0 = a + 1 + (a - 1) * cosW0 + twoSqrtAAlpha;
      a1 = -2 * (a - 1 + (a + 1) * cosW0);
      a2 = a + 1 + (a - 1) * cosW0 - twoSqrtAAlpha;
      break;
    }
    case 'highshelf': {
      const twoSqrtAAlpha = 2 * Math.sqrt(a) * alpha;
      b0 = a * (a + 1 + (a - 1) * cosW0 + twoSqrtAAlpha);
      b1 = -2 * a * (a - 1 + (a + 1) * cosW0);
      b2 = a * (a + 1 + (a - 1) * cosW0 - twoSqrtAAlpha);
      a0 = a + 1 - (a - 1) * cosW0 + twoSqrtAAlpha;
      a1 = 2 * (a - 1 - (a + 1) * cosW0);
      a2 = a + 1 - (a - 1) * cosW0 - twoSqrtAAlpha;
      break;
    }
  }

  return {
    b0: b0 / a0,
    b1: b1 / a0,
    b2: b2 / a0,
    a1: a1 / a0,
    a2: a2 / a0,
  };
}

export class MultiChannelBiquad {
  private coeffs: BiquadCoefficients;
  private x1: Float64Array;
  private x2: Float64Array;
  private y1: Float64Array;
  private y2: Float64Array;

  constructor(channelCount: number, coeffs: BiquadCoefficients) {
    this.coeffs = coeffs;
    this.x1 = new Float64Array(channelCount);
    this.x2 = new Float64Array(channelCount);
    this.y1 = new Float64Array(channelCount);
    this.y2 = new Float64Array(channelCount);
  }

  setCoefficients(coeffs: BiquadCoefficients): void {
    this.coeffs = coeffs;
  }

  reset(): void {
    this.x1.fill(0);
    this.x2.fill(0);
    this.y1.fill(0);
    this.y2.fill(0);
  }

  process(channels: Float32Array[], length: number): void {
    const { b0, b1, b2, a1, a2 } = this.coeffs;
    const chCount = Math.min(channels.length, this.x1.length);
    for (let ch = 0; ch < chCount; ch++) {
      const buf = channels[ch];
      let x1 = this.x1[ch];
      let x2 = this.x2[ch];
      let y1 = this.y1[ch];
      let y2 = this.y2[ch];
      for (let i = 0; i < length; i++) {
        const x0 = buf[i];
        const y0 = b0 * x0 + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
        x2 = x1;
        x1 = x0;
        y2 = y1;
        y1 = y0;
        buf[i] = y0;
      }
      this.x1[ch] = x1;
      this.x2[ch] = x2;
      this.y1[ch] = y1;
      this.y2[ch] = y2;
    }
  }
}
