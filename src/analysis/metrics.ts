import type { AmplitudeMetrics, ClippedRegion } from '../types/analysis.ts';
import { linearToDb, powerToDb } from './fft.ts';

const CLIP_THRESHOLD = 0.999;
const MIN_CLIP_RUN = 3;

export function analyzeAmplitude(
  channels: readonly Float32Array[],
  sampleRate: number,
): AmplitudeMetrics {
  const numChannels = channels.length;
  const length = channels[0]?.length ?? 0;

  if (numChannels === 0 || length === 0) {
    return {
      samplePeakLinear: 0,
      samplePeakDb: -120,
      truePeakApproxDb: -120,
      rmsDb: -120,
      crestFactorDb: 0,
      dcOffset: 0,
      clippedSampleCount: 0,
      clippedRegions: [],
      isDigitalSilence: true,
    };
  }

  let samplePeakLinear = 0;
  let truePeakLinear = 0;
  let totalSumSq = 0;
  let totalSum = 0;
  let clippedSampleCount = 0;
  const clippedRegions: ClippedRegion[] = [];

  for (let ch = 0; ch < numChannels; ch++) {
    const data = channels[ch];
    let runStart = -1;
    let runPeak = 0;

    for (let i = 0; i < length; i++) {
      const s = data[i];
      const absS = Math.abs(s);

      if (absS > samplePeakLinear) samplePeakLinear = absS;
      if (absS > truePeakLinear) truePeakLinear = absS;

      totalSumSq += s * s;
      totalSum += s;

      // 4x Catmull-Rom cubic inter-sample peak approximation on interior samples
      if (i >= 1 && i < length - 2) {
        const y0 = data[i - 1];
        const y1 = s;
        const y2 = data[i + 1];
        const y3 = data[i + 2];
        // Quick guard: only evaluate cubic sub-samples when adjacent peaks exceed 0.5
        if (Math.abs(y1) > 0.5 || Math.abs(y2) > 0.5) {
          for (let phase = 1; phase <= 3; phase++) {
            const t = phase * 0.25;
            const t2 = t * t;
            const t3 = t2 * t;
            const interp =
              0.5 *
              (2 * y1 +
                (-y0 + y2) * t +
                (2 * y0 - 5 * y1 + 4 * y2 - y3) * t2 +
                (-y0 + 3 * y1 - 3 * y2 + y3) * t3);
            const absInterp = Math.abs(interp);
            if (absInterp > truePeakLinear) {
              truePeakLinear = absInterp;
            }
          }
        }
      }

      if (absS >= CLIP_THRESHOLD) {
        clippedSampleCount++;
        if (runStart === -1) {
          runStart = i;
          runPeak = absS;
        } else if (absS > runPeak) {
          runPeak = absS;
        }
      } else if (runStart !== -1) {
        if (i - runStart >= MIN_CLIP_RUN) {
          clippedRegions.push({
            startSec: runStart / sampleRate,
            endSec: i / sampleRate,
            peakLinear: runPeak,
            channel: ch,
          });
        }
        runStart = -1;
        runPeak = 0;
      }
    }

    if (runStart !== -1 && length - runStart >= MIN_CLIP_RUN) {
      clippedRegions.push({
        startSec: runStart / sampleRate,
        endSec: length / sampleRate,
        peakLinear: runPeak,
        channel: ch,
      });
    }
  }

  const totalSamples = length * numChannels;
  const meanSquare = totalSumSq / totalSamples;
  const dcOffset = totalSum / totalSamples;
  const samplePeakDb = linearToDb(samplePeakLinear);
  const truePeakApproxDb = linearToDb(truePeakLinear);
  const rmsDb = powerToDb(meanSquare);
  const isDigitalSilence = samplePeakLinear < 1e-6 || rmsDb <= -95;
  const crestFactorDb = isDigitalSilence ? 0 : Math.max(0, samplePeakDb - rmsDb);

  // Merge/cap reported clipped regions to keep diagnostic payload bounded on heavily distorted tracks
  clippedRegions.sort((a, b) => a.startSec - b.startSec);

  return {
    samplePeakLinear,
    samplePeakDb,
    truePeakApproxDb,
    rmsDb,
    crestFactorDb,
    dcOffset,
    clippedSampleCount,
    clippedRegions: clippedRegions.slice(0, 64),
    isDigitalSilence,
  };
}
