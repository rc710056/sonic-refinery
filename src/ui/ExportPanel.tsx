import { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  FileOutput,
  Headphones,
  ImagePlus,
  Loader2,
  RefreshCw,
  Tag,
} from 'lucide-react';
import { bufferRegistry } from '../audio/bufferRegistry.ts';
import {
  renderLossyCodecPreview,
  type LossyCodecPreviewResult,
  type LossyPreviewCodec,
} from '../export/codecPreview.ts';
import {
  runVerifiedExport,
  type ExportFormat,
  type VerifiedExportArtifact,
} from '../export/exportPipeline.ts';
import { estimateExportFileSizeBytes } from '../export/exportSizeEstimator.ts';
import type { WavBitDepth } from '../export/wavEncoder.ts';
import { useStudioStore } from '../state/studioStore.ts';
import { formatBytes, formatTime } from '../utils/format.ts';

export function ExportPanel() {
  const metadata = useStudioStore((s) => s.metadata);
  const dspChain = useStudioStore((s) => s.dspChain);
  const stemMix = useStudioStore((s) => s.stemMix);
  const trimFade = useStudioStore((s) => s.trimFade);
  const releaseMetadata = useStudioStore((s) => s.releaseMetadata);
  const currentTimeSec = useStudioStore((s) => s.currentTimeSec);

  const importFile = useStudioStore((s) => s.importFile);
  const updateReleaseMetadata = useStudioStore((s) => s.updateReleaseMetadata);

  const [format, setFormat] = useState<ExportFormat>('wav');
  const [wavBitDepth, setWavBitDepth] = useState<WavBitDepth>(16);
  const [mp3Kbps, setMp3Kbps] = useState<192 | 256 | 320>(320);
  const [aacKbps, setAacKbps] = useState<192 | 256 | 320>(256);
  const [targetSampleRate, setTargetSampleRate] = useState<number | 'original'>('original');
  const [peakCeilingDb, setPeakCeilingDb] = useState<number>(-1.0);

  const [tagsOpen, setTagsOpen] = useState(false);
  const coverInputRef = useRef<HTMLInputElement>(null);

  const [isExporting, setIsExporting] = useState(false);
  const [stageText, setStageText] = useState('');
  const [progress, setProgress] = useState(0);
  const [exportError, setExportError] = useState<string | null>(null);
  const [artifact, setArtifact] = useState<VerifiedExportArtifact | null>(null);

  const [codecLoading, setCodecLoading] = useState(false);
  const [codecError, setCodecError] = useState<string | null>(null);
  const [codecPreview, setCodecPreview] = useState<LossyCodecPreviewResult | null>(null);

  useEffect(() => {
    return () => {
      if (artifact?.objectUrl) {
        URL.revokeObjectURL(artifact.objectUrl);
      }
    };
  }, [artifact]);

  useEffect(() => {
    return () => {
      if (codecPreview?.blobUrl) {
        URL.revokeObjectURL(codecPreview.blobUrl);
      }
    };
  }, [codecPreview]);

  useEffect(() => {
    setArtifact((prev) => {
      if (prev?.objectUrl) URL.revokeObjectURL(prev.objectUrl);
      return null;
    });
    setCodecPreview((prev) => {
      if (prev?.blobUrl) URL.revokeObjectURL(prev.blobUrl);
      return null;
    });
    setExportError(null);
    setCodecError(null);
  }, [metadata?.id]);

  if (!metadata) return null;

  const effectiveEnd = trimFade.endSec > 0 ? trimFade.endSec : metadata.durationSec;
  const exportDurationSec = trimFade.enabled
    ? Math.max(0.05, effectiveEnd - trimFade.startSec)
    : metadata.durationSec;

  const estimatedBytes = estimateExportFileSizeBytes({
    format,
    wavBitDepth,
    mp3Kbps,
    aacKbps,
    durationSec: exportDurationSec,
    sourceSampleRate: metadata.sampleRate,
    targetSampleRate,
    channelCount: metadata.channelCount,
  });

  async function handleExport() {
    const orig = bufferRegistry.getOriginal();
    if (!orig || !metadata) return;

    const sourceChannels = bufferRegistry.getBaseChannelsForProcessing(stemMix);

    setIsExporting(true);
    setExportError(null);
    setProgress(0);
    setStageText('Starting');

    try {
      const result = await runVerifiedExport(
        sourceChannels,
        orig.sampleRate,
        dspChain,
        {
          format,
          wavBitDepth,
          mp3Kbps,
          aacKbps,
          targetSampleRate,
          peakCeilingDb,
          baseFileName: metadata.fileName,
          trimFade,
          releaseMetadata,
        },
        (stage, pct) => {
          setStageText(stage);
          setProgress(pct);
        },
      );
      setArtifact(result);
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Export failed.');
    } finally {
      setIsExporting(false);
    }
  }

  async function handleRunCodecPreview(codec: LossyPreviewCodec) {
    const targetBuf = bufferRegistry.getProcessed() ?? bufferRegistry.getOriginal();
    if (!targetBuf) return;

    setCodecLoading(true);
    setCodecError(null);
    try {
      const res = await renderLossyCodecPreview(
        targetBuf.channels,
        targetBuf.sampleRate,
        codec,
        currentTimeSec,
        18,
      );
      setCodecPreview(res);
    } catch (err) {
      setCodecError(err instanceof Error ? err.message : 'Lossy codec preview failed.');
    } finally {
      setCodecLoading(false);
    }
  }

  async function handleCoverSelect(file: File | undefined) {
    if (!file) return;
    const ab = await file.arrayBuffer();
    const bytes = new Uint8Array(ab);
    const mime = file.type || 'image/jpeg';
    const previewUrl = URL.createObjectURL(new Blob([ab], { type: mime }));
    if (releaseMetadata.coverArtPreviewUrl) {
      URL.revokeObjectURL(releaseMetadata.coverArtPreviewUrl);
    }
    updateReleaseMetadata({
      coverArtBytes: bytes,
      coverArtMime: mime,
      coverArtPreviewUrl: previewUrl,
    });
  }

  async function handleReimportTest() {
    if (!artifact) return;
    const mimeMap: Record<ExportFormat, string> = {
      wav: 'audio/wav',
      mp3: 'audio/mpeg',
      flac: 'audio/flac',
      m4a: 'audio/mp4',
    };
    const file = new File([artifact.blob], artifact.fileName, {
      type: mimeMap[artifact.format],
    });
    await importFile(file);
  }

  return (
    <section className="panel" data-testid="export-panel" aria-label="Export Audio">
      <div className="panel-header">
        <div className="panel-title">
          <FileOutput size={15} />
          <h2>Render &amp; Verified Export</h2>
        </div>
        <div className="export-size-strip mono-dim" data-testid="export-size-estimate">
          <span>Source File: <strong>{formatBytes(metadata.fileSizeBytes)}</strong></span>
          <span>·</span>
          <span>Decoded RAM: <strong>{formatBytes(metadata.estimatedPcmBytes)}</strong></span>
          <span>·</span>
          <span>Est. Export: <strong>~{formatBytes(estimatedBytes)}</strong></span>
        </div>
      </div>

      <div className="export-grid">
        <label className="export-field">
          <span>Format</span>
          <select
            value={format}
            data-testid="export-format"
            onChange={(e) => setFormat(e.target.value as ExportFormat)}
          >
            <option value="wav">WAV (Uncompressed RIFF)</option>
            <option value="mp3">MP3 (LAME CBR + ID3 Art)</option>
            <option value="flac">FLAC (Lossless Distributor Master)</option>
            <option value="m4a">M4A / AAC (Apple / Streaming)</option>
          </select>
        </label>

        {format === 'wav' || format === 'flac' ? (
          <label className="export-field">
            <span>Bit Depth</span>
            <select
              value={wavBitDepth}
              data-testid="export-wav-depth"
              onChange={(e) => setWavBitDepth(Number(e.target.value) as WavBitDepth)}
            >
              <option value={16}>16-bit PCM (TPDF Dither)</option>
              <option value={24}>24-bit PCM (Studio Master)</option>
              {format === 'wav' && <option value={32}>32-bit IEEE Float</option>}
            </select>
          </label>
        ) : format === 'mp3' ? (
          <label className="export-field">
            <span>MP3 Bitrate</span>
            <select
              value={mp3Kbps}
              data-testid="export-mp3-kbps"
              onChange={(e) => setMp3Kbps(Number(e.target.value) as 192 | 256 | 320)}
            >
              <option value={320}>320 kbps</option>
              <option value={256}>256 kbps</option>
              <option value={192}>192 kbps</option>
            </select>
          </label>
        ) : (
          <label className="export-field">
            <span>AAC Bitrate</span>
            <select
              value={aacKbps}
              data-testid="export-aac-kbps"
              onChange={(e) => setAacKbps(Number(e.target.value) as 192 | 256 | 320)}
            >
              <option value={320}>320 kbps</option>
              <option value={256}>256 kbps (Recommended)</option>
              <option value={192}>192 kbps</option>
            </select>
          </label>
        )}

        <label className="export-field">
          <span>Sample Rate</span>
          <select
            value={targetSampleRate}
            data-testid="export-samplerate"
            onChange={(e) =>
              setTargetSampleRate(
                e.target.value === 'original' ? 'original' : Number(e.target.value),
              )
            }
          >
            <option value="original">Original ({metadata.sampleRate} Hz)</option>
            <option value={44100}>44,100 Hz</option>
            <option value={48000}>48,000 Hz</option>
          </select>
        </label>

        <label className="export-field">
          <span>Output Peak Ceiling</span>
          <select
            value={peakCeilingDb}
            data-testid="export-ceiling"
            onChange={(e) => setPeakCeilingDb(Number(e.target.value))}
          >
            <option value={-1.0}>-1.0 dBFS (Streaming Safe)</option>
            <option value={-0.5}>-0.5 dBFS</option>
            <option value={-0.2}>-0.2 dBFS</option>
          </select>
        </label>

        <div className="export-cta">
          <button
            type="button"
            className="btn btn--primary"
            disabled={isExporting}
            data-testid="export-render-btn"
            onClick={() => void handleExport()}
          >
            {isExporting ? <Loader2 size={15} className="spin" /> : <FileOutput size={15} />}
            <span>
              {isExporting ? `${stageText} (${progress}%)` : 'Render & Verify Output'}
            </span>
          </button>
        </div>
      </div>

      {/* Collapsible Release Metadata & Cover Art + Lossy Codec Audition Bar */}
      <div className="export-extras-bar">
        <button
          type="button"
          className="btn btn--secondary btn--xs"
          data-testid="toggle-release-tags-btn"
          onClick={() => setTagsOpen((v) => !v)}
        >
          <Tag size={13} />
          <span>Release Metadata &amp; Cover Art</span>
          {tagsOpen ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
        </button>

        <div className="preset-actions">
          <button
            type="button"
            className="btn btn--secondary btn--xs"
            disabled={codecLoading}
            data-testid="audition-mp3-codec-btn"
            onClick={() => void handleRunCodecPreview('mp3_128')}
          >
            {codecLoading ? <Loader2 size={12} className="spin" /> : <Headphones size={12} />}
            <span>Audition 128k MP3 Stream (Offline)</span>
          </button>
          <button
            type="button"
            className="btn btn--secondary btn--xs"
            disabled={codecLoading}
            data-testid="audition-aac-codec-btn"
            onClick={() => void handleRunCodecPreview('aac_128')}
          >
            <Headphones size={12} />
            <span>Audition 128k AAC Stream (FFmpeg)</span>
          </button>
        </div>
      </div>

      {tagsOpen && (
        <div className="metadata-drawer" data-testid="release-metadata-drawer">
          <div className="metadata-fields-grid">
            <label className="export-field">
              <span>Track Title</span>
              <input
                type="text"
                value={releaseMetadata.title}
                data-testid="meta-title-input"
                onChange={(e) => updateReleaseMetadata({ title: e.target.value })}
              />
            </label>
            <label className="export-field">
              <span>Artist</span>
              <input
                type="text"
                placeholder="Creator / Artist Name"
                value={releaseMetadata.artist}
                data-testid="meta-artist-input"
                onChange={(e) => updateReleaseMetadata({ artist: e.target.value })}
              />
            </label>
            <label className="export-field">
              <span>Album / EP</span>
              <input
                type="text"
                placeholder="Single or Album Name"
                value={releaseMetadata.album}
                onChange={(e) => updateReleaseMetadata({ album: e.target.value })}
              />
            </label>
            <label className="export-field">
              <span>Genre</span>
              <input
                type="text"
                placeholder="Pop / Synthwave / Lo-fi"
                value={releaseMetadata.genre}
                onChange={(e) => updateReleaseMetadata({ genre: e.target.value })}
              />
            </label>
            <label className="export-field">
              <span>BPM</span>
              <input
                type="text"
                value={releaseMetadata.bpm}
                onChange={(e) => updateReleaseMetadata({ bpm: e.target.value })}
              />
            </label>
            <label className="export-field">
              <span>Key</span>
              <input
                type="text"
                value={releaseMetadata.key}
                onChange={(e) => updateReleaseMetadata({ key: e.target.value })}
              />
            </label>
          </div>

          <div className="cover-art-box">
            <input
              ref={coverInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="sr-only"
              onChange={(e) => {
                void handleCoverSelect(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
            {releaseMetadata.coverArtPreviewUrl ? (
              <img
                src={releaseMetadata.coverArtPreviewUrl}
                alt="Cover Art"
                className="cover-art-thumb"
              />
            ) : (
              <div className="cover-art-placeholder">No Cover</div>
            )}
            <button
              type="button"
              className="btn btn--secondary btn--xs"
              onClick={() => coverInputRef.current?.click()}
            >
              <ImagePlus size={12} />
              <span>Attach Cover Art</span>
            </button>
          </div>
        </div>
      )}

      {codecError && (
        <div className="status-banner status-banner--error" style={{ marginTop: '0.5rem' }}>
          {codecError}
        </div>
      )}

      {codecPreview && (
        <div className="codec-audition-box" data-testid="codec-audition-card">
          <div className="export-verified-top">
            <div>
              <strong>{codecPreview.codecLabel}</strong>
              <span className="mono-dim" style={{ marginLeft: '0.5rem', fontSize: '0.72rem' }}>
                Pre-Peak {codecPreview.preCodecPeakDb.toFixed(2)} dBFS → Post-Codec{' '}
                <strong>{codecPreview.postCodecPeakDb.toFixed(2)} dBFS</strong> (
                {codecPreview.peakOvershootDb >= 0 ? '+' : ''}
                {codecPreview.peakOvershootDb.toFixed(2)} dB)
              </span>
            </div>
            <audio controls src={codecPreview.blobUrl} className="export-audio-el" />
          </div>
          <p className="dsp-explain" style={{ margin: '0.35rem 0 0' }}>
            {codecPreview.warningNote}
          </p>
        </div>
      )}

      {exportError && (
        <div className="status-banner status-banner--error" role="alert">
          {exportError}
        </div>
      )}

      {artifact && (
        <div className="export-result" data-testid="export-verified-card">
          <div className="export-verified-top">
            <div className="export-verified-badge">
              <CheckCircle2 size={16} className="text-emerald" />
              <strong>{artifact.fileName}</strong>
              <span className="applied-pill">Verified Playable</span>
            </div>
            <div className="export-stats mono-dim">
              <span>{artifact.format.toUpperCase()}</span>
              <span>{artifact.sampleRate} Hz</span>
              <span>{artifact.channelCount} ch</span>
              <span>{formatTime(artifact.durationSec)}</span>
              <span data-testid="export-actual-size">
                {formatBytes(metadata.fileSizeBytes)} → <strong>{formatBytes(artifact.fileSizeBytes)}</strong>
              </span>
              <span>Peak {artifact.verifiedPeakDb.toFixed(2)} dBFS</span>
            </div>
          </div>

          <div className="export-preview-row">
            <audio
              controls
              src={artifact.objectUrl}
              data-testid="export-audio-preview"
              className="export-audio-el"
            />
            <div className="export-actions">
              <a
                href={artifact.objectUrl}
                download={artifact.fileName}
                className="btn btn--primary btn--sm"
                data-testid="export-download-link"
              >
                <Download size={14} />
                <span>Download</span>
              </a>
              <button
                type="button"
                className="btn btn--secondary btn--sm"
                data-testid="export-reimport-btn"
                onClick={() => void handleReimportTest()}
              >
                <RefreshCw size={14} />
                <span>Re-Import &amp; Verify</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
