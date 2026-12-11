export interface SectionLevelerParams {
  maxGainDb: number; // 0..4.5
  smoothBalance: boolean;
}

/**
 * Smooth Section-to-Section Level & Stereo Balance Stabilizer.
 * Evaluates overlapping 1.0s windows at 0.5s steps across non-silent segments and
 * applies a linearly interpolated gain & L/R balance envelope to smooth abrupt
 * AI generation window jumps without compressing micro-transients.
 */
export function applySectionLeveler(
  channels: Float32Array[],
  sampleRate: number,
  params: SectionLevelerParams,
): void {
  const numChannels = channels.length;
  const length = channels[0]?.length ?? 0;
  if (numChannels === 0 || length === 0) return;

  const stepSamples = Math.max(1, Math.round(sampleRate * 0.5));
  const winSamples = stepSamples * 2; // 1.0s overlapping window
  const numSteps = Math.ceil(length / stepSamples);
  if (numSteps < 2) return;

  const winRmsDb = new Float32Array(numSteps);
  const winImbalanceDb = new Float32Array(numSteps);
  const activeRms: number[] = [];

  for (let w = 0; w < numSteps; w++) {
    const center = w * stepSamples;
    const start = Math.max(0, center - (winSamples >> 1));
    const end = Math.min(length, start + winSamples);
    const count = Math.max(1, end - start);
    let sumL = 0;
    let sumR = 0;
    for (let i = start; i < end; i++) {
      const l = channels[0][i];
      sumL += l * l;
      if (numChannels >= 2) {
        const r = channels[1][i];
        sumR += r * r;
      }
    }
    const meanSq = numChannels >= 2 ? (sumL + sumR) / (2 * count) : sumL / count;
    const rmsDb = meanSq > 1e-12 ? 10 * Math.log10(meanSq) : -120;
    winRmsDb[w] = rmsDb;
    if (rmsDb > -48) {
      activeRms.push(rmsDb);
    }
    if (numChannels >= 2 && rmsDb > -48) {
      const lDb = sumL / count > 1e-12 ? 10 * Math.log10(sumL / count) : -120;
      const rDb = sumR / count > 1e-12 ? 10 * Math.log10(sumR / count) : -120;
      winImbalanceDb[w] = Math.max(-6, Math.min(6, lDb - rDb));
    }
  }

  if (activeRms.length < 2) return;
  activeRms.sort((a, b) => a - b);
  const medianRmsDb = activeRms[Math.floor(activeRms.length / 2)];
  const maxGainDb = Math.max(0, Math.min(4.5, params.maxGainDb));

  const targetLeftGain = new Float32Array(numSteps).fill(1);
  const targetRightGain = new Float32Array(numSteps).fill(1);

  for (let w = 0; w < numSteps; w++) {
    if (winRmsDb[w] <= -48) continue;
    const diffDb = (medianRmsDb - winRmsDb[w]) * 0.7;
    const clampedGainDb = Math.max(-maxGainDb, Math.min(maxGainDb, diffDb));
    const baseGain = Math.pow(10, clampedGainDb / 20);

    if (numChannels >= 2 && params.smoothBalance && Math.abs(winImbalanceDb[w]) > 0.6) {
      const balCorr = Math.max(-3, Math.min(3, winImbalanceDb[w] * 0.6));
      targetLeftGain[w] = baseGain * Math.pow(10, -balCorr / 40);
      targetRightGain[w] = baseGain * Math.pow(10, balCorr / 40);
    } else {
      targetLeftGain[w] = baseGain;
      targetRightGain[w] = baseGain;
    }
  }

  for (let i = 0; i < length; i++) {
    const pos = i / stepSamples;
    const w0 = Math.max(0, Math.min(numSteps - 1, Math.floor(pos)));
    const w1 = Math.max(0, Math.min(numSteps - 1, w0 + 1));
    const frac = Math.max(0, Math.min(1, pos - w0));

    const gL = targetLeftGain[w0] * (1 - frac) + targetLeftGain[w1] * frac;
    channels[0][i] *= gL;

    if (numChannels >= 2) {
      const gR = targetRightGain[w0] * (1 - frac) + targetRightGain[w1] * frac;
      channels[1][i] *= gR;
    }
  }
}
