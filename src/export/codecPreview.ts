import { transcodeWavWithFfmpeg } from './ffmpegBridge.ts';
import { encodeMp3OffThread } from './mp3Encoder.ts';
import { encodeWavBuffer } from './wavEncoder.ts';

export type LossyPreviewCodec = 'mp3_128' | 'aac_128';

export interface LossyCodecPreviewResult {
  codec: LossyPreviewCodec;
  codecLabel: string;
  sliceStartSec: number;
  sliceDurationSec: number;
  preCodecPeakDb: number;
  postCodecPeakDb: number;
  peakOvershootDb: number; // positive means lossy compression raised true peak (ISP clipping risk)
  blobUrl: string;
  encodedBytes: number;
  warningNote: string;
}

function measurePeakDb(channels: readonly Float32Array[]): number {
  let maxAbs = 0;
  for (let ch = 0; ch < channels.length; ch++) {
    const arr = channels[ch];
    for (let i = 0; i < arr.length; i++) {
      const a = Math.abs(arr[i]);
      if (a > maxAbs) maxAbs = a;
    }
  }
  return maxAbs > 1e-6 ? 20 * Math.log10(maxAbs) : -120;
}

/**
 * Audition how lossy 128 kbps streaming transcoding alters high-frequency AI shimmer and peaks.
 * - `mp3_128`: Runs 100% locally offline via LAME worker.
 * - `aac_128`: Uses FFmpeg WASM AAC 128 kbps (simulating Spotify/Apple/YouTube AAC codecs).
 */
export async function renderLossyCodecPreview(
  refinedChannels: readonly Float32Array[],
  sampleRate: number,
  codec: LossyPreviewCodec,
  startSec = 0,
  windowDurationSec = 18,
  onProgress?: (stage: string, pct: number) => void,
): Promise<LossyCodecPreviewResult> {
  const totalSamples = refinedChannels[0]?.length ?? 0;
  if (totalSamples === 0 || sampleRate <= 0) {
    throw new Error('No rendered audio available to preview.');
  }

  const totalSec = totalSamples / sampleRate;
  const clampedStartSec = Math.max(0, Math.min(Math.max(0, totalSec - 2), startSec));
  const startIdx = Math.round(clampedStartSec * sampleRate);
  const lenSamples = Math.min(totalSamples - startIdx, Math.round(windowDurationSec * sampleRate));
  const sliceChannels = refinedChannels.map((ch) => ch.subarray(startIdx, startIdx + lenSamples).slice());

  const preCodecPeakDb = measurePeakDb(sliceChannels);
  const actualDurSec = lenSamples / sampleRate;

  let encoded: Uint8Array;
  let mime: string;
  let codecLabel: string;

  if (codec === 'aac_128') {
    onProgress?.('Preparing 128k AAC slice', 20);
    const wavBytes = encodeWavBuffer(sliceChannels, sampleRate, 24);
    encoded = await transcodeWavWithFfmpeg(wavBytes, 'm4a', { aacKbps: 128 }, undefined, onProgress);
    mime = 'audio/mp4';
    codecLabel = '128 kbps AAC (Streaming Simulation)';
  } else {
    onProgress?.('Encoding 128k MP3 lossy stream offline', 30);
    const rateSafe = sampleRate === 44100 || sampleRate === 48000 || sampleRate === 32000 ? sampleRate : 44100;
    encoded = await encodeMp3OffThread(sliceChannels, rateSafe, 128);
    mime = 'audio/mpeg';
    codecLabel = '128 kbps MP3 Lossy Simulation (Offline)';
  }

  // Decode back via Web Audio API to inspect post-codec peak overshoot
  const ab = new ArrayBuffer(encoded.byteLength);
  new Uint8Array(ab).set(encoded);
  const blob = new Blob([ab], { type: mime });
  const blobUrl = URL.createObjectURL(blob);

  const ctx = new AudioContext();
  let postCodecPeakDb = preCodecPeakDb;
  try {
    const decoded = await ctx.decodeAudioData(ab.slice(0));
    const decodedChs: Float32Array[] = [];
    for (let ch = 0; ch < decoded.numberOfChannels; ch++) {
      decodedChs.push(decoded.getChannelData(ch));
    }
    postCodecPeakDb = measurePeakDb(decodedChs);
  } finally {
    await ctx.close().catch(() => undefined);
  }

  const peakOvershootDb = Math.round((postCodecPeakDb - preCodecPeakDb) * 100) / 100;
  let warningNote: string;
  if (postCodecPeakDb > -0.15) {
    warningNote = `Inter-sample overshoot pushed peak to ${postCodecPeakDb.toFixed(2)} dBFS (+${Math.max(0, peakOvershootDb).toFixed(2)} dB). Set Output Ceiling to -1.0 dBFS before release.`;
  } else if (peakOvershootDb > 0.35) {
    warningNote = `Lossy codec added +${peakOvershootDb.toFixed(2)} dB transient overshoot (${preCodecPeakDb.toFixed(2)} -> ${postCodecPeakDb.toFixed(2)} dBFS). Still safely below 0 dBFS.`;
  } else {
    warningNote = `Translates cleanly through lossy streaming compression (${postCodecPeakDb.toFixed(2)} dBFS post-codec peak).`;
  }

  onProgress?.('Ready', 100);
  return {
    codec,
    codecLabel,
    sliceStartSec: clampedStartSec,
    sliceDurationSec: actualDurSec,
    preCodecPeakDb,
    postCodecPeakDb,
    peakOvershootDb,
    blobUrl,
    encodedBytes: encoded.byteLength,
    warningNote,
  };
}
