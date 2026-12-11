import type { ExportFormat } from './exportPipeline.ts';
import type { WavBitDepth } from './wavEncoder.ts';

export function estimateExportFileSizeBytes(params: {
  format: ExportFormat;
  wavBitDepth: WavBitDepth;
  mp3Kbps: 192 | 256 | 320;
  aacKbps?: 192 | 256 | 320;
  durationSec: number;
  sourceSampleRate: number;
  targetSampleRate: number | 'original';
  channelCount: number;
}): number {
  const rate =
    params.targetSampleRate === 'original' ? params.sourceSampleRate : params.targetSampleRate;
  const channels = Math.max(1, params.channelCount);

  if (params.format === 'wav') {
    const numSamples = Math.round(params.durationSec * rate);
    const bytesPerSample = params.wavBitDepth === 32 ? 4 : params.wavBitDepth === 24 ? 3 : 2;
    return 44 + numSamples * channels * bytesPerSample;
  }

  if (params.format === 'flac') {
    // Typical lossless FLAC music compression averages ~58% of uncompressed PCM
    const numSamples = Math.round(params.durationSec * rate);
    const bytesPerSample = params.wavBitDepth === 16 ? 2 : 3;
    return Math.round(numSamples * channels * bytesPerSample * 0.58) + 8192;
  }

  if (params.format === 'm4a') {
    const kbps = params.aacKbps ?? 256;
    return Math.round(((kbps * 1000) / 8) * params.durationSec) + 4096;
  }

  // MP3 CBR estimate: bitrate (kbps * 1000 bits/sec) / 8 * duration + ID3/frame padding
  return Math.round(((params.mp3Kbps * 1000) / 8) * params.durationSec) + 2048;
}
