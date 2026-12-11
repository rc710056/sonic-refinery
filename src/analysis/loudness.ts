import type { LoudnessMetrics } from '../types/analysis.ts';

interface BiquadCoeffs {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
}

/**
 * ITU-R BS.1770-4 Stage 1 (high-shelf pre-filter) and Stage 2 (RLB high-pass)
 * computed via bilinear transform for any sample rate.
 */
function computeKWeightStages(sampleRate: number): [BiquadCoeffs, BiquadCoeffs] {
  // Stage 1: +3.99984385 dB high shelf around 1681.974 Hz, Q = 0.7071752369554196
  const f0 = 1681.974450955533;
  const G = 3.999843853973347;
  const Q1 = 0.7071752369554196;
  const K1 = Math.tan((Math.PI * f0) / sampleRate);
  const Vh = Math.pow(10, G / 20);
  const Vb = Math.pow(Vh, 0.4996667741545416);
  const denom1 = 1 + K1 / Q1 + K1 * K1;
  const stage1: BiquadCoeffs = {
    b0: (Vh + (Vb * K1) / Q1 + K1 * K1) / denom1,
    b1: (2 * (K1 * K1 - Vh)) / denom1,
    b2: (Vh - (Vb * K1) / Q1 + K1 * K1) / denom1,
    a1: (2 * (K1 * K1 - 1)) / denom1,
    a2: (1 - K1 / Q1 + K1 * K1) / denom1,
  };

  // Stage 2: RLB 38.13547 Hz high-pass filter, Q = 0.5003270373238773
  const f1 = 38.13547087602444;
  const Q2 = 0.5003270373238773;
  const K2 = Math.tan((Math.PI * f1) / sampleRate);
  const denom2 = 1 + K2 / Q2 + K2 * K2;
  const stage2: BiquadCoeffs = {
    b0: 1 / denom2,
    b1: -2 / denom2,
    b2: 1 / denom2,
    a1: (2 * (K2 * K2 - 1)) / denom2,
    a2: (1 - K2 / Q2 + K2 * K2) / denom2,
  };

  return [stage1, stage2];
}

function applyBiquadInPlace(buf: Float32Array, c: BiquadCoeffs): void {
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  for (let i = 0; i < buf.length; i++) {
    const x0 = buf[i];
    const y0 = c.b0 * x0 + c.b1 * x1 + c.b2 * x2 - c.a1 * y1 - c.a2 * y2;
    x2 = x1;
    x1 = x0;
    y2 = y1;
    y1 = y0;
    buf[i] = y0;
  }
}

export function analyzeLoudness(
  channels: readonly Float32Array[],
  sampleRate: number,
  crestFactorDb: number,
): LoudnessMetrics {
  const length = channels[0]?.length ?? 0;
  const numChannels = Math.min(2, channels.length);
  if (numChannels === 0 || length === 0) {
    return {
      integratedLufs: -120,
      shortTermLufsMin: -120,
      shortTermLufsMax: -120,
      loudnessVariationDb: 0,
      compressionLikelihood: 0,
    };
  }

  const [stage1, stage2] = computeKWeightStages(sampleRate);
  const weighted: Float32Array[] = [];
  for (let ch = 0; ch < numChannels; ch++) {
    const copy = new Float32Array(channels[ch]);
    applyBiquadInPlace(copy, stage1);
    applyBiquadInPlace(copy, stage2);
    weighted.push(copy);
  }

  // 100ms step blocks for BS.1770 gating (400ms momentary & 3s short-term)
  const stepSamples = Math.max(1, Math.round(sampleRate * 0.1));
  const numSteps = Math.max(1, Math.floor(length / stepSamples));
  const stepMeanSq = new Float32Array(numSteps);

  for (let s = 0; s < numSteps; s++) {
    const start = s * stepSamples;
    const end = Math.min(length, start + stepSamples);
    const count = Math.max(1, end - start);
    let sumEnergy = 0;
    for (let ch = 0; ch < numChannels; ch++) {
      const data = weighted[ch];
      let chSq = 0;
      for (let i = start; i < end; i++) {
        chSq += data[i] * data[i];
      }
      sumEnergy += chSq / count;
    }
    stepMeanSq[s] = sumEnergy;
  }

  // 400ms (4-step) momentary blocks for integrated LUFS
  const momentaryLufs: number[] = [];
  const momentaryPowers: number[] = [];
  const win4 = Math.min(4, numSteps);
  for (let i = 0; i <= numSteps - win4; i++) {
    let meanP = 0;
    for (let k = 0; k < win4; k++) meanP += stepMeanSq[i + k];
    meanP /= win4;
    const lufs = meanP > 1e-12 ? -0.691 + 10 * Math.log10(meanP) : -120;
    if (lufs > -70) {
      momentaryLufs.push(lufs);
      momentaryPowers.push(meanP);
    }
  }

  let integratedLufs = -120;
  if (momentaryPowers.length > 0) {
    const absMean =
      momentaryPowers.reduce((acc, p) => acc + p, 0) / momentaryPowers.length;
    const relativeGate = -0.691 + 10 * Math.log10(absMean) - 10;
    let gatedSum = 0;
    let gatedCount = 0;
    for (let i = 0; i < momentaryPowers.length; i++) {
      if (momentaryLufs[i] >= relativeGate) {
        gatedSum += momentaryPowers[i];
        gatedCount++;
      }
    }
    if (gatedCount > 0) {
      integratedLufs = Math.max(-120, -0.691 + 10 * Math.log10(gatedSum / gatedCount));
    }
  }

  // 3.0s (30-step) short-term windows for loudness variation
  const win30 = Math.min(30, numSteps);
  const shortTermBlocks: number[] = [];
  for (let i = 0; i <= numSteps - win30; i += Math.max(1, Math.floor(win30 / 6))) {
    let meanP = 0;
    for (let k = 0; k < win30; k++) meanP += stepMeanSq[i + k];
    meanP /= win30;
    const lufs = meanP > 1e-12 ? -0.691 + 10 * Math.log10(meanP) : -120;
    if (lufs > -65) {
      shortTermBlocks.push(lufs);
    }
  }

  let shortTermLufsMin = integratedLufs;
  let shortTermLufsMax = integratedLufs;
  let loudnessVariationDb = 0;

  if (shortTermBlocks.length > 0) {
    shortTermLufsMin = Math.min(...shortTermBlocks);
    shortTermLufsMax = Math.max(...shortTermBlocks);
    const meanSt = shortTermBlocks.reduce((a, b) => a + b, 0) / shortTermBlocks.length;
    const variance =
      shortTermBlocks.reduce((acc, v) => acc + (v - meanSt) * (v - meanSt), 0) /
      shortTermBlocks.length;
    loudnessVariationDb = Math.sqrt(variance);
  }

  // Compression likelihood combines low crest factor + flat short-term variation + hot LUFS
  let compressionLikelihood = 0;
  if (integratedLufs > -50) {
    const crestScore = crestFactorDb < 7.5 ? Math.min(1, (7.5 - crestFactorDb) / 4.5) : 0;
    const varScore =
      shortTermBlocks.length >= 2 && loudnessVariationDb < 2.5
        ? Math.min(1, (2.5 - loudnessVariationDb) / 2.0)
        : 0;
    const hotScore = integratedLufs > -11 ? Math.min(1, (integratedLufs + 11) / 5) : 0;
    compressionLikelihood = Math.min(1, 0.5 * crestScore + 0.3 * varScore + 0.2 * hotScore);
  }

  return {
    integratedLufs,
    shortTermLufsMin,
    shortTermLufsMax,
    loudnessVariationDb,
    compressionLikelihood,
  };
}
