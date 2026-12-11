import type { AudioFormat } from '../types/audio.ts';

export const MAX_FILE_SIZE_BYTES = 250 * 1024 * 1024; // 250 MB hard cap
export const WARN_FILE_SIZE_BYTES = 100 * 1024 * 1024; // 100 MB warning
export const MIN_DURATION_SEC = 0.05;
export const WARN_DURATION_SEC = 10 * 60; // 10 minutes
export const MAX_DURATION_SEC = 20 * 60; // 20 minutes
export const MAX_PCM_BYTES = 450 * 1024 * 1024; // ~450 MB decoded PCM safety limit

const EXTENSION_FORMAT_MAP: Record<string, AudioFormat> = {
  '.wav': 'wav',
  '.wave': 'wav',
  '.mp3': 'mp3',
  '.flac': 'flac',
  '.m4a': 'm4a',
  '.aac': 'm4a',
};

const MIME_FORMAT_MAP: Record<string, AudioFormat> = {
  'audio/wav': 'wav',
  'audio/wave': 'wav',
  'audio/x-wav': 'wav',
  'audio/vnd.wave': 'wav',
  'audio/mpeg': 'mp3',
  'audio/mp3': 'mp3',
  'audio/flac': 'flac',
  'audio/x-flac': 'flac',
  'audio/mp4': 'm4a',
  'audio/m4a': 'm4a',
  'audio/x-m4a': 'm4a',
  'audio/aac': 'm4a',
};

export interface FileValidationResult {
  valid: boolean;
  format?: AudioFormat;
  error?: string;
  warnings: string[];
}

export function detectFormatFromHeader(bytes: Uint8Array): AudioFormat | null {
  if (bytes.length < 4) return null;

  // RIFF....WAVE
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 && // R
    bytes[1] === 0x49 && // I
    bytes[2] === 0x46 && // F
    bytes[3] === 0x46 && // F
    bytes[8] === 0x57 && // W
    bytes[9] === 0x41 && // A
    bytes[10] === 0x56 && // V
    bytes[11] === 0x45 // E
  ) {
    return 'wav';
  }

  // fLaC
  if (
    bytes[0] === 0x66 &&
    bytes[1] === 0x4c &&
    bytes[2] === 0x61 &&
    bytes[3] === 0x43
  ) {
    return 'flac';
  }

  // ID3 tag header (MP3)
  if (bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) {
    return 'mp3';
  }

  // ISO Base Media File Format (M4A / MP4 / AAC container): "ftyp" at offset 4
  if (
    bytes.length >= 12 &&
    bytes[4] === 0x66 && // f
    bytes[5] === 0x74 && // t
    bytes[6] === 0x79 && // y
    bytes[7] === 0x70 // p
  ) {
    return 'm4a';
  }

  // Raw MPEG audio frame sync (11 set bits: 0xFF followed by 0xE0..0xFF, excluding 0xFF 0xFF invalid layer/version)
  if (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0 && (bytes[1] & 0x06) !== 0) {
    return 'mp3';
  }

  return null;
}

export function inferDeclaredFormat(fileName: string, mimeType: string): AudioFormat | null {
  const lower = fileName.toLowerCase();
  for (const [ext, fmt] of Object.entries(EXTENSION_FORMAT_MAP)) {
    if (lower.endsWith(ext)) {
      return fmt;
    }
  }
  const normalizedMime = mimeType.toLowerCase().split(';')[0].trim();
  return MIME_FORMAT_MAP[normalizedMime] ?? null;
}

export function validateAudioFileMeta(
  fileName: string,
  fileSizeBytes: number,
  mimeType: string,
  headerBytes: Uint8Array,
): FileValidationResult {
  const warnings: string[] = [];

  if (!fileName || fileSizeBytes <= 0) {
    return { valid: false, error: 'The selected file is empty (0 bytes).', warnings };
  }

  if (fileSizeBytes > MAX_FILE_SIZE_BYTES) {
    const mb = (fileSizeBytes / (1024 * 1024)).toFixed(1);
    return {
      valid: false,
      error: `File size (${mb} MB) exceeds the 250 MB browser memory safety limit.`,
      warnings,
    };
  }

  if (fileSizeBytes > WARN_FILE_SIZE_BYTES) {
    const mb = (fileSizeBytes / (1024 * 1024)).toFixed(1);
    warnings.push(`Large file (${mb} MB): analysis and rendering may take a few seconds.`);
  }

  const declared = inferDeclaredFormat(fileName, mimeType);
  const detected = detectFormatFromHeader(headerBytes);

  if (!declared && !detected) {
    return {
      valid: false,
      error: 'Unsupported file format. Please import an MP3, WAV, or FLAC audio file.',
      warnings,
    };
  }

  if (declared && detected && declared !== detected) {
    return {
      valid: false,
      error: `File header indicates ${detected.toUpperCase()}, which does not match extension/type (${declared.toUpperCase()}).`,
      warnings,
    };
  }

  if (!detected) {
    return {
      valid: false,
      error: `File does not contain a valid ${declared?.toUpperCase() ?? 'audio'} header and may be corrupted.`,
      warnings,
    };
  }

  return { valid: true, format: detected, warnings };
}

export function validateDecodedAudio(
  durationSec: number,
  sampleRate: number,
  channelCount: number,
  lengthSamples: number,
): { valid: boolean; error?: string; warnings: string[]; estimatedPcmBytes: number } {
  const warnings: string[] = [];
  const estimatedPcmBytes = lengthSamples * channelCount * 4;

  if (!Number.isFinite(durationSec) || durationSec < MIN_DURATION_SEC || lengthSamples <= 0) {
    return {
      valid: false,
      error: `Decoded audio is too short (${durationSec.toFixed(3)}s). Minimum supported length is ${MIN_DURATION_SEC}s.`,
      warnings,
      estimatedPcmBytes,
    };
  }

  if (channelCount < 1 || channelCount > 8) {
    return {
      valid: false,
      error: `Unsupported channel count (${channelCount}). Only mono through 8-channel audio is supported.`,
      warnings,
      estimatedPcmBytes,
    };
  }

  if (sampleRate < 8000 || sampleRate > 192000) {
    return {
      valid: false,
      error: `Unsupported sample rate (${sampleRate} Hz).`,
      warnings,
      estimatedPcmBytes,
    };
  }

  if (durationSec > MAX_DURATION_SEC || estimatedPcmBytes > MAX_PCM_BYTES) {
    const mins = (durationSec / 60).toFixed(1);
    return {
      valid: false,
      error: `Decoded audio (${mins} min, ${(estimatedPcmBytes / (1024 * 1024)).toFixed(0)} MB PCM) exceeds browser memory limits.`,
      warnings,
      estimatedPcmBytes,
    };
  }

  if (durationSec > WARN_DURATION_SEC) {
    warnings.push(
      `Long track (${(durationSec / 60).toFixed(1)} min): offline DSP rendering may take several seconds.`,
    );
  }

  if (channelCount > 2) {
    warnings.push(
      `Multi-channel audio (${channelCount} ch): stereo diagnostics evaluate channels 1 & 2.`,
    );
  }

  return { valid: true, warnings, estimatedPcmBytes };
}
