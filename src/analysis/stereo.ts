import type { StereoMetrics } from '../types/analysis.ts';
import { powerToDb } from './fft.ts';

function computeButterworthLowpassCoeffs(cutoffHz: number, sampleRate: number) {
  const k = Math.tan((Math.PI * cutoffHz) / sampleRate);
  const q = Math.SQRT1_2;
  const norm = 1 / (1 + k / q + k * k);
  return {
    b0: k * k * norm,
    b1: 2 * k * k * norm,
    b2: k * k * norm,
    a1: 2 * (k * k - 1) * norm,
    a2: (1 - k / q + k * k) * norm,
  };
}

export function analyzeStereoRange(
  left: Float32Array,
  right: Float32Array,
  sampleRate: number,
  startSample: number,
  endSample: number,
  computeSubBass = true,
): StereoMetrics {
  const span = endSample - startSample;
  if (span <= 0) {
    return {
      correlationOverall: 1,
      subBassCorrelation: 1,
      subBassRmsDb: -120,
      stereoWidthRatio: 0,
      channelImbalanceDb: 0,
      monoCompatibilityLossDb: 0,
      monoCompatible: true,
    };
  }

  let sumLL = 0;
  let sumRR = 0;
  let sumLR = 0;
  let sumMidSq = 0;
  let sumSideSq = 0;

  // Sub-bass (<120 Hz) biquad filter state for both L and R
  const lpf = computeButterworthLowpassCoeffs(120, sampleRate);
  let lx1 = 0, lx2 = 0, ly1 = 0, ly2 = 0;
  let rx1 = 0, rx2 = 0, ry1 = 0, ry2 = 0;
  let subLL = 0, subRR = 0, subLR = 0;

  for (let i = startSample; i < endSample; i++) {
    const l = left[i];
    const r = right[i];
    sumLL += l * l;
    sumRR += r * r;
    sumLR += l * r;

    const mid = 0.5 * (l + r);
    const side = 0.5 * (l - r);
    sumMidSq += mid * mid;
    sumSideSq += side * side;

    if (computeSubBass) {
      const ly0 = lpf.b0 * l + lpf.b1 * lx1 + lpf.b2 * lx2 - lpf.a1 * ly1 - lpf.a2 * ly2;
      lx2 = lx1;
      lx1 = l;
      ly2 = ly1;
      ly1 = ly0;

      const ry0 = lpf.b0 * r + lpf.b1 * rx1 + lpf.b2 * rx2 - lpf.a1 * ry1 - lpf.a2 * ry2;
      rx2 = rx1;
      rx1 = r;
      ry2 = ry1;
      ry1 = ry0;

      subLL += ly0 * ly0;
      subRR += ry0 * ry0;
      subLR += ly0 * ry0;
    }
  }

  const denom = Math.sqrt(sumLL * sumRR);
  const correlationOverall =
    denom > 1e-12 ? Math.max(-1, Math.min(1, sumLR / denom)) : 1;

  let subBassCorrelation = correlationOverall;
  let subBassRmsDb = -120;
  if (computeSubBass) {
    const subDenom = Math.sqrt(subLL * subRR);
    subBassCorrelation =
      subDenom > 1e-12 ? Math.max(-1, Math.min(1, subLR / subDenom)) : 1;
    subBassRmsDb = powerToDb((subLL + subRR) / (2 * span));
  }

  const midRms = Math.sqrt(sumMidSq / span);
  const sideRms = Math.sqrt(sumSideSq / span);
  const stereoWidthRatio =
    midRms + sideRms > 1e-9 ? sideRms / (midRms + sideRms) : 0;

  const leftDb = powerToDb(sumLL / span);
  const rightDb = powerToDb(sumRR / span);
  const channelImbalanceDb =
    sumLL / span < 1e-12 && sumRR / span < 1e-12
      ? 0
      : Math.max(-24, Math.min(24, leftDb - rightDb));

  // Mono compatibility loss: compare average stereo channel power vs mono-summed (L+R)*0.5 power
  const avgChannelPower = (sumLL + sumRR) / (2 * span);
  const monoPower = sumMidSq / span;
  const monoCompatibilityLossDb =
    avgChannelPower > 1e-12
      ? Math.max(0, powerToDb(avgChannelPower) - powerToDb(monoPower))
      : 0;
  const monoCompatible = monoCompatibilityLossDb < 2.5 && subBassCorrelation >= 0.25;

  return {
    correlationOverall,
    subBassCorrelation,
    subBassRmsDb,
    stereoWidthRatio,
    channelImbalanceDb,
    monoCompatibilityLossDb,
    monoCompatible,
  };
}
