export type AudioFormat = 'wav' | 'mp3' | 'flac' | 'm4a';

export type ImportStatus =
  | 'idle'
  | 'validating'
  | 'decoding'
  | 'waveform'
  | 'analyzing'
  | 'ready'
  | 'error';

export type PlaybackStatus = 'stopped' | 'playing' | 'paused';

export interface AudioMetadata {
  id: string;
  fileName: string;
  format: AudioFormat;
  fileSizeBytes: number;
  durationSec: number;
  sampleRate: number;
  channelCount: number;
  lengthSamples: number;
  estimatedPcmBytes: number;
  warnings: string[];
}

export interface WaveformMipLevel {
  bucketSize: number;
  /** Interleaved [min, max, min, max, ...] per channel */
  channels: Float32Array[];
}

export interface WaveformMipmap {
  lengthSamples: number;
  sampleRate: number;
  channelCount: number;
  levels: WaveformMipLevel[];
}

export interface TimeSelection {
  startSec: number;
  endSec: number;
}
