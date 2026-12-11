import type { PcmBufferSet } from '../audio/bufferRegistry.ts';
import type { PlaybackStatus, TimeSelection } from '../types/audio.ts';
import { getMonitorProfile, type MonitorProfileId } from './monitorProfiles.ts';
import { computePlaybackCursor, resolvePlaybackBounds } from './transportClock.ts';

export type ListenTarget = 'original' | 'refined' | 'delta';

interface ActiveGraph {
  originalSource: AudioBufferSourceNode;
  refinedSource: AudioBufferSourceNode | null;
  deltaSource: AudioBufferSourceNode | null;
  originalGain: GainNode;
  refinedGain: GainNode;
  deltaGain: GainNode;
  masterGain: GainNode;
  monitorNodes: BiquadFilterNode[];
}

class TransportEngine {
  private ctx: AudioContext | null = null;
  private originalBuffer: AudioBuffer | null = null;
  private refinedBuffer: AudioBuffer | null = null;
  private deltaBuffer: AudioBuffer | null = null;
  private graph: ActiveGraph | null = null;

  private status: PlaybackStatus = 'stopped';
  private target: ListenTarget = 'original';
  private monitorProfileId: MonitorProfileId = 'flat';
  private volume = 0.85;
  private durationSec = 0;
  private anchorOffsetSec = 0;
  private anchorContextTimeSec = 0;
  private pausedAtSec = 0;
  private selection: TimeSelection | null = null;
  private loopSelection = false;
  private loudnessTrimDb = 0;
  private loudnessMatchEnabled = false;
  private rafId: number | null = null;
  private onTickCallback: ((timeSec: number, status: PlaybackStatus) => void) | null = null;

  private ensureContext(): AudioContext {
    if (!this.ctx || this.ctx.state === 'closed') {
      this.ctx = new AudioContext();
    }
    return this.ctx;
  }

  private toAudioBuffer(ctx: AudioContext, pcm: PcmBufferSet): AudioBuffer {
    const buffer = ctx.createBuffer(pcm.channelCount, pcm.lengthSamples, pcm.sampleRate);
    for (let ch = 0; ch < pcm.channelCount; ch++) {
      buffer.copyToChannel(new Float32Array(pcm.channels[ch]), ch);
    }
    return buffer;
  }

  setOnTick(cb: (timeSec: number, status: PlaybackStatus) => void): void {
    this.onTickCallback = cb;
  }

  loadOriginal(pcm: PcmBufferSet): void {
    this.stop();
    const ctx = this.ensureContext();
    this.originalBuffer = this.toAudioBuffer(ctx, pcm);
    this.refinedBuffer = null;
    this.deltaBuffer = null;
    this.durationSec = this.originalBuffer.duration;
    this.pausedAtSec = 0;
    this.anchorOffsetSec = 0;
    this.target = 'original';
  }

  loadRefined(pcm: PcmBufferSet | null, loudnessTrimDb = 0): void {
    const wasPlaying = this.status === 'playing';
    const currentPos = this.getCurrentTime();
    this.loudnessTrimDb = loudnessTrimDb;

    if (!pcm) {
      this.refinedBuffer = null;
      this.deltaBuffer = null;
      this.target = 'original';
      if (wasPlaying) {
        void this.play(currentPos);
      }
      return;
    }

    const ctx = this.ensureContext();
    this.refinedBuffer = this.toAudioBuffer(ctx, pcm);

    if (this.originalBuffer) {
      const chCount = Math.min(this.originalBuffer.numberOfChannels, this.refinedBuffer.numberOfChannels);
      const len = Math.min(this.originalBuffer.length, this.refinedBuffer.length);
      const delta = ctx.createBuffer(chCount, len, this.originalBuffer.sampleRate);
      for (let ch = 0; ch < chCount; ch++) {
        const origCh = this.originalBuffer.getChannelData(ch);
        const refCh = this.refinedBuffer.getChannelData(ch);
        const outCh = delta.getChannelData(ch);
        for (let i = 0; i < len; i++) {
          outCh[i] = origCh[i] - refCh[i];
        }
      }
      this.deltaBuffer = delta;
    } else {
      this.deltaBuffer = null;
    }

    if (wasPlaying) {
      void this.play(currentPos);
    }
  }

  setLoudnessMatch(enabled: boolean, trimDb?: number): void {
    this.loudnessMatchEnabled = enabled;
    if (typeof trimDb === 'number') {
      this.loudnessTrimDb = trimDb;
    }
    this.applyGains();
  }

  setSelection(selection: TimeSelection | null, loopSelection: boolean): void {
    const wasPlaying = this.status === 'playing';
    const current = this.getCurrentTime();
    this.selection = selection;
    this.loopSelection = loopSelection;
    if (wasPlaying) {
      const bounds = resolvePlaybackBounds(this.durationSec, selection, loopSelection);
      const nextPos =
        current >= bounds.startSec && current < bounds.endSec ? current : bounds.startSec;
      void this.play(nextPos);
    }
  }

  setVolume(vol: number): void {
    this.volume = Math.max(0, Math.min(1, vol));
    if (this.graph && this.ctx) {
      this.graph.masterGain.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.015);
    }
  }

  setMonitorProfile(profileId: MonitorProfileId): void {
    this.monitorProfileId = profileId;
    if (this.status === 'playing') {
      const current = this.getCurrentTime();
      void this.play(current);
    }
  }

  setListenTarget(target: ListenTarget): void {
    if (target === 'refined' && this.refinedBuffer) {
      this.target = 'refined';
    } else if (target === 'delta' && this.deltaBuffer) {
      this.target = 'delta';
    } else {
      this.target = 'original';
    }
    this.applyGains();
  }

  private applyGains(): void {
    if (!this.graph || !this.ctx) return;
    const now = this.ctx.currentTime;
    const fadeSec = 0.018;
    const playRefined = this.target === 'refined' && this.refinedBuffer !== null;
    const playDelta = this.target === 'delta' && this.deltaBuffer !== null;
    const playOriginal = !playRefined && !playDelta;
    const refinedTrimGain =
      this.loudnessMatchEnabled && playRefined ? Math.pow(10, this.loudnessTrimDb / 20) : 1;

    this.graph.originalGain.gain.cancelScheduledValues(now);
    this.graph.refinedGain.gain.cancelScheduledValues(now);
    this.graph.deltaGain.gain.cancelScheduledValues(now);

    this.graph.originalGain.gain.setValueAtTime(this.graph.originalGain.gain.value, now);
    this.graph.refinedGain.gain.setValueAtTime(this.graph.refinedGain.gain.value, now);
    this.graph.deltaGain.gain.setValueAtTime(this.graph.deltaGain.gain.value, now);

    this.graph.originalGain.gain.linearRampToValueAtTime(playOriginal ? 1 : 0, now + fadeSec);
    this.graph.refinedGain.gain.linearRampToValueAtTime(
      playRefined ? Math.min(2, refinedTrimGain) : 0,
      now + fadeSec,
    );
    this.graph.deltaGain.gain.linearRampToValueAtTime(playDelta ? 1 : 0, now + fadeSec);
  }

  private teardownGraph(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (!this.graph) return;
    const {
      originalSource,
      refinedSource,
      deltaSource,
      originalGain,
      refinedGain,
      deltaGain,
      masterGain,
      monitorNodes,
    } = this.graph;
    originalSource.onended = null;
    try {
      originalSource.stop();
    } catch {
      // Ignore if already stopped
    }
    originalSource.disconnect();

    for (const src of [refinedSource, deltaSource]) {
      if (src) {
        src.onended = null;
        try {
          src.stop();
        } catch {
          // Ignore if already stopped
        }
        src.disconnect();
      }
    }

    originalGain.disconnect();
    refinedGain.disconnect();
    deltaGain.disconnect();
    masterGain.disconnect();
    for (const node of monitorNodes) {
      node.disconnect();
    }
    this.graph = null;
  }

  async play(fromSec?: number): Promise<void> {
    if (!this.originalBuffer) return;

    const ctx = this.ensureContext();
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }

    // Strict cleanup prevents overlapping sources on rapid play/seek/A-B operations.
    this.teardownGraph();

    const bounds = resolvePlaybackBounds(this.durationSec, this.selection, this.loopSelection);
    let offset = typeof fromSec === 'number' ? fromSec : this.pausedAtSec;
    if (offset < bounds.startSec || offset >= bounds.endSec) {
      offset = bounds.startSec;
    }

    const originalSource = ctx.createBufferSource();
    originalSource.buffer = this.originalBuffer;

    const originalGain = ctx.createGain();
    const refinedGain = ctx.createGain();
    const deltaGain = ctx.createGain();
    const masterGain = ctx.createGain();
    masterGain.gain.value = this.volume;

    const playRefined = this.target === 'refined' && this.refinedBuffer !== null;
    const playDelta = this.target === 'delta' && this.deltaBuffer !== null;
    const playOriginal = !playRefined && !playDelta;
    const refinedTrimGain =
      this.loudnessMatchEnabled && playRefined ? Math.pow(10, this.loudnessTrimDb / 20) : 1;

    originalGain.gain.value = playOriginal ? 1 : 0;
    refinedGain.gain.value = playRefined ? Math.min(2, refinedTrimGain) : 0;
    deltaGain.gain.value = playDelta ? 1 : 0;

    const profile = getMonitorProfile(this.monitorProfileId);
    const monitorNodes: BiquadFilterNode[] = profile.filters.map((spec) => {
      const node = ctx.createBiquadFilter();
      node.type = spec.type;
      node.frequency.value = spec.frequencyHz;
      node.Q.value = spec.q;
      node.gain.value = spec.gainDb;
      return node;
    });

    originalSource.connect(originalGain);
    originalGain.connect(masterGain);

    let tail: AudioNode = masterGain;
    for (const node of monitorNodes) {
      tail.connect(node);
      tail = node;
    }
    tail.connect(ctx.destination);

    let refinedSource: AudioBufferSourceNode | null = null;
    if (this.refinedBuffer) {
      refinedSource = ctx.createBufferSource();
      refinedSource.buffer = this.refinedBuffer;
      refinedSource.connect(refinedGain);
      refinedGain.connect(masterGain);
    }

    let deltaSource: AudioBufferSourceNode | null = null;
    if (this.deltaBuffer) {
      deltaSource = ctx.createBufferSource();
      deltaSource.buffer = this.deltaBuffer;
      deltaSource.connect(deltaGain);
      deltaGain.connect(masterGain);
    }

    if (bounds.loop) {
      originalSource.loop = true;
      originalSource.loopStart = bounds.startSec;
      originalSource.loopEnd = bounds.endSec;
      for (const src of [refinedSource, deltaSource]) {
        if (src) {
          src.loop = true;
          src.loopStart = bounds.startSec;
          src.loopEnd = bounds.endSec;
        }
      }
    }

    this.graph = {
      originalSource,
      refinedSource,
      deltaSource,
      originalGain,
      refinedGain,
      deltaGain,
      masterGain,
      monitorNodes,
    };

    const startAt = ctx.currentTime + 0.01;
    this.anchorOffsetSec = offset;
    this.anchorContextTimeSec = startAt;
    this.status = 'playing';

    if (bounds.loop) {
      originalSource.start(startAt, offset);
      refinedSource?.start(startAt, offset);
      deltaSource?.start(startAt, offset);
    } else {
      const playDur = Math.max(0.01, bounds.endSec - offset);
      originalSource.start(startAt, offset, playDur);
      refinedSource?.start(startAt, offset, playDur);
      deltaSource?.start(startAt, offset, playDur);
      originalSource.onended = () => {
        if (this.graph?.originalSource === originalSource && this.status === 'playing') {
          this.stop();
        }
      };
    }

    this.startClockLoop();
  }

  pause(): void {
    if (this.status !== 'playing') return;
    this.pausedAtSec = this.getCurrentTime();
    this.teardownGraph();
    this.status = 'paused';
    this.onTickCallback?.(this.pausedAtSec, 'paused');
  }

  stop(): void {
    this.teardownGraph();
    const resetPos =
      this.selection && this.selection.endSec > this.selection.startSec
        ? this.selection.startSec
        : 0;
    this.pausedAtSec = resetPos;
    this.anchorOffsetSec = resetPos;
    this.status = 'stopped';
    this.onTickCallback?.(resetPos, 'stopped');
  }

  seek(timeSec: number): void {
    const clamped = Math.max(0, Math.min(this.durationSec, timeSec));
    if (this.status === 'playing') {
      void this.play(clamped);
    } else {
      this.pausedAtSec = clamped;
      this.anchorOffsetSec = clamped;
      this.onTickCallback?.(clamped, this.status);
    }
  }

  getCurrentTime(): number {
    if (this.status !== 'playing' || !this.ctx) {
      return this.pausedAtSec;
    }
    const bounds = resolvePlaybackBounds(this.durationSec, this.selection, this.loopSelection);
    const cursor = computePlaybackCursor(
      this.anchorOffsetSec,
      this.anchorContextTimeSec,
      this.ctx.currentTime,
      bounds,
    );
    return cursor.timeSec;
  }

  getStatus(): PlaybackStatus {
    return this.status;
  }

  private startClockLoop(): void {
    const tick = () => {
      if (this.status !== 'playing') return;
      const current = this.getCurrentTime();
      this.onTickCallback?.(current, 'playing');
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }
}

export const transportEngine = new TransportEngine();
