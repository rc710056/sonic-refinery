import { create } from 'zustand';
import {
  runMusicalAnalysisOffThread,
  type MusicalAnalysisReport,
} from '../analysis/musicalAnalysis.ts';
import {
  buildReferenceMatchDspPatch,
  type ReferenceTrackSummary,
} from '../analysis/referenceMatcher.ts';
import { runAnalysisOffThread } from '../analysis/runAnalysisOffThread.ts';
import {
  computePlatformGainTrimDeltaDb,
  type StreamingPlatformId,
} from '../analysis/streamingTargets.ts';
import { bufferRegistry } from '../audio/bufferRegistry.ts';
import { decodeAudioFile, generateWaveformMipmapOffThread } from '../audio/decoder.ts';
import { runDiagnostics } from '../diagnostics/diagnosticEngine.ts';
import {
  buildAdaptiveProposal,
  buildCleanNeutralPreset,
  type AdaptiveProposal,
} from '../dsp/adaptiveEngine.ts';
import {
  detectProcessingDegradation,
  type DegradationWarning,
} from '../dsp/degradationDetector.ts';
import {
  applyMusicalBalancePatch,
  buildMasteringProfile,
  type MasteringProfileId,
  type MusicalBalanceState,
} from '../dsp/masteringProfiles.ts';
import { renderChainOffThread } from '../dsp/renderOffThread.ts';
import {
  createDefaultTrimFadeConfig,
  suggestAutoTrim,
  type TrimFadeConfig,
} from '../dsp/trimAndFade.ts';
import {
  createEmptyReleaseMetadata,
  extractImportedMetadata,
  type ReleaseMetadata,
} from '../export/id3Metadata.ts';
import type { MonitorProfileId } from '../playback/monitorProfiles.ts';
import { transportEngine, type ListenTarget } from '../playback/transportEngine.ts';
import { separateWithDemucsOnnx } from '../stems/demucsOnnxRunner.ts';
import { separateStemsHpssOffThread } from '../stems/runStemsOffThread.ts';
import {
  createDefaultStemMixConfig,
  type StemEngineId,
  type StemMixConfig,
} from '../stems/stemTypes.ts';
import type { AnalysisConfig, AnalysisReport, SegmentIntervalSec } from '../types/analysis.ts';
import type {
  AudioMetadata,
  ImportStatus,
  PlaybackStatus,
  TimeSelection,
} from '../types/audio.ts';
import type { DiagnosticIssue } from '../types/diagnostics.ts';
import {
  createDefaultDspChain,
  type DspChainConfig,
  type DspModuleId,
} from '../types/dsp.ts';

export type StudioView = 'studio' | 'analysis' | 'compare';
export type ConsoleTab =
  | 'master'
  | 'eq'
  | 'dynamics'
  | 'stereo'
  | 'stems'
  | 'prepublish'
  | 'export';

export interface SavedDspPreset {
  id: string;
  name: string;
  createdAt: string;
  chain: DspChainConfig;
}

const PRESET_STORAGE_KEY = 'sonic-refinery-presets-v1';

function loadPresetsFromStorage(): SavedDspPreset[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(PRESET_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function savePresetsToStorage(presets: SavedDspPreset[]): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(PRESET_STORAGE_KEY, JSON.stringify(presets));
    }
  } catch {
    // Ignore storage quota errors
  }
}

function cloneChain(c: DspChainConfig): DspChainConfig {
  return structuredClone(c);
}

export function computeLoudnessMatchTrimDb(
  original: AnalysisReport | null,
  refined: AnalysisReport | null,
): number {
  if (!original || !refined) return 0;
  const origLufs = original.loudness.integratedLufs;
  const refLufs = refined.loudness.integratedLufs;
  if (origLufs <= -70 || refLufs <= -70) return 0;
  return Math.max(-12, Math.min(12, origLufs - refLufs));
}

export interface StudioState {
  importStatus: ImportStatus;
  importError: string | null;
  analysisProgress: number;
  metadata: AudioMetadata | null;
  waveformRevision: number;

  analysisConfig: AnalysisConfig;
  originalAnalysis: AnalysisReport | null;
  refinedAnalysis: AnalysisReport | null;
  musicalAnalysis: MusicalAnalysisReport | null;
  diagnostics: DiagnosticIssue[];

  trimFade: TrimFadeConfig;
  releaseMetadata: ReleaseMetadata;
  referenceTrack: ReferenceTrackSummary | null;
  referenceLoading: boolean;
  referenceError: string | null;

  stemStatus: 'idle' | 'separating' | 'ready' | 'error';
  stemProgress: number;
  stemStatusText: string;
  stemError: string | null;
  stemEngine: StemEngineId | null;
  stemNotes: string[];
  stemMix: StemMixConfig;

  dspChain: DspChainConfig;
  adaptiveProposal: AdaptiveProposal | null;
  activeProfileId: MasteringProfileId | null;
  monitorProfileId: MonitorProfileId;
  degradationWarnings: DegradationWarning[];
  savedConfigs: SavedDspPreset[];
  activeConsoleTab: ConsoleTab;
  undoStack: DspChainConfig[];
  redoStack: DspChainConfig[];
  soloModule: DspModuleId | null;
  isRendering: boolean;
  renderProgress: number;
  renderError: string | null;
  loudnessMatchEnabled: boolean;
  loudnessMatchTrimDb: number;

  playbackStatus: PlaybackStatus;
  currentTimeSec: number;
  volume: number;
  selection: TimeSelection | null;
  loopSelection: boolean;
  listenTarget: ListenTarget;
  activeView: StudioView;

  importFile: (file: File) => Promise<void>;
  reanalyzeOriginal: (intervalSec?: SegmentIntervalSec) => Promise<void>;
  setDiagnosticStatus: (id: string, status: DiagnosticIssue['status']) => void;
  applyDiagnosticIssue: (id: string) => Promise<void>;
  runAdaptiveRefinement: () => Promise<void>;
  runCleanNeutralPreset: () => Promise<void>;
  applyMasteringProfile: (profileId: MasteringProfileId) => Promise<void>;
  updateMusicalBalance: (patch: Partial<MusicalBalanceState>) => void;
  setMonitorProfile: (profileId: MonitorProfileId) => void;
  setActiveConsoleTab: (tab: ConsoleTab) => void;
  saveConfigPreset: (name: string) => void;
  loadConfigPreset: (id: string) => Promise<void>;
  deleteConfigPreset: (id: string) => void;
  previewSegment: (startSec: number, endSec: number, target?: ListenTarget) => Promise<void>;

  updateDspChain: (
    updater: (prev: DspChainConfig) => DspChainConfig,
    options?: { recordUndo?: boolean; immediate?: boolean },
  ) => void;
  replaceDspChain: (next: DspChainConfig, recordUndo?: boolean) => Promise<void>;
  undoDsp: () => Promise<void>;
  redoDsp: () => Promise<void>;
  resetModule: (moduleId: DspModuleId) => Promise<void>;
  resetAllDsp: () => Promise<void>;
  toggleSoloModule: (moduleId: DspModuleId) => Promise<void>;
  setLoudnessMatchEnabled: (enabled: boolean) => void;
  renderNow: () => Promise<void>;

  clearTrack: () => void;
  togglePlayPause: () => Promise<void>;
  stopPlayback: () => void;
  seekTo: (timeSec: number) => void;
  setVolume: (vol: number) => void;
  setSelection: (selection: TimeSelection | null) => void;
  setLoopSelection: (loop: boolean) => void;
  setListenTarget: (target: ListenTarget) => void;
  setActiveView: (view: StudioView) => void;

  updateTrimFade: (patch: Partial<TrimFadeConfig>) => void;
  autoSuggestTrim: () => void;
  updateReleaseMetadata: (patch: Partial<ReleaseMetadata>) => void;
  loadReferenceFile: (file: File) => Promise<void>;
  clearReferenceTrack: () => void;
  applyReferenceMatch: (strengthPct: number) => Promise<void>;
  alignGainToPlatform: (targetId: StreamingPlatformId) => Promise<void>;
  runHpssStemSeparation: () => Promise<void>;
  runDemucsOnnxSeparation: (modelBytes: ArrayBuffer) => Promise<void>;
  updateStemMix: (patch: Partial<StemMixConfig>) => void;
  clearStems: () => Promise<void>;
}

let renderDebounceTimer: ReturnType<typeof setTimeout> | null = null;
let renderGeneration = 0;

transportEngine.setOnTick((timeSec, status) => {
  useStudioStore.setState({ currentTimeSec: timeSec, playbackStatus: status });
});

export const useStudioStore = create<StudioState>((set, get) => ({
  importStatus: 'idle',
  importError: null,
  analysisProgress: 0,
  metadata: null,
  waveformRevision: 0,

  analysisConfig: {
    segmentIntervalSec: 2,
    fftSize: 4096,
  },
  originalAnalysis: null,
  refinedAnalysis: null,
  musicalAnalysis: null,
  diagnostics: [],

  trimFade: createDefaultTrimFadeConfig(0),
  releaseMetadata: createEmptyReleaseMetadata(''),
  referenceTrack: null,
  referenceLoading: false,
  referenceError: null,

  stemStatus: 'idle',
  stemProgress: 0,
  stemStatusText: '',
  stemError: null,
  stemEngine: null,
  stemNotes: [],
  stemMix: createDefaultStemMixConfig(),

  dspChain: createDefaultDspChain(),
  adaptiveProposal: null,
  activeProfileId: null,
  monitorProfileId: 'flat',
  degradationWarnings: [],
  savedConfigs: loadPresetsFromStorage(),
  activeConsoleTab: 'master',
  undoStack: [],
  redoStack: [],
  soloModule: null,
  isRendering: false,
  renderProgress: 0,
  renderError: null,
  loudnessMatchEnabled: true,
  loudnessMatchTrimDb: 0,

  playbackStatus: 'stopped',
  currentTimeSec: 0,
  volume: 0.85,
  selection: null,
  loopSelection: false,
  listenTarget: 'original',
  activeView: 'studio',

  importFile: async (file: File) => {
    if (renderDebounceTimer) clearTimeout(renderDebounceTimer);
    renderGeneration++;
    transportEngine.stop();

    set({
      importStatus: 'decoding',
      importError: null,
      analysisProgress: 0,
      playbackStatus: 'stopped',
      currentTimeSec: 0,
      selection: null,
      originalAnalysis: null,
      refinedAnalysis: null,
      musicalAnalysis: null,
      diagnostics: [],
      trimFade: createDefaultTrimFadeConfig(0),
      releaseMetadata: createEmptyReleaseMetadata(file.name),
      stemStatus: 'idle',
      stemProgress: 0,
      stemStatusText: '',
      stemError: null,
      stemEngine: null,
      stemNotes: [],
      stemMix: createDefaultStemMixConfig(),
      dspChain: createDefaultDspChain(),
      adaptiveProposal: null,
      activeProfileId: null,
      degradationWarnings: [],
      undoStack: [],
      redoStack: [],
      soloModule: null,
      renderError: null,
      loudnessMatchTrimDb: 0,
    });

    try {
      const { metadata, channels } = await decodeAudioFile(file);
      const pcmSet = bufferRegistry.setOriginal(metadata, channels);

      set({
        importStatus: 'waveform',
        metadata,
        trimFade: createDefaultTrimFadeConfig(metadata.durationSec),
      });

      const metaPromise = extractImportedMetadata(file);
      const mipmap = await generateWaveformMipmapOffThread(pcmSet.channels, pcmSet.sampleRate);
      bufferRegistry.setOriginalMipmap(mipmap);
      transportEngine.loadOriginal(pcmSet);
      transportEngine.setVolume(get().volume);

      set((state) => ({
        importStatus: 'analyzing',
        waveformRevision: state.waveformRevision + 1,
        listenTarget: 'original',
      }));

      const report = await runAnalysisOffThread(
        pcmSet.channels,
        pcmSet.sampleRate,
        get().analysisConfig,
        (percent) => set({ analysisProgress: percent }),
      );
      const diagnostics = runDiagnostics(report);
      const extractedTags = await metaPromise;

      set((state) => ({
        importStatus: 'ready',
        importError: null,
        analysisProgress: 100,
        originalAnalysis: report,
        diagnostics,
        releaseMetadata: {
          ...state.releaseMetadata,
          ...extractedTags,
        },
      }));

      // Kick off Essentia WASM musical descriptor extraction (BPM, Key, Tuning, EBU R128 LRA) off-thread
      const importedTrackId = metadata.id;
      void runMusicalAnalysisOffThread(pcmSet.channels, pcmSet.sampleRate).then((musical) => {
        if (get().metadata?.id !== importedTrackId) return;
        set((state) => ({
          musicalAnalysis: musical,
          releaseMetadata: {
            ...state.releaseMetadata,
            bpm: state.releaseMetadata.bpm || (musical.bpm ? String(Math.round(musical.bpm)) : ''),
            key:
              state.releaseMetadata.key ||
              (musical.key && musical.scale ? `${musical.key} ${musical.scale}` : ''),
          },
        }));
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to import audio file.';
      set({
        importStatus: 'error',
        importError: message,
      });
    }
  },

  reanalyzeOriginal: async (intervalSec?: SegmentIntervalSec) => {
    const pcmSet = bufferRegistry.getOriginal();
    if (!pcmSet) return;
    const nextConfig: AnalysisConfig = {
      ...get().analysisConfig,
      segmentIntervalSec: intervalSec ?? get().analysisConfig.segmentIntervalSec,
    };
    set({ analysisConfig: nextConfig, importStatus: 'analyzing', analysisProgress: 0 });
    try {
      const report = await runAnalysisOffThread(
        pcmSet.channels,
        pcmSet.sampleRate,
        nextConfig,
        (percent) => set({ analysisProgress: percent }),
      );
      const diagnostics = runDiagnostics(report);
      set({
        importStatus: 'ready',
        analysisProgress: 100,
        originalAnalysis: report,
        diagnostics,
      });
      if (bufferRegistry.getProcessed()) {
        await get().renderNow();
      }
    } catch (err) {
      set({
        importStatus: 'error',
        importError: err instanceof Error ? err.message : 'Analysis failed.',
      });
    }
  },

  setDiagnosticStatus: (id: string, status: DiagnosticIssue['status']) => {
    set((state) => ({
      diagnostics: state.diagnostics.map((d) => (d.id === id ? { ...d, status } : d)),
    }));
  },

  applyDiagnosticIssue: async (id: string) => {
    const issue = get().diagnostics.find((d) => d.id === id);
    if (!issue) return;

    await get().replaceDspChain(
      (() => {
        const next = cloneChain(get().dspChain);
        const p = issue.recommendedParams;
        switch (issue.recommendedModule) {
          case 'inputTrim':
            next.inputTrim.enabled = true;
            next.inputTrim.gainDb = typeof p.gainDb === 'number' ? p.gainDb : -1.5;
            next.inputTrim.removeDc = typeof p.removeDc === 'boolean' ? p.removeDc : true;
            if (typeof p.limiterCeilingDb === 'number') {
              next.limiter.enabled = true;
              next.limiter.ceilingDb = p.limiterCeilingDb;
            }
            if (p.bypassCompressor === true) {
              next.compressor.enabled = false;
            }
            break;
          case 'highPass':
            next.highPass.enabled = true;
            next.highPass.frequencyHz = typeof p.frequencyHz === 'number' ? p.frequencyHz : 30;
            break;
          case 'parametricEq': {
            next.parametricEq.enabled = true;
            const idx = typeof p.bandIndex === 'number' ? p.bandIndex : 1;
            const band = next.parametricEq.bands[idx];
            if (band) {
              band.enabled = true;
              if (typeof p.frequencyHz === 'number') band.frequencyHz = p.frequencyHz;
              if (typeof p.gainDb === 'number') band.gainDb = p.gainDb;
              if (typeof p.q === 'number') band.q = p.q;
            }
            break;
          }
          case 'deEsser':
            next.deEsser.enabled = true;
            if (typeof p.frequencyHz === 'number') next.deEsser.frequencyHz = p.frequencyHz;
            if (typeof p.thresholdDb === 'number') next.deEsser.thresholdDb = p.thresholdDb;
            if (typeof p.maxReductionDb === 'number') next.deEsser.maxReductionDb = p.maxReductionDb;
            break;
          case 'stereoWidth':
            next.stereoWidth.enabled = true;
            if (typeof p.width === 'number') next.stereoWidth.width = p.width;
            if (typeof p.bassMonoEnabled === 'boolean') {
              next.stereoWidth.bassMonoEnabled = p.bassMonoEnabled;
            }
            if (typeof p.bassMonoHz === 'number') next.stereoWidth.bassMonoHz = p.bassMonoHz;
            break;
          case 'stereoBalance':
            next.stereoBalance.enabled = true;
            if (typeof p.balanceDb === 'number') next.stereoBalance.balanceDb = p.balanceDb;
            break;
          case 'reverbReducer':
            next.reverbReducer.enabled = true;
            if (typeof p.amount === 'number') next.reverbReducer.amount = p.amount;
            if (typeof p.cutoffHz === 'number') next.reverbReducer.cutoffHz = p.cutoffHz;
            break;
          case 'spectralDeResonator':
            next.spectralDeResonator.enabled = true;
            if (typeof p.sensitivityDb === 'number') {
              next.spectralDeResonator.sensitivityDb = p.sensitivityDb;
            }
            if (typeof p.maxReductionDb === 'number') {
              next.spectralDeResonator.maxReductionDb = p.maxReductionDb;
            }
            if (typeof p.amount === 'number') next.spectralDeResonator.amount = p.amount;
            break;
          case 'sectionLeveler':
            next.sectionLeveler.enabled = true;
            if (typeof p.maxGainDb === 'number') next.sectionLeveler.maxGainDb = p.maxGainDb;
            if (typeof p.smoothBalance === 'boolean') {
              next.sectionLeveler.smoothBalance = p.smoothBalance;
            }
            break;
          default:
            break;
        }
        return next;
      })(),
      true,
    );

    set((state) => ({
      diagnostics: state.diagnostics.map((d) => (d.id === id ? { ...d, status: 'applied' } : d)),
      listenTarget: 'refined',
    }));
    transportEngine.setListenTarget('refined');
  },

  runAdaptiveRefinement: async () => {
    const { originalAnalysis, diagnostics } = get();
    if (!originalAnalysis) return;
    const proposal = buildAdaptiveProposal(originalAnalysis, diagnostics);
    await get().replaceDspChain(proposal.chain, true);

    const appliedSet = new Set(proposal.appliedIssueIds);
    set((state) => ({
      adaptiveProposal: proposal,
      activeProfileId: null,
      soloModule: null,
      diagnostics: state.diagnostics.map((d) =>
        appliedSet.has(d.id) ? { ...d, status: 'applied' } : d,
      ),
      listenTarget: 'refined',
    }));
    transportEngine.setListenTarget('refined');
  },

  runCleanNeutralPreset: async () => {
    const { originalAnalysis, diagnostics } = get();
    if (!originalAnalysis) return;
    const proposal = buildCleanNeutralPreset(originalAnalysis, diagnostics);
    await get().replaceDspChain(proposal.chain, true);

    const appliedSet = new Set(proposal.appliedIssueIds);
    set((state) => ({
      adaptiveProposal: proposal,
      activeProfileId: 'clean_balanced',
      soloModule: null,
      diagnostics: state.diagnostics.map((d) =>
        appliedSet.has(d.id) ? { ...d, status: 'applied' } : d,
      ),
      listenTarget: 'refined',
    }));
    transportEngine.setListenTarget('refined');
  },

  applyMasteringProfile: async (profileId: MasteringProfileId) => {
    const { originalAnalysis, diagnostics } = get();
    if (!originalAnalysis) return;
    const proposal = buildMasteringProfile(profileId, originalAnalysis, diagnostics);
    await get().replaceDspChain(proposal.chain, true);

    const appliedSet = new Set(proposal.appliedIssueIds);
    set((state) => ({
      adaptiveProposal: proposal,
      activeProfileId: profileId,
      soloModule: null,
      diagnostics: state.diagnostics.map((d) =>
        appliedSet.has(d.id) ? { ...d, status: 'applied' } : d,
      ),
      listenTarget: 'refined',
    }));
    transportEngine.setListenTarget('refined');
  },

  updateMusicalBalance: (patch: Partial<MusicalBalanceState>) => {
    get().updateDspChain((prev) => applyMusicalBalancePatch(prev, patch));
    set({ listenTarget: 'refined', activeProfileId: null });
    transportEngine.setListenTarget('refined');
  },

  setMonitorProfile: (profileId: MonitorProfileId) => {
    transportEngine.setMonitorProfile(profileId);
    set({ monitorProfileId: profileId });
  },

  setActiveConsoleTab: (tab: ConsoleTab) => {
    set({ activeConsoleTab: tab });
  },

  saveConfigPreset: (name: string) => {
    const trimmed = name.trim() || `Preset ${get().savedConfigs.length + 1}`;
    const entry: SavedDspPreset = {
      id: `preset-${Date.now()}`,
      name: trimmed,
      createdAt: new Date().toISOString(),
      chain: cloneChain(get().dspChain),
    };
    const next = [entry, ...get().savedConfigs].slice(0, 20);
    savePresetsToStorage(next);
    set({ savedConfigs: next });
  },

  loadConfigPreset: async (id: string) => {
    const found = get().savedConfigs.find((p) => p.id === id);
    if (!found) return;
    await get().replaceDspChain(found.chain, true);
    set({ activeProfileId: null, listenTarget: 'refined' });
    transportEngine.setListenTarget('refined');
  },

  deleteConfigPreset: (id: string) => {
    const next = get().savedConfigs.filter((p) => p.id !== id);
    savePresetsToStorage(next);
    set({ savedConfigs: next });
  },

  previewSegment: async (startSec: number, endSec: number, target?: ListenTarget) => {
    const meta = get().metadata;
    if (!meta) return;
    const clampedStart = Math.max(0, startSec);
    const clampedEnd = Math.min(meta.durationSec, Math.max(clampedStart + 0.1, endSec));
    const sel: TimeSelection = { startSec: clampedStart, endSec: clampedEnd };
    if (target) {
      transportEngine.setListenTarget(target);
      set({ listenTarget: target });
    }
    transportEngine.setSelection(sel, true);
    set({ selection: sel, loopSelection: true });
    await transportEngine.play(clampedStart);
  },

  updateDspChain: (updater, options) => {
    const recordUndo = options?.recordUndo ?? true;
    const immediate = options?.immediate ?? false;
    const prev = get().dspChain;
    const next = updater(cloneChain(prev));

    set((state) => ({
      dspChain: next,
      undoStack: recordUndo ? [...state.undoStack.slice(-29), cloneChain(prev)] : state.undoStack,
      redoStack: recordUndo ? [] : state.redoStack,
    }));

    if (renderDebounceTimer) clearTimeout(renderDebounceTimer);
    if (immediate) {
      void get().renderNow();
    } else {
      renderDebounceTimer = setTimeout(() => {
        void get().renderNow();
      }, 150);
    }
  },

  replaceDspChain: async (next: DspChainConfig, recordUndo = true) => {
    if (renderDebounceTimer) clearTimeout(renderDebounceTimer);
    const prev = get().dspChain;
    set((state) => ({
      dspChain: cloneChain(next),
      undoStack: recordUndo ? [...state.undoStack.slice(-29), cloneChain(prev)] : state.undoStack,
      redoStack: recordUndo ? [] : state.redoStack,
    }));
    await get().renderNow();
  },

  undoDsp: async () => {
    const { undoStack, dspChain, redoStack } = get();
    if (undoStack.length === 0) return;
    const prev = undoStack[undoStack.length - 1];
    set({
      dspChain: cloneChain(prev),
      undoStack: undoStack.slice(0, -1),
      redoStack: [...redoStack, cloneChain(dspChain)],
    });
    await get().renderNow();
  },

  redoDsp: async () => {
    const { redoStack, dspChain, undoStack } = get();
    if (redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    set({
      dspChain: cloneChain(next),
      redoStack: redoStack.slice(0, -1),
      undoStack: [...undoStack, cloneChain(dspChain)],
    });
    await get().renderNow();
  },

  resetModule: async (moduleId: DspModuleId) => {
    const defaults = createDefaultDspChain();
    await get().replaceDspChain(
      {
        ...cloneChain(get().dspChain),
        [moduleId]: defaults[moduleId],
      },
      true,
    );
  },

  resetAllDsp: async () => {
    if (renderDebounceTimer) clearTimeout(renderDebounceTimer);
    renderGeneration++;
    const prev = get().dspChain;
    const defaults = createDefaultDspChain();
    bufferRegistry.clearProcessed();
    transportEngine.loadRefined(null);
    set((state) => ({
      dspChain: defaults,
      adaptiveProposal: null,
      activeProfileId: null,
      undoStack: [...state.undoStack.slice(-29), cloneChain(prev)],
      redoStack: [],
      soloModule: null,
      refinedAnalysis: null,
      degradationWarnings: [],
      listenTarget: 'original',
      waveformRevision: state.waveformRevision + 1,
      loudnessMatchTrimDb: 0,
      diagnostics: state.diagnostics.map((d) =>
        d.status === 'applied' ? { ...d, status: 'pending' } : d,
      ),
    }));
  },

  toggleSoloModule: async (moduleId: DspModuleId) => {
    const nextSolo = get().soloModule === moduleId ? null : moduleId;
    set({ soloModule: nextSolo });
    await get().renderNow();
    if (nextSolo) {
      transportEngine.setListenTarget('refined');
      set({ listenTarget: 'refined' });
    }
  },

  setLoudnessMatchEnabled: (enabled: boolean) => {
    transportEngine.setLoudnessMatch(enabled, get().loudnessMatchTrimDb);
    set({ loudnessMatchEnabled: enabled });
  },

  renderNow: async () => {
    const orig = bufferRegistry.getOriginal();
    if (!orig) return;

    const myGen = ++renderGeneration;
    set({ isRendering: true, renderProgress: 0, renderError: null });

    try {
      const {
        dspChain,
        soloModule,
        analysisConfig,
        originalAnalysis,
        loudnessMatchEnabled,
        stemMix,
      } = get();
      const baseChannels = bufferRegistry.getBaseChannelsForProcessing(stemMix);
      const rendered = await renderChainOffThread(
        baseChannels,
        orig.sampleRate,
        dspChain,
        soloModule ?? undefined,
        (percent) => {
          if (myGen === renderGeneration) set({ renderProgress: percent });
        },
      );
      if (myGen !== renderGeneration) return;

      const processedSet = bufferRegistry.setProcessed(rendered.channels, orig.sampleRate);
      bufferRegistry.setProcessedMipmap(rendered.mipmap);

      const postReport = await runAnalysisOffThread(
        processedSet.channels,
        processedSet.sampleRate,
        analysisConfig,
      );
      if (myGen !== renderGeneration) return;

      const trimDb = computeLoudnessMatchTrimDb(originalAnalysis, postReport);
      const degWarnings = detectProcessingDegradation(originalAnalysis, postReport);
      transportEngine.loadRefined(processedSet, trimDb);
      transportEngine.setLoudnessMatch(loudnessMatchEnabled, trimDb);

      set((state) => ({
        isRendering: false,
        renderProgress: 100,
        refinedAnalysis: postReport,
        degradationWarnings: degWarnings,
        loudnessMatchTrimDb: trimDb,
        waveformRevision: state.waveformRevision + 1,
      }));
    } catch (err) {
      if (myGen !== renderGeneration) return;
      set({
        isRendering: false,
        renderError: err instanceof Error ? err.message : 'DSP render failed.',
      });
    }
  },

  clearTrack: () => {
    if (renderDebounceTimer) clearTimeout(renderDebounceTimer);
    renderGeneration++;
    transportEngine.stop();
    bufferRegistry.clearAll();
    set((state) => ({
      importStatus: 'idle',
      importError: null,
      analysisProgress: 0,
      metadata: null,
      waveformRevision: state.waveformRevision + 1,
      originalAnalysis: null,
      refinedAnalysis: null,
      musicalAnalysis: null,
      diagnostics: [],
      trimFade: createDefaultTrimFadeConfig(0),
      releaseMetadata: createEmptyReleaseMetadata(''),
      stemStatus: 'idle',
      stemProgress: 0,
      stemStatusText: '',
      stemError: null,
      stemEngine: null,
      stemNotes: [],
      stemMix: createDefaultStemMixConfig(),
      dspChain: createDefaultDspChain(),
      adaptiveProposal: null,
      activeProfileId: null,
      degradationWarnings: [],
      undoStack: [],
      redoStack: [],
      soloModule: null,
      isRendering: false,
      renderError: null,
      playbackStatus: 'stopped',
      currentTimeSec: 0,
      selection: null,
      listenTarget: 'original',
      loudnessMatchTrimDb: 0,
    }));
  },

  togglePlayPause: async () => {
    const { playbackStatus, metadata } = get();
    if (!metadata) return;
    if (playbackStatus === 'playing') {
      transportEngine.pause();
    } else {
      await transportEngine.play();
    }
  },

  stopPlayback: () => {
    transportEngine.stop();
  },

  seekTo: (timeSec: number) => {
    transportEngine.seek(timeSec);
  },

  setVolume: (vol: number) => {
    const clamped = Math.max(0, Math.min(1, vol));
    transportEngine.setVolume(clamped);
    set({ volume: clamped });
  },

  setSelection: (selection: TimeSelection | null) => {
    const normalized =
      selection && selection.endSec - selection.startSec >= 0.05 ? selection : null;
    transportEngine.setSelection(normalized, get().loopSelection);
    set({ selection: normalized });
  },

  setLoopSelection: (loop: boolean) => {
    transportEngine.setSelection(get().selection, loop);
    set({ loopSelection: loop });
  },

  setListenTarget: (target: ListenTarget) => {
    const hasProcessed = Boolean(bufferRegistry.getProcessed());
    const effective =
      (target === 'refined' || target === 'delta') && !hasProcessed ? 'original' : target;
    transportEngine.setListenTarget(effective);
    set({ listenTarget: effective });
  },

  setActiveView: (view: StudioView) => {
    set({ activeView: view });
  },

  updateTrimFade: (patch: Partial<TrimFadeConfig>) => {
    set((state) => ({
      trimFade: { ...state.trimFade, ...patch },
    }));
  },

  autoSuggestTrim: () => {
    const orig = bufferRegistry.getOriginal();
    if (!orig) return;
    const suggestion = suggestAutoTrim(orig.channels, orig.sampleRate);
    set((state) => ({
      trimFade: {
        ...state.trimFade,
        enabled: true,
        startSec: suggestion.startSec,
        endSec: suggestion.endSec,
      },
    }));
  },

  updateReleaseMetadata: (patch: Partial<ReleaseMetadata>) => {
    set((state) => ({
      releaseMetadata: { ...state.releaseMetadata, ...patch },
    }));
  },

  loadReferenceFile: async (file: File) => {
    set({ referenceLoading: true, referenceError: null });
    try {
      const decoded = await decodeAudioFile(file);
      const report = await runAnalysisOffThread(decoded.channels, decoded.metadata.sampleRate, {
        segmentIntervalSec: 2,
        fftSize: 4096,
      });
      set({
        referenceLoading: false,
        referenceError: null,
        referenceTrack: {
          fileName: file.name,
          durationSec: decoded.metadata.durationSec,
          sampleRate: decoded.metadata.sampleRate,
          report,
        },
      });
    } catch (err) {
      set({
        referenceLoading: false,
        referenceError: err instanceof Error ? err.message : 'Failed to load reference track.',
      });
    }
  },

  clearReferenceTrack: () => {
    set({ referenceTrack: null, referenceError: null });
  },

  applyReferenceMatch: async (strengthPct: number) => {
    const { originalAnalysis, referenceTrack, dspChain } = get();
    if (!originalAnalysis || !referenceTrack) return;
    const matched = buildReferenceMatchDspPatch(
      dspChain,
      originalAnalysis,
      referenceTrack.report,
      strengthPct,
    );
    await get().replaceDspChain(matched, true);
    set({ listenTarget: 'refined', activeProfileId: null });
    transportEngine.setListenTarget('refined');
  },

  alignGainToPlatform: async (targetId: StreamingPlatformId) => {
    const { refinedAnalysis, originalAnalysis } = get();
    const activeReport = refinedAnalysis ?? originalAnalysis;
    if (!activeReport) return;
    const deltaDb = computePlatformGainTrimDeltaDb(activeReport.loudness.integratedLufs, targetId);
    await get().replaceDspChain(
      (() => {
        const next = cloneChain(get().dspChain);
        next.inputTrim.enabled = true;
        next.inputTrim.gainDb = Math.max(
          -12,
          Math.min(6, Math.round((next.inputTrim.gainDb + deltaDb) * 10) / 10),
        );
        next.limiter.enabled = true;
        next.limiter.ceilingDb = Math.min(next.limiter.ceilingDb, targetId === 'club' ? -0.5 : -1.0);
        return next;
      })(),
      true,
    );
    set({ listenTarget: 'refined' });
    transportEngine.setListenTarget('refined');
  },

  runHpssStemSeparation: async () => {
    const orig = bufferRegistry.getOriginal();
    if (!orig) return;
    set({
      stemStatus: 'separating',
      stemProgress: 0,
      stemStatusText: 'Separating 4 stems locally (HPSS Spectral + Mid/Side)',
      stemError: null,
    });
    try {
      const stems = await separateStemsHpssOffThread(orig.channels, orig.sampleRate, (pct) =>
        set({ stemProgress: pct }),
      );
      bufferRegistry.setStems(stems);
      set((state) => ({
        stemStatus: 'ready',
        stemProgress: 100,
        stemStatusText: 'Stems ready',
        stemEngine: stems.engine,
        stemNotes: stems.notes,
        stemMix: { ...state.stemMix, enabled: true },
        listenTarget: 'refined',
      }));
      transportEngine.setListenTarget('refined');
      await get().renderNow();
    } catch (err) {
      set({
        stemStatus: 'error',
        stemError: err instanceof Error ? err.message : 'Stem separation failed.',
      });
    }
  },

  runDemucsOnnxSeparation: async (modelBytes: ArrayBuffer) => {
    const orig = bufferRegistry.getOriginal();
    if (!orig) return;
    set({
      stemStatus: 'separating',
      stemProgress: 0,
      stemStatusText: 'Starting HT-Demucs ONNX separation',
      stemError: null,
    });
    try {
      const stems = await separateWithDemucsOnnx(
        orig.channels,
        orig.sampleRate,
        modelBytes,
        (pct, status) => set({ stemProgress: pct, stemStatusText: status }),
      );
      bufferRegistry.setStems(stems);
      set((state) => ({
        stemStatus: 'ready',
        stemProgress: 100,
        stemStatusText: 'HT-Demucs stems ready',
        stemEngine: stems.engine,
        stemNotes: stems.notes,
        stemMix: { ...state.stemMix, enabled: true },
        listenTarget: 'refined',
      }));
      transportEngine.setListenTarget('refined');
      await get().renderNow();
    } catch (err) {
      set({
        stemStatus: 'error',
        stemError: err instanceof Error ? err.message : 'HT-Demucs ONNX separation failed.',
      });
    }
  },

  updateStemMix: (patch: Partial<StemMixConfig>) => {
    set((state) => ({
      stemMix: { ...state.stemMix, ...patch },
      listenTarget: 'refined',
    }));
    transportEngine.setListenTarget('refined');
    if (renderDebounceTimer) clearTimeout(renderDebounceTimer);
    renderDebounceTimer = setTimeout(() => {
      void get().renderNow();
    }, 160);
  },

  clearStems: async () => {
    bufferRegistry.setStems(null);
    set({
      stemStatus: 'idle',
      stemProgress: 0,
      stemStatusText: '',
      stemError: null,
      stemEngine: null,
      stemNotes: [],
      stemMix: createDefaultStemMixConfig(),
    });
    if (bufferRegistry.getProcessed()) {
      await get().renderNow();
    }
  },
}));
