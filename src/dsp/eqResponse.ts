import type { DspChainConfig } from '../types/dsp.ts';
import { designBiquad, type BiquadCoefficients } from './biquad.ts';

function evalBiquadMagnitude(c: BiquadCoefficients, omega: number): number {
  const cos1 = Math.cos(omega);
  const sin1 = Math.sin(omega);
  const cos2 = Math.cos(2 * omega);
  const sin2 = Math.sin(2 * omega);

  const numRe = c.b0 + c.b1 * cos1 + c.b2 * cos2;
  const numIm = -c.b1 * sin1 - c.b2 * sin2;
  const denRe = 1 + c.a1 * cos1 + c.a2 * cos2;
  const denIm = -c.a1 * sin1 - c.a2 * sin2;

  const numMagSq = numRe * numRe + numIm * numIm;
  const denMagSq = Math.max(1e-18, denRe * denRe + denIm * denIm);
  return Math.sqrt(numMagSq / denMagSq);
}

/**
 * Computes exact combined magnitude response in dB across 48 log-spaced bins (20 Hz .. 20 kHz)
 * for all enabled linear EQ/filter stages in DspChainConfig.
 */
export function computeChainEqResponseDb(
  config: DspChainConfig,
  sampleRate: number,
  numBins = 48,
): number[] {
  const activeFilters: BiquadCoefficients[] = [];

  if (config.highPass.enabled) {
    activeFilters.push(designBiquad('highpass', config.highPass.frequencyHz, sampleRate));
  }
  if (config.lowPass.enabled) {
    activeFilters.push(designBiquad('lowpass', config.lowPass.frequencyHz, sampleRate));
  }
  if (config.parametricEq.enabled) {
    for (const band of config.parametricEq.bands) {
      if (band.enabled && Math.abs(band.gainDb) >= 0.05) {
        activeFilters.push(
          designBiquad(band.type, band.frequencyHz, sampleRate, band.q, band.gainDb),
        );
      }
    }
  }

  const out: number[] = [];
  for (let i = 0; i < numBins; i++) {
    const ratio = i / Math.max(1, numBins - 1);
    const freqHz = 20 * Math.pow(20000 / 20, ratio);
    if (freqHz >= sampleRate * 0.49 || activeFilters.length === 0) {
      out.push(0);
      continue;
    }
    const omega = (2 * Math.PI * freqHz) / sampleRate;
    let totalMag = 1;
    for (const c of activeFilters) {
      totalMag *= evalBiquadMagnitude(c, omega);
    }
    out.push(20 * Math.log10(Math.max(1e-4, totalMag)));
  }

  return out;
}
