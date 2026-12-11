import type { WaveformMipLevel, WaveformMipmap } from '../types/audio.ts';

export const DEFAULT_MIP_BUCKETS = [64, 512, 4096] as const;

export function buildMipLevel(channels: readonly Float32Array[], bucketSize: number): WaveformMipLevel {
  const length = channels[0]?.length ?? 0;
  const numBuckets = Math.max(1, Math.ceil(length / bucketSize));
  const levelChannels = channels.map((channel) => {
    const out = new Float32Array(numBuckets * 2);
    for (let b = 0; b < numBuckets; b++) {
      const start = b * bucketSize;
      const end = Math.min(length, start + bucketSize);
      let min = Infinity;
      let max = -Infinity;
      for (let i = start; i < end; i++) {
        const s = channel[i];
        if (s < min) min = s;
        if (s > max) max = s;
      }
      if (!Number.isFinite(min)) min = 0;
      if (!Number.isFinite(max)) max = 0;
      out[b * 2] = min;
      out[b * 2 + 1] = max;
    }
    return out;
  });

  return {
    bucketSize,
    channels: levelChannels,
  };
}

export function computeWaveformMipmap(
  channels: readonly Float32Array[],
  sampleRate: number,
  buckets: readonly number[] = DEFAULT_MIP_BUCKETS,
): WaveformMipmap {
  const lengthSamples = channels[0]?.length ?? 0;
  const levels = buckets.map((bucketSize) => buildMipLevel(channels, bucketSize));
  return {
    lengthSamples,
    sampleRate,
    channelCount: channels.length,
    levels,
  };
}

export function selectMipLevel(mipmap: WaveformMipmap, samplesPerPixel: number): WaveformMipLevel {
  let chosen = mipmap.levels[0];
  for (const level of mipmap.levels) {
    if (level.bucketSize <= samplesPerPixel) {
      chosen = level;
    } else {
      break;
    }
  }
  return chosen;
}
