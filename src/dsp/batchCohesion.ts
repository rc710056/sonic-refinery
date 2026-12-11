import { runAnalysisOffThread } from '../analysis/runAnalysisOffThread.ts';
import { decodeAudioFile } from '../audio/decoder.ts';
import { buildAdaptiveProposal } from '../dsp/adaptiveEngine.ts';
import { buildReferenceMatchDspPatch } from '../analysis/referenceMatcher.ts';
import { runVerifiedExport, type ExportFormat, type VerifiedExportArtifact } from '../export/exportPipeline.ts';
import type { WavBitDepth } from '../export/wavEncoder.ts';
import type { AnalysisReport } from '../types/analysis.ts';
import type { DspChainConfig } from '../types/dsp.ts';

export interface BatchTrackItem {
  id: string;
  file: File;
  fileName: string;
  durationSec: number;
  sampleRate: number;
  channelCount: number;
  analysis: AnalysisReport;
  chain: DspChainConfig;
  lufsDeltaFromAlbum: number;
  status: 'analyzed' | 'rendering' | 'done' | 'error';
  error?: string;
  artifact?: VerifiedExportArtifact;
}

export interface AlbumCohesionTarget {
  targetLufs: number;
  anchorReport: AnalysisReport;
}

/**
 * Compute album cohesion target from all analyzed tracks (median or explicit target LUFS)
 * and select the cleanest well-balanced track as tonal anchor, or use an explicit target.
 */
export function computeAlbumCohesionTarget(
  items: readonly BatchTrackItem[],
  explicitTargetLufs?: number,
): AlbumCohesionTarget | null {
  if (items.length === 0) return null;

  const sortedLufs = items
    .map((t) => t.analysis.loudness.integratedLufs)
    .filter((v) => v > -70)
    .sort((a, b) => a - b);

  const medianLufs =
    sortedLufs.length > 0 ? sortedLufs[Math.floor(sortedLufs.length / 2)] : -14.0;
  const targetLufs = explicitTargetLufs ?? Math.max(-16, Math.min(-9, Math.round(medianLufs * 10) / 10));

  // Choose anchor track with minimal harshness + healthy crest factor
  let anchor = items[0];
  let bestScore = Infinity;
  for (const item of items) {
    const a = item.analysis;
    const penalty =
      Math.max(0, a.spectral.harshnessDb + 12) +
      Math.abs(a.amplitude.crestFactorDb - 9) * 0.6 +
      a.spectral.resonanceSeverityDb * 0.8;
    if (penalty < bestScore) {
      bestScore = penalty;
      anchor = item;
    }
  }

  return {
    targetLufs,
    anchorReport: anchor.analysis,
  };
}

/**
 * Build individualized adaptive + cohesion-matched DSP chain for each track in an EP/Album batch.
 */
export function applyAlbumCohesionPlans(
  items: BatchTrackItem[],
  targetLufs: number,
  matchToneStrengthPct = 45,
): BatchTrackItem[] {
  const target = computeAlbumCohesionTarget(items, targetLufs);
  if (!target) return items;

  return items.map((item) => {
    const proposal = buildAdaptiveProposal(item.analysis, []);
    let chain = proposal.chain;

    if (matchToneStrengthPct > 0 && item.analysis.id !== target.anchorReport.id) {
      chain = buildReferenceMatchDspPatch(chain, item.analysis, target.anchorReport, matchToneStrengthPct);
    }

    const currentLufs = item.analysis.loudness.integratedLufs;
    const delta = currentLufs > -70 ? Math.max(-8, Math.min(6, target.targetLufs - currentLufs)) : 0;
    chain.inputTrim.enabled = true;
    chain.inputTrim.gainDb = Math.round((chain.inputTrim.gainDb + delta) * 10) / 10;
    chain.limiter.enabled = true;
    chain.limiter.ceilingDb = Math.min(chain.limiter.ceilingDb, -1.0);

    return {
      ...item,
      chain,
      lufsDeltaFromAlbum: Math.round(delta * 10) / 10,
    };
  });
}

/**
 * Decode + analyze a batch of files cleanly one by one so browser RAM stays bounded.
 */
export async function analyzeBatchFile(
  file: File,
  onProgress?: (pct: number) => void,
): Promise<BatchTrackItem> {
  const decoded = await decodeAudioFile(file);
  const analysis = await runAnalysisOffThread(
    decoded.channels,
    decoded.metadata.sampleRate,
    { segmentIntervalSec: 2, fftSize: 4096 },
    onProgress,
  );
  const proposal = buildAdaptiveProposal(analysis, []);

  return {
    id: crypto.randomUUID(),
    file,
    fileName: file.name,
    durationSec: decoded.metadata.durationSec,
    sampleRate: decoded.metadata.sampleRate,
    channelCount: decoded.metadata.channelCount,
    analysis,
    chain: proposal.chain,
    lufsDeltaFromAlbum: 0,
    status: 'analyzed',
  };
}

export async function renderBatchTrackItem(
  item: BatchTrackItem,
  options: {
    format: ExportFormat;
    wavBitDepth: WavBitDepth;
    mp3Kbps: 192 | 256 | 320;
    aacKbps: 192 | 256 | 320;
    peakCeilingDb: number;
  },
  onProgress?: (stage: string, pct: number) => void,
): Promise<VerifiedExportArtifact> {
  const decoded = await decodeAudioFile(item.file);
  return runVerifiedExport(
    decoded.channels,
    decoded.metadata.sampleRate,
    item.chain,
    {
      format: options.format,
      wavBitDepth: options.wavBitDepth,
      mp3Kbps: options.mp3Kbps,
      aacKbps: options.aacKbps,
      targetSampleRate: 'original',
      peakCeilingDb: options.peakCeilingDb,
      baseFileName: item.fileName,
    },
    onProgress,
  );
}
