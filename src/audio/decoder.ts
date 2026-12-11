import type { AudioMetadata, WaveformMipmap } from '../types/audio.ts';
import { validateAudioFileMeta, validateDecodedAudio } from './importValidator.ts';

export interface DecodedAudioResult {
  metadata: AudioMetadata;
  channels: Float32Array[];
}

export async function decodeAudioFile(file: File): Promise<DecodedAudioResult> {
  const headerSlice = await file.slice(0, 64).arrayBuffer();
  const headerBytes = new Uint8Array(headerSlice);
  const metaValidation = validateAudioFileMeta(file.name, file.size, file.type, headerBytes);

  if (!metaValidation.valid || !metaValidation.format) {
    throw new Error(metaValidation.error ?? 'Invalid audio file.');
  }

  const arrayBuffer = await file.arrayBuffer();

  // Create a temporary AudioContext for decoding; close immediately afterward so hardware audio handles aren't leaked.
  const decodeCtx = new AudioContext();
  let audioBuffer: AudioBuffer;
  try {
    audioBuffer = await decodeCtx.decodeAudioData(arrayBuffer);
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    throw new Error(
      `Browser could not decode ${metaValidation.format.toUpperCase()} audio (${detail || 'unsupported codec variant or corrupted stream'}).`,
    );
  } finally {
    await decodeCtx.close().catch(() => undefined);
  }

  const decodedValidation = validateDecodedAudio(
    audioBuffer.duration,
    audioBuffer.sampleRate,
    audioBuffer.numberOfChannels,
    audioBuffer.length,
  );

  if (!decodedValidation.valid) {
    throw new Error(decodedValidation.error ?? 'Decoded audio failed validation.');
  }

  const channels: Float32Array[] = [];
  for (let ch = 0; ch < audioBuffer.numberOfChannels; ch++) {
    channels.push(new Float32Array(audioBuffer.getChannelData(ch)));
  }

  const metadata: AudioMetadata = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    fileName: file.name,
    format: metaValidation.format,
    fileSizeBytes: file.size,
    durationSec: audioBuffer.duration,
    sampleRate: audioBuffer.sampleRate,
    channelCount: audioBuffer.numberOfChannels,
    lengthSamples: audioBuffer.length,
    estimatedPcmBytes: decodedValidation.estimatedPcmBytes,
    warnings: [...metaValidation.warnings, ...decodedValidation.warnings],
  };

  return { metadata, channels };
}

export function generateWaveformMipmapOffThread(
  channels: readonly Float32Array[],
  sampleRate: number,
): Promise<WaveformMipmap> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('../workers/waveform.worker.ts', import.meta.url), {
      type: 'module',
    });

    // Clone channel views once to transfer safely without detaching original bufferRegistry buffers
    const copies = channels.map((ch) => new Float32Array(ch));
    const transfers = copies.map((ch) => ch.buffer);

    worker.onmessage = (event: MessageEvent<WaveformMipmap>) => {
      worker.terminate();
      resolve(event.data);
    };

    worker.onerror = (err) => {
      worker.terminate();
      reject(new Error(`Waveform generation failed: ${err.message}`));
    };

    worker.postMessage({ channels: copies, sampleRate }, transfers);
  });
}
