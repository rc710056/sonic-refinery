/**
 * Intro/Outro Trim, Boundary De-Click, and Musical Fade-In / Fade-Out DSP.
 * Designed for AI-generated tracks (Suno/Udio/Lyria) that frequently include
 * dead tail silence, abrupt start clicks, or chopped endings.
 */

export type FadeCurveType = 'cosine' | 'linear' | 'exp';

export interface TrimFadeConfig {
  enabled: boolean;
  startSec: number;
  endSec: number; // 0 means full track duration
  fadeInSec: number;
  fadeOutSec: number;
  fadeCurve: FadeCurveType;
  deClickMs: number; // 0..25 ms smooth boundary ramp to suppress start/end clicks
}

export function createDefaultTrimFadeConfig(durationSec = 0): TrimFadeConfig {
  return {
    enabled: false,
    startSec: 0,
    endSec: durationSec,
    fadeInSec: 0,
    fadeOutSec: 0,
    fadeCurve: 'cosine',
    deClickMs: 8,
  };
}

function fadeGain(t: number, curve: FadeCurveType): number {
  const clamped = Math.max(0, Math.min(1, t));
  switch (curve) {
    case 'linear':
      return clamped;
    case 'exp':
      return clamped * clamped;
    case 'cosine':
    default:
      return 0.5 - 0.5 * Math.cos(Math.PI * clamped);
  }
}

/**
 * Scan leading and trailing silence (< -58 dBFS RMS in 20 ms blocks) and return
 * conservative suggested trim points preserving ~50 ms pre-attack and ~120 ms tail pad.
 */
export function suggestAutoTrim(
  channels: readonly Float32Array[],
  sampleRate: number,
  thresholdDb = -58,
): { startSec: number; endSec: number; trimmedLeadSec: number; trimmedTailSec: number } {
  const length = channels[0]?.length ?? 0;
  const durationSec = sampleRate > 0 ? length / sampleRate : 0;
  if (length === 0 || sampleRate <= 0) {
    return { startSec: 0, endSec: 0, trimmedLeadSec: 0, trimmedTailSec: 0 };
  }

  const blockSamples = Math.max(64, Math.round(sampleRate * 0.02)); // 20 ms
  const numBlocks = Math.ceil(length / blockSamples);
  const thresholdLin = Math.pow(10, thresholdDb / 20);

  let firstActiveBlock = -1;
  let lastActiveBlock = -1;

  for (let b = 0; b < numBlocks; b++) {
    const start = b * blockSamples;
    const end = Math.min(length, start + blockSamples);
    const count = end - start;
    if (count <= 0) continue;

    let sumSq = 0;
    for (let ch = 0; ch < channels.length; ch++) {
      const data = channels[ch];
      for (let i = start; i < end; i++) {
        const s = data[i];
        sumSq += s * s;
      }
    }
    const rms = Math.sqrt(sumSq / (count * channels.length));
    if (rms >= thresholdLin) {
      if (firstActiveBlock === -1) firstActiveBlock = b;
      lastActiveBlock = b;
    }
  }

  if (firstActiveBlock === -1 || lastActiveBlock === -1) {
    return { startSec: 0, endSec: durationSec, trimmedLeadSec: 0, trimmedTailSec: 0 };
  }

  const leadPadSec = 0.05;
  const tailPadSec = 0.12;
  const rawStart = (firstActiveBlock * blockSamples) / sampleRate;
  const rawEnd = ((lastActiveBlock + 1) * blockSamples) / sampleRate;

  const startSec = Math.max(0, Math.round(Math.max(0, rawStart - leadPadSec) * 100) / 100);
  const endSec = Math.min(
    durationSec,
    Math.round(Math.min(durationSec, rawEnd + tailPadSec) * 100) / 100,
  );

  const safeStart = startSec < 0.04 ? 0 : startSec;
  const safeEnd = durationSec - endSec < 0.04 || endSec <= safeStart + 0.1 ? durationSec : endSec;

  return {
    startSec: safeStart,
    endSec: safeEnd,
    trimmedLeadSec: safeStart,
    trimmedTailSec: Math.max(0, durationSec - safeEnd),
  };
}

/**
 * Pure deterministic trim, boundary de-click, and fade envelope pass.
 * When `config.enabled` is false, returns an untouched shallow copy.
 */
export function applyTrimFadeAndDeClick(
  channels: readonly Float32Array[],
  sampleRate: number,
  config: TrimFadeConfig,
): Float32Array[] {
  if (channels.length === 0 || (channels[0]?.length ?? 0) === 0 || sampleRate <= 0) {
    return channels.map((ch) => new Float32Array(ch));
  }

  const totalSamples = channels[0].length;
  const totalSec = totalSamples / sampleRate;

  if (!config.enabled) {
    return channels.map((ch) => new Float32Array(ch));
  }

  const safeStartSec = Math.max(0, Math.min(totalSec - 0.05, config.startSec));
  const rawEndSec = config.endSec > 0 ? config.endSec : totalSec;
  const safeEndSec = Math.max(safeStartSec + 0.05, Math.min(totalSec, rawEndSec));

  const startIdx = Math.max(0, Math.min(totalSamples - 1, Math.round(safeStartSec * sampleRate)));
  const endIdx = Math.max(startIdx + 1, Math.min(totalSamples, Math.round(safeEndSec * sampleRate)));
  const outLen = endIdx - startIdx;

  const out = channels.map((ch) => new Float32Array(ch.subarray(startIdx, endIdx)));

  const fadeInSamples = Math.min(
    Math.floor(outLen * 0.45),
    Math.max(0, Math.round(config.fadeInSec * sampleRate)),
  );
  const fadeOutSamples = Math.min(
    Math.floor(outLen * 0.45),
    Math.max(0, Math.round(config.fadeOutSec * sampleRate)),
  );
  const deClickSamples = Math.min(
    Math.floor(outLen * 0.1),
    Math.max(0, Math.round((config.deClickMs / 1000) * sampleRate)),
  );

  const effectiveIn = Math.max(fadeInSamples, deClickSamples);
  const effectiveOut = Math.max(fadeOutSamples, deClickSamples);

  for (let ch = 0; ch < out.length; ch++) {
    const data = out[ch];

    // Fade-in or boundary de-click ramp
    if (effectiveIn > 1) {
      const curve: FadeCurveType = fadeInSamples >= deClickSamples ? config.fadeCurve : 'cosine';
      for (let i = 0; i < effectiveIn; i++) {
        data[i] *= fadeGain(i / effectiveIn, curve);
      }
    }

    // Fade-out or trailing de-click ramp
    if (effectiveOut > 1) {
      const curve: FadeCurveType = fadeOutSamples >= deClickSamples ? config.fadeCurve : 'cosine';
      const tailStart = outLen - effectiveOut;
      for (let i = 0; i < effectiveOut; i++) {
        const pos = effectiveOut - 1 - i;
        data[tailStart + i] *= fadeGain(pos / effectiveOut, curve);
      }
    }
  }

  return out;
}
