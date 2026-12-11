import type { BandEnergyDb, SpectralMetrics } from '../types/analysis.ts';
import { createHannWindow, fftInPlace, powerToDb } from './fft.ts';

export interface FrameSpectralResult {
  bandPowerSums: Float64Array; // 7 bands
  centroidNumer: number;
  centroidDenom: number;
  spectralFlux: number;
  highBandPeakiness: number;
}

const NUM_SPECTRUM_BINS = 48;
const LOG_MIN_HZ = 20;
const LOG_MAX_HZ = 20000;

function freqToLogBin(freqHz: number): number {
  if (freqHz < LOG_MIN_HZ || freqHz >= LOG_MAX_HZ) return -1;
  const ratio = Math.log(freqHz / LOG_MIN_HZ) / Math.log(LOG_MAX_HZ / LOG_MIN_HZ);
  return Math.min(NUM_SPECTRUM_BINS - 1, Math.max(0, Math.floor(ratio * NUM_SPECTRUM_BINS)));
}

const BAND_EDGES_HZ: readonly [number, number][] = [
  [20, 60],
  [60, 200],
  [200, 500],
  [500, 2000],
  [2000, 6000],
  [6000, 10000],
  [10000, 20000],
];

export function mixDownMono(channels: readonly Float32Array[]): Float32Array {
  const length = channels[0]?.length ?? 0;
  if (channels.length === 0 || length === 0) return new Float32Array(0);
  if (channels.length === 1) return channels[0];
  const mono = new Float32Array(length);
  const scale = 1 / Math.min(2, channels.length);
  const c0 = channels[0];
  const c1 = channels[1];
  for (let i = 0; i < length; i++) {
    mono[i] = (c0[i] + c1[i]) * scale;
  }
  return mono;
}

export function analyzeSpectralRange(
  mono: Float32Array,
  sampleRate: number,
  startSample: number,
  endSample: number,
  fftSize: 2048 | 4096,
): SpectralMetrics {
  const span = endSample - startSample;
  if (span <= 0 || mono.length === 0) {
    return emptySpectralMetrics();
  }

  const effectiveFft = fftSize;
  const hopSize = effectiveFft >> 1;
  const win = createHannWindow(effectiveFft);
  let winSqSum = 0;
  for (let i = 0; i < effectiveFft; i++) {
    winSqSum += win[i] * win[i];
  }
  const powerScale = 2 / (effectiveFft * winSqSum);
  const hzPerBin = sampleRate / effectiveFft;
  const halfBins = effectiveFft >> 1;

  const real = new Float32Array(effectiveFft);
  const imag = new Float32Array(effectiveFft);
  const mag = new Float32Array(halfBins);
  const prevMagNorm = new Float32Array(halfBins);

  const bandPowerAccum = new Float64Array(7);
  const logCurveAccum = new Float64Array(NUM_SPECTRUM_BINS);
  const avgBinPowerAccum = new Float64Array(halfBins);
  let rumble15_30Accum = 0;
  let musicalSub30_65Accum = 0;
  let ref1to4kAccum = 0;
  let totalCentroidNumer = 0;
  let totalCentroidDenom = 0;
  let fluxSum = 0;
  let fluxFrames = 0;
  let activeFrames = 0;
  let peakinessAccum = 0;
  let peakinessFrames = 0;
  let hasPrevFrame = false;

  const frameCount = Math.max(1, Math.floor((span - effectiveFft) / hopSize) + 1);

  for (let f = 0; f < frameCount; f++) {
    const frameStart = startSample + f * hopSize;
    real.fill(0);
    imag.fill(0);

    let frameEnergy = 0;
    const copyLen = Math.min(effectiveFft, endSample - frameStart);
    for (let i = 0; i < copyLen; i++) {
      const s = mono[frameStart + i];
      frameEnergy += s * s;
      real[i] = s * win[i];
    }
    const frameRms = Math.sqrt(frameEnergy / Math.max(1, copyLen));
    // Skip near-silent frames so noise floor doesn't distort centroid/harshness ratios
    if (frameRms < 1e-4) {
      hasPrevFrame = false;
      continue;
    }

    fftInPlace(real, imag);
    activeFrames++;

    let frameMagSqSum = 0;
    let frameCentroidNumer = 0;
    let frameCentroidDenom = 0;
    let highBandMax = 0;
    let highBandSum = 0;
    let highBandBins = 0;

    for (let k = 1; k < halfBins; k++) {
      const freq = k * hzPerBin;
      if (freq > sampleRate * 0.49) break;

      const re = real[k];
      const im = imag[k];
      const magSq = re * re + im * im;
      const p = magSq * powerScale;
      const m = Math.sqrt(p);
      mag[k] = m;
      frameMagSqSum += p;

      if (freq >= 20 && freq <= 20000) {
        frameCentroidNumer += freq * p;
        frameCentroidDenom += p;
      }

      for (let b = 0; b < 7; b++) {
        if (freq >= BAND_EDGES_HZ[b][0] && freq < BAND_EDGES_HZ[b][1]) {
          bandPowerAccum[b] += p;
          break;
        }
      }

      const logBin = freqToLogBin(freq);
      if (logBin >= 0) {
        logCurveAccum[logBin] += p;
      }
      avgBinPowerAccum[k] += p;

      if (freq >= 15 && freq < 30) {
        rumble15_30Accum += p;
      }
      if (freq >= 30 && freq < 65) {
        musicalSub30_65Accum += p;
      }

      if (freq >= 1000 && freq < 4000) {
        ref1to4kAccum += p;
      }

      if (freq >= 5000 && freq <= 10000) {
        if (m > highBandMax) highBandMax = m;
        highBandSum += m;
        highBandBins++;
      }
    }

    totalCentroidNumer += frameCentroidNumer;
    totalCentroidDenom += frameCentroidDenom;

    if (highBandBins > 0 && highBandSum > 1e-8) {
      const highMean = highBandSum / highBandBins;
      peakinessAccum += highBandMax / highMean;
      peakinessFrames++;
    }

    const normFactor = Math.sqrt(frameMagSqSum);
    if (normFactor > 1e-9) {
      if (hasPrevFrame) {
        let diffSq = 0;
        for (let k = 1; k < halfBins; k++) {
          const curNorm = mag[k] / normFactor;
          const d = curNorm - prevMagNorm[k];
          if (d > 0) diffSq += d * d;
          prevMagNorm[k] = curNorm;
        }
        fluxSum += Math.sqrt(diffSq);
        fluxFrames++;
      } else {
        for (let k = 1; k < halfBins; k++) {
          prevMagNorm[k] = mag[k] / normFactor;
        }
        hasPrevFrame = true;
      }
    }
  }

  if (activeFrames === 0) {
    return emptySpectralMetrics();
  }

  const avgBandPowers = Array.from(bandPowerAccum, (v) => v / activeFrames);
  const bandsDb: BandEnergyDb = {
    subBass20_60: powerToDb(avgBandPowers[0]),
    bass60_200: powerToDb(avgBandPowers[1]),
    lowMid200_500: powerToDb(avgBandPowers[2]),
    mid500_2k: powerToDb(avgBandPowers[3]),
    highMid2k_6k: powerToDb(avgBandPowers[4]),
    presence6k_10k: powerToDb(avgBandPowers[5]),
    air10k_20k: powerToDb(avgBandPowers[6]),
  };

  const ref1to4kDb = powerToDb(ref1to4kAccum / activeFrames);
  const spectralCentroidHz =
    totalCentroidDenom > 1e-12 ? totalCentroidNumer / totalCentroidDenom : 0;
  const spectralFluxMean = fluxFrames > 0 ? fluxSum / fluxFrames : 0;
  const highBandPeakiness = peakinessFrames > 0 ? peakinessAccum / peakinessFrames : 0;

  // Relative buildup indices (compared against neighbor or core midrange reference)
  const coreMidRef = Math.max(-90, (bandsDb.mid500_2k + bandsDb.bass60_200) * 0.5);
  const lowBuildupDb = bandsDb.subBass20_60 - bandsDb.mid500_2k;
  const midBuildupDb = bandsDb.lowMid200_500 - coreMidRef;
  const harshnessDb = bandsDb.presence6k_10k - Math.max(-90, ref1to4kDb);
  const sibilanceIndex = Math.max(0, harshnessDb * 0.4 + (highBandPeakiness - 1.5) * 0.6);
  const lowSideAvg = (bandsDb.bass60_200 + bandsDb.lowMid200_500) * 0.5;
  const highSideAvg = (bandsDb.highMid2k_6k + bandsDb.presence6k_10k) * 0.5;
  const tonalTiltDb = highSideAvg - lowSideAvg;

  const spectrumCurveDb = Array.from(logCurveAccum, (v) => powerToDb(v / activeFrames));

  // Detect narrow-band metallic comb resonances (2.2 kHz .. 10.5 kHz) exceeding local neighbors by >= 6.5 dB
  const avgBinDb = new Float32Array(halfBins);
  for (let k = 1; k < halfBins; k++) {
    avgBinDb[k] = powerToDb(avgBinPowerAccum[k] / activeFrames);
  }
  const candidates: Array<{ freq: number; excessDb: number }> = [];
  const kStart = Math.max(14, Math.floor(2200 / hzPerBin));
  const kEnd = Math.min(halfBins - 14, Math.ceil(10500 / hzPerBin));
  for (let k = kStart; k <= kEnd; k++) {
    const val = avgBinDb[k];
    if (val < -58) continue;
    if (
      val < avgBinDb[k - 1] ||
      val < avgBinDb[k + 1] ||
      val < avgBinDb[k - 2] ||
      val < avgBinDb[k + 2]
    ) {
      continue;
    }
    const neigh: number[] = [];
    for (let d = 4; d <= 12; d++) {
      neigh.push(avgBinDb[k - d], avgBinDb[k + d]);
    }
    neigh.sort((a, b) => a - b);
    const med = neigh[Math.floor(neigh.length / 2)];
    const excessDb = val - med;
    if (excessDb >= 6.5) {
      candidates.push({ freq: Math.round(k * hzPerBin), excessDb });
    }
  }
  candidates.sort((a, b) => b.excessDb - a.excessDb);
  const resonancePeaksHz: number[] = [];
  let resonanceSeverityDb = 0;
  for (const c of candidates) {
    if (resonancePeaksHz.every((f) => Math.abs(f - c.freq) > 180)) {
      resonancePeaksHz.push(c.freq);
      if (c.excessDb > resonanceSeverityDb) resonanceSeverityDb = c.excessDb;
      if (resonancePeaksHz.length >= 6) break;
    }
  }

  // Detect codec bandwidth drop-off knee above 8 kHz
  let effectiveBandwidthHz = Math.min(20000, Math.round(sampleRate * 0.45));
  const bwThreshDb = bandsDb.mid500_2k - 32;
  for (let b = 38; b < NUM_SPECTRUM_BINS; b++) {
    const tailQuiet = spectrumCurveDb.slice(b).every((v) => v < bwThreshDb);
    if (tailQuiet && bandsDb.mid500_2k > -60) {
      effectiveBandwidthHz = Math.round(
        LOG_MIN_HZ * Math.pow(LOG_MAX_HZ / LOG_MIN_HZ, b / NUM_SPECTRUM_BINS),
      );
      break;
    }
  }

  const rumble15_30HzDb = powerToDb(rumble15_30Accum / activeFrames);
  const musicalSub30_65HzDb = powerToDb(musicalSub30_65Accum / activeFrames);

  return {
    bandsDb,
    rumble15_30HzDb,
    musicalSub30_65HzDb,
    spectrumCurveDb,
    spectralCentroidHz,
    spectralFluxMean,
    lowBuildupDb,
    midBuildupDb,
    harshnessDb,
    sibilanceIndex,
    tonalTiltDb,
    highBandPeakiness,
    resonancePeaksHz,
    resonanceSeverityDb,
    effectiveBandwidthHz,
  };
}

export function emptySpectralMetrics(): SpectralMetrics {
  return {
    bandsDb: {
      subBass20_60: -120,
      bass60_200: -120,
      lowMid200_500: -120,
      mid500_2k: -120,
      highMid2k_6k: -120,
      presence6k_10k: -120,
      air10k_20k: -120,
    },
    rumble15_30HzDb: -120,
    musicalSub30_65HzDb: -120,
    spectrumCurveDb: new Array<number>(NUM_SPECTRUM_BINS).fill(-120),
    spectralCentroidHz: 0,
    spectralFluxMean: 0,
    lowBuildupDb: 0,
    midBuildupDb: 0,
    harshnessDb: 0,
    sibilanceIndex: 0,
    tonalTiltDb: 0,
    highBandPeakiness: 0,
    resonancePeaksHz: [],
    resonanceSeverityDb: 0,
    effectiveBandwidthHz: 20000,
  };
}
