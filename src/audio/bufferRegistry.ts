import { processAndSumStems } from '../stems/stemMixProcessor.ts';
import type { StemMixConfig, StemSet } from '../stems/stemTypes.ts';
import type { AudioMetadata, WaveformMipmap } from '../types/audio.ts';

export interface PcmBufferSet {
  sampleRate: number;
  lengthSamples: number;
  channelCount: number;
  /** Immutable channel arrays */
  channels: readonly Float32Array[];
}

class BufferRegistry {
  private original: PcmBufferSet | null = null;
  private processed: PcmBufferSet | null = null;
  private metadata: AudioMetadata | null = null;
  private originalMipmap: WaveformMipmap | null = null;
  private processedMipmap: WaveformMipmap | null = null;
  private stems: StemSet | null = null;

  setOriginal(metadata: AudioMetadata, channels: Float32Array[]): PcmBufferSet {
    // Freeze array references and clone into fresh Float32Arrays so external callers cannot mutate original PCM.
    const immutableChannels = channels.map((ch) => new Float32Array(ch));
    this.original = {
      sampleRate: metadata.sampleRate,
      lengthSamples: metadata.lengthSamples,
      channelCount: metadata.channelCount,
      channels: Object.freeze(immutableChannels),
    };
    this.metadata = metadata;
    this.processed = null;
    this.originalMipmap = null;
    this.processedMipmap = null;
    this.stems = null;
    return this.original;
  }

  getOriginal(): PcmBufferSet | null {
    return this.original;
  }

  cloneOriginalChannels(): Float32Array[] {
    if (!this.original) return [];
    return this.original.channels.map((ch) => new Float32Array(ch));
  }

  setStems(stems: StemSet | null): void {
    this.stems = stems;
  }

  getStems(): StemSet | null {
    return this.stems;
  }

  /**
   * Return stem-re-summed base audio when Stem Mix Mode is active and stems exist,
   * otherwise return the immutable original channels.
   */
  getBaseChannelsForProcessing(stemConfig: StemMixConfig): readonly Float32Array[] {
    if (!this.original) return [];
    if (stemConfig.enabled && this.stems) {
      return processAndSumStems(this.stems, stemConfig);
    }
    return this.original.channels;
  }

  setProcessed(channels: Float32Array[], sampleRate: number): PcmBufferSet {
    const lengthSamples = channels[0]?.length ?? 0;
    this.processed = {
      sampleRate,
      lengthSamples,
      channelCount: channels.length,
      channels: Object.freeze(channels),
    };
    return this.processed;
  }

  getProcessed(): PcmBufferSet | null {
    return this.processed;
  }

  clearProcessed(): void {
    this.processed = null;
    this.processedMipmap = null;
  }

  getMetadata(): AudioMetadata | null {
    return this.metadata;
  }

  setOriginalMipmap(mipmap: WaveformMipmap): void {
    this.originalMipmap = mipmap;
  }

  getOriginalMipmap(): WaveformMipmap | null {
    return this.originalMipmap;
  }

  setProcessedMipmap(mipmap: WaveformMipmap): void {
    this.processedMipmap = mipmap;
  }

  getProcessedMipmap(): WaveformMipmap | null {
    return this.processedMipmap;
  }

  clearAll(): void {
    this.original = null;
    this.processed = null;
    this.metadata = null;
    this.originalMipmap = null;
    this.processedMipmap = null;
    this.stems = null;
  }
}

export const bufferRegistry = new BufferRegistry();
