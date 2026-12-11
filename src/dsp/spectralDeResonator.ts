import { createHannWindow, fftInPlace, ifftInPlace } from '../analysis/fft.ts';

export interface SpectralDeResonatorParams {
  sensitivityDb: number; // 4..10
  maxReductionDb: number; // 1..9
  amount: number; // 0..1
}

/**
 * Overlap-Add STFT Spectral De-Resonator (N=2048, hop=512, WOLA=1.5).
 * Targets persistent narrow-band metallic comb resonances in 1.8 kHz .. 11 kHz
 * that exceed their surrounding local spectral median, using temporal + frequency smoothing
 * to avoid underwater/phasiness artifacts.
 */
export function applySpectralDeResonator(
  channels: Float32Array[],
  sampleRate: number,
  params: SpectralDeResonatorParams,
): void {
  const numChannels = channels.length;
  const length = channels[0]?.length ?? 0;
  if (numChannels === 0 || length === 0 || params.amount <= 0.01 || params.maxReductionDb <= 0.1) {
    return;
  }

  const fftSize = 2048;
  const hopSize = 512; // 75% overlap -> sum(w^2) = 1.5 exactly for Hann window
  const wolaNorm = 1 / 1.5;
  const win = createHannWindow(fftSize);
  const halfBins = fftSize >> 1;
  const hzPerBin = sampleRate / fftSize;

  const kMin = Math.max(8, Math.floor(1800 / hzPerBin));
  const kMax = Math.min(halfBins - 10, Math.ceil(11000 / hzPerBin));

  const realCh = Array.from({ length: numChannels }, () => new Float32Array(fftSize));
  const imagCh = Array.from({ length: numChannels }, () => new Float32Array(fftSize));
  const outBuf = Array.from({ length: numChannels }, () => new Float32Array(length + fftSize));

  const combinedMag = new Float32Array(halfBins);
  const gainMask = new Float32Array(halfBins + 1).fill(1);
  const smoothGain = new Float32Array(halfBins + 1).fill(1);
  const smoothedEnv = new Float32Array(halfBins + 1).fill(1);

  const sensitivityDb = Math.max(3.5, Math.min(12, params.sensitivityDb));
  const maxRedDb = Math.max(0.5, Math.min(10, params.maxReductionDb));
  const amount = Math.max(0, Math.min(1, params.amount));

  for (let start = 0; start < length; start += hopSize) {
    // Forward STFT per channel
    for (let ch = 0; ch < numChannels; ch++) {
      const r = realCh[ch];
      const im = imagCh[ch];
      const src = channels[ch];
      r.fill(0);
      im.fill(0);
      const copyLen = Math.min(fftSize, length - start);
      for (let i = 0; i < copyLen; i++) {
        r[i] = src[start + i] * win[i];
      }
      fftInPlace(r, im);
    }

    // Combined stereo-linked magnitude spectrum
    for (let k = 0; k < halfBins; k++) {
      let pSum = 0;
      for (let ch = 0; ch < numChannels; ch++) {
        const re = realCh[ch][k];
        const im = imagCh[ch][k];
        pSum += re * re + im * im;
      }
      combinedMag[k] = Math.sqrt(pSum / numChannels);
    }

    gainMask.fill(1);
    for (let k = kMin; k <= kMax; k++) {
      const magK = combinedMag[k];
      if (magK < 1e-4) continue;

      // Local baseline median across neighboring bins [k-8..k-3] and [k+3..k+8]
      const neighbors: number[] = [];
      for (let d = 3; d <= 8; d++) {
        neighbors.push(combinedMag[k - d], combinedMag[k + d]);
      }
      neighbors.sort((a, b) => a - b);
      const localMed = Math.max(1e-5, neighbors[Math.floor(neighbors.length / 2)]);
      const excessDb = 20 * Math.log10(magK / localMed);

      if (excessDb > sensitivityDb) {
        const cutDb = Math.min(maxRedDb, (excessDb - sensitivityDb) * 0.65);
        gainMask[k] = Math.pow(10, -cutDb / 20);
      }
    }

    // 3-tap frequency smoothing + temporal smoothing across frames prevents musical noise
    for (let k = kMin; k <= kMax; k++) {
      const freqSmoothed = 0.25 * gainMask[k - 1] + 0.5 * gainMask[k] + 0.25 * gainMask[k + 1];
      const coeff = freqSmoothed < smoothedEnv[k] ? 0.55 : 0.85;
      smoothedEnv[k] = coeff * smoothedEnv[k] + (1 - coeff) * freqSmoothed;
      smoothGain[k] = 1 - amount * (1 - smoothedEnv[k]);
    }

    // Apply symmetric real-valued gain mask & Inverse STFT overlap-add
    for (let ch = 0; ch < numChannels; ch++) {
      const r = realCh[ch];
      const im = imagCh[ch];
      for (let k = kMin; k <= kMax; k++) {
        const g = smoothGain[k];
        r[k] *= g;
        im[k] *= g;
        const mirror = fftSize - k;
        r[mirror] *= g;
        im[mirror] *= g;
      }
      ifftInPlace(r, im);
      const dst = outBuf[ch];
      for (let i = 0; i < fftSize; i++) {
        dst[start + i] += r[i] * win[i] * wolaNorm;
      }
    }
  }

  for (let ch = 0; ch < numChannels; ch++) {
    channels[ch].set(outBuf[ch].subarray(0, length));
  }
}
