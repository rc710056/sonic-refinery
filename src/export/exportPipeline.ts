import { detectFormatFromHeader } from '../audio/importValidator.ts';
import { LookaheadLimiter } from '../dsp/dynamics.ts';
import { renderChainOffThread } from '../dsp/renderOffThread.ts';
import { applyTrimFadeAndDeClick, type TrimFadeConfig } from '../dsp/trimAndFade.ts';
import type { DspChainConfig } from '../types/dsp.ts';
import { transcodeWavWithFfmpeg } from './ffmpegBridge.ts';
import { writeMp3Id3Tags, type ReleaseMetadata } from './id3Metadata.ts';
import { encodeMp3OffThread } from './mp3Encoder.ts';
import { encodeWavBuffer, type WavBitDepth } from './wavEncoder.ts';

export type ExportFormat = 'wav' | 'mp3' | 'flac' | 'm4a';

export interface ExportOptions {
  format: ExportFormat;
  wavBitDepth: WavBitDepth;
  mp3Kbps: 192 | 256 | 320;
  aacKbps?: 192 | 256 | 320;
  targetSampleRate: number | 'original';
  peakCeilingDb: number; // e.g. -1.0, -0.5, -0.2
  baseFileName: string;
  trimFade?: TrimFadeConfig;
  releaseMetadata?: ReleaseMetadata;
}

export interface VerifiedExportArtifact {
  blob: Blob;
  objectUrl: string;
  fileName: string;
  format: ExportFormat;
  fileSizeBytes: number;
  sampleRate: number;
  channelCount: number;
  durationSec: number;
  verifiedPlayable: boolean;
  verifiedPeakDb: number;
}

async function resampleChannels(
  channels: readonly Float32Array[],
  fromRate: number,
  toRate: number,
): Promise<Float32Array[]> {
  if (fromRate === toRate || channels.length === 0) {
    return channels.map((ch) => new Float32Array(ch));
  }

  const length = channels[0].length;
  const targetLength = Math.max(1, Math.round((length * toRate) / fromRate));
  const offline = new OfflineAudioContext(channels.length, targetLength, toRate);
  const srcBuffer = offline.createBuffer(channels.length, length, fromRate);
  for (let ch = 0; ch < channels.length; ch++) {
    srcBuffer.copyToChannel(new Float32Array(channels[ch]), ch);
  }
  const srcNode = offline.createBufferSource();
  srcNode.buffer = srcBuffer;
  srcNode.connect(offline.destination);
  srcNode.start(0);

  const rendered = await offline.startRendering();
  const out: Float32Array[] = [];
  for (let ch = 0; ch < rendered.numberOfChannels; ch++) {
    out.push(new Float32Array(rendered.getChannelData(ch)));
  }
  return out;
}

function enforceOutputPeakCeiling(
  channels: Float32Array[],
  sampleRate: number,
  ceilingDb: number,
): void {
  const numChannels = channels.length;
  const length = channels[0]?.length ?? 0;
  if (numChannels === 0 || length === 0) return;

  const limiter = new LookaheadLimiter(numChannels, sampleRate, 3);
  const delay = limiter.lookaheadSamples;
  const paddedLen = length + delay;
  const padded = channels.map((ch) => {
    const p = new Float32Array(paddedLen);
    p.set(ch, 0);
    return p;
  });

  const blockSize = 2048;
  for (let start = 0; start < paddedLen; start += blockSize) {
    const len = Math.min(blockSize, paddedLen - start);
    const views = padded.map((ch) => ch.subarray(start, start + len));
    limiter.process(views, len, { ceilingDb, releaseMs: 50 });
  }

  for (let ch = 0; ch < numChannels; ch++) {
    channels[ch].set(padded[ch].subarray(delay, delay + length));
  }
}

export async function runVerifiedExport(
  sourceChannels: readonly Float32Array[],
  sourceSampleRate: number,
  dspChain: DspChainConfig,
  options: ExportOptions,
  onProgress?: (stage: string, percent: number) => void,
): Promise<VerifiedExportArtifact> {
  onProgress?.('Rendering DSP chain', 10);
  const rendered = await renderChainOffThread(
    sourceChannels,
    sourceSampleRate,
    dspChain,
    undefined,
    (p) => onProgress?.('Rendering DSP chain', 10 + Math.round(p * 0.35)),
  );

  const targetRate =
    options.targetSampleRate === 'original' ? sourceSampleRate : options.targetSampleRate;

  onProgress?.('Sample rate & peak ceiling', 48);
  let resampled = await resampleChannels(rendered.channels, sourceSampleRate, targetRate);
  enforceOutputPeakCeiling(resampled, targetRate, options.peakCeilingDb);

  if (options.trimFade?.enabled) {
    onProgress?.('Applying intro/outro trim & fades', 54);
    resampled = applyTrimFadeAndDeClick(resampled, targetRate, options.trimFade);
  }

  let encodedBytes: Uint8Array;
  let mimeType: string;
  let encodedSampleRate = targetRate;
  if (options.format === 'mp3') {
    onProgress?.('Encoding MP3 frames', 60);
    const mp3SafeRate =
      targetRate === 44100 || targetRate === 48000 || targetRate === 32000 ? targetRate : 44100;
    encodedSampleRate = mp3SafeRate;
    const mp3Input =
      mp3SafeRate === targetRate
        ? resampled
        : await resampleChannels(resampled, targetRate, mp3SafeRate);
    encodedBytes = await encodeMp3OffThread(mp3Input, mp3SafeRate, options.mp3Kbps, (p) =>
      onProgress?.('Encoding MP3 frames', 60 + Math.round(p * 0.22)),
    );
    if (options.releaseMetadata) {
      onProgress?.('Embedding ID3 cover & metadata', 85);
      encodedBytes = writeMp3Id3Tags(encodedBytes, options.releaseMetadata);
    }
    mimeType = 'audio/mpeg';
  } else if (options.format === 'flac' || options.format === 'm4a') {
    onProgress?.(`Preparing lossless PCM for ${options.format.toUpperCase()}`, 58);
    const tempWav = encodeWavBuffer(
      resampled,
      targetRate,
      options.wavBitDepth === 32 ? 24 : options.wavBitDepth,
    );
    encodedBytes = await transcodeWavWithFfmpeg(
      tempWav,
      options.format,
      {
        aacKbps: options.aacKbps ?? 256,
        wavBitDepth: options.wavBitDepth === 16 ? 16 : 24,
      },
      options.releaseMetadata,
      onProgress,
    );
    mimeType = options.format === 'flac' ? 'audio/flac' : 'audio/mp4';
  } else {
    onProgress?.('Writing RIFF/WAVE container', 70);
    encodedBytes = encodeWavBuffer(resampled, targetRate, options.wavBitDepth);
    mimeType = 'audio/wav';
  }

  onProgress?.('Verifying exported audio', 90);
  const detectedFmt = detectFormatFromHeader(encodedBytes.subarray(0, 16));
  if (detectedFmt !== options.format) {
    throw new Error(`Export verification failed: invalid ${options.format.toUpperCase()} header.`);
  }

  const blobBuffer = new ArrayBuffer(encodedBytes.byteLength);
  new Uint8Array(blobBuffer).set(encodedBytes);
  const blob = new Blob([blobBuffer], { type: mimeType });

  let verifyCtx: AudioContext;
  try {
    verifyCtx = new AudioContext({ sampleRate: encodedSampleRate });
  } catch {
    verifyCtx = new AudioContext();
  }
  let decoded: AudioBuffer;
  try {
    decoded = await verifyCtx.decodeAudioData(blobBuffer.slice(0));
  } catch (err) {
    throw new Error(
      `Exported ${options.format.toUpperCase()} failed browser decode verification: ${err instanceof Error ? err.message : String(err)}`,
    );
  } finally {
    await verifyCtx.close().catch(() => undefined);
  }

  let peak = 0;
  for (let ch = 0; ch < decoded.numberOfChannels; ch++) {
    const d = decoded.getChannelData(ch);
    for (let i = 0; i < d.length; i++) {
      const a = Math.abs(d[i]);
      if (a > peak) peak = a;
    }
  }
  const verifiedPeakDb = peak > 1e-6 ? 20 * Math.log10(peak) : -120;

  const cleanBase = options.baseFileName.replace(/\.[^.]+$/, '') || 'refined-audio';
  const fileName = `${cleanBase}-refined.${options.format}`;
  const objectUrl = URL.createObjectURL(blob);

  onProgress?.('Complete', 100);

  return {
    blob,
    objectUrl,
    fileName,
    format: options.format,
    fileSizeBytes: blob.size,
    sampleRate: encodedSampleRate,
    channelCount: decoded.numberOfChannels,
    durationSec: decoded.duration,
    verifiedPlayable: decoded.length > 0 && decoded.duration > 0,
    verifiedPeakDb,
  };
}
