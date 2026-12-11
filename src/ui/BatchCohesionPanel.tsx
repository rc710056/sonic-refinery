import { useRef, useState } from 'react';
import { CheckCircle2, Disc3, Download, Loader2, Sparkles, Trash2, Upload } from 'lucide-react';
import {
  analyzeBatchFile,
  applyAlbumCohesionPlans,
  renderBatchTrackItem,
  type BatchTrackItem,
} from '../dsp/batchCohesion.ts';
import type { ExportFormat } from '../export/exportPipeline.ts';
import type { WavBitDepth } from '../export/wavEncoder.ts';
import { formatBytes, formatTime } from '../utils/format.ts';

export function BatchCohesionPanel() {
  const inputRef = useRef<HTMLInputElement>(null);
  const [items, setItems] = useState<BatchTrackItem[]>([]);
  const [targetLufs, setTargetLufs] = useState(-14.0);
  const [toneStrength, setToneStrength] = useState(45);
  const [format, setFormat] = useState<ExportFormat>('wav');
  const [wavDepth, setWavDepth] = useState<WavBitDepth>(24);
  const [mp3Kbps, setMp3Kbps] = useState<192 | 256 | 320>(320);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isRenderingBatch, setIsRenderingBatch] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');

  async function handleFilesSelected(files: FileList | null) {
    if (!files || files.length === 0) return;
    setIsAnalyzing(true);
    const added: BatchTrackItem[] = [];

    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      setStatusMsg(`Analyzing track ${i + 1}/${files.length}: ${f.name}`);
      try {
        const entry = await analyzeBatchFile(f);
        added.push(entry);
      } catch (err) {
        setStatusMsg(
          `Skipped ${f.name}: ${err instanceof Error ? err.message : 'unsupported file'}`,
        );
      }
    }

    setItems((prev) => applyAlbumCohesionPlans([...prev, ...added], targetLufs, toneStrength));
    setIsAnalyzing(false);
    setStatusMsg('');
  }

  function handleRecomputePlan(nextLufs: number, nextTone: number) {
    setTargetLufs(nextLufs);
    setToneStrength(nextTone);
    setItems((prev) => applyAlbumCohesionPlans(prev, nextLufs, nextTone));
  }

  async function handleRenderAll() {
    if (items.length === 0) return;
    setIsRenderingBatch(true);

    for (let i = 0; i < items.length; i++) {
      const current = items[i];
      setItems((prev) =>
        prev.map((it) => (it.id === current.id ? { ...it, status: 'rendering', error: undefined } : it)),
      );
      setStatusMsg(`Rendering ${i + 1}/${items.length}: ${current.fileName}`);
      try {
        const artifact = await renderBatchTrackItem(current, {
          format,
          wavBitDepth: wavDepth,
          mp3Kbps,
          aacKbps: 256,
          peakCeilingDb: -1.0,
        });
        setItems((prev) =>
          prev.map((it) => (it.id === current.id ? { ...it, status: 'done', artifact } : it)),
        );
      } catch (err) {
        setItems((prev) =>
          prev.map((it) =>
            it.id === current.id
              ? {
                  ...it,
                  status: 'error',
                  error: err instanceof Error ? err.message : 'Batch render failed',
                }
              : it,
          ),
        );
      }
    }

    setIsRenderingBatch(false);
    setStatusMsg('Batch cohesion render complete.');
  }

  function handleClear() {
    items.forEach((it) => {
      if (it.artifact?.objectUrl) URL.revokeObjectURL(it.artifact.objectUrl);
    });
    setItems([]);
    setStatusMsg('');
  }

  return (
    <section className="panel" data-testid="batch-cohesion-panel">
      <div className="panel-header">
        <div className="panel-title">
          <Disc3 size={15} />
          <h2>EP / Album Batch Cohesion Mastering</h2>
        </div>
        <div className="preset-actions">
          <input
            ref={inputRef}
            type="file"
            multiple
            accept=".wav,.wave,.mp3,.flac,.m4a,.aac,audio/*"
            className="sr-only"
            data-testid="batch-files-input"
            onChange={(e) => {
              void handleFilesSelected(e.target.files);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            className="btn btn--secondary btn--sm"
            disabled={isAnalyzing || isRenderingBatch}
            data-testid="add-batch-tracks-btn"
            onClick={() => inputRef.current?.click()}
          >
            {isAnalyzing ? <Loader2 size={14} className="spin" /> : <Upload size={14} />}
            <span>Add EP / Album Tracks</span>
          </button>
          {items.length > 0 && (
            <button
              type="button"
              className="btn btn--ghost btn--xs"
              disabled={isRenderingBatch}
              onClick={handleClear}
            >
              <Trash2 size={13} />
            </button>
          )}
        </div>
      </div>

      <p className="dsp-explain" style={{ marginBottom: '0.6rem' }}>
        Upload 2–10 AI songs generated across separate sessions. Sonic Refinery aligns all tracks to a unified loudness envelope and balances tonal brightness/sub weight against your cleanest anchor track.
      </p>

      {items.length > 0 && (
        <>
          <div className="export-grid" style={{ marginBottom: '0.65rem' }}>
            <label className="export-field">
              <span>Target Album Loudness</span>
              <select
                value={targetLufs}
                onChange={(e) => handleRecomputePlan(Number(e.target.value), toneStrength)}
              >
                <option value={-14.0}>-14.0 LUFS (Spotify / YouTube Unified)</option>
                <option value={-16.0}>-16.0 LUFS (Apple Music Dynamic)</option>
                <option value={-12.0}>-12.0 LUFS (Commercial Streaming)</option>
                <option value={-9.5}>-9.5 LUFS (Club / High Energy)</option>
              </select>
            </label>

            <label className="export-field">
              <span>Tonal Cohesion ({toneStrength}%)</span>
              <input
                type="range"
                min={0}
                max={80}
                step={5}
                value={toneStrength}
                onChange={(e) => handleRecomputePlan(targetLufs, Number(e.target.value))}
              />
            </label>

            <label className="export-field">
              <span>Batch Format</span>
              <select
                value={format}
                onChange={(e) => setFormat(e.target.value as ExportFormat)}
              >
                <option value="wav">WAV (Studio Master)</option>
                <option value="mp3">MP3 (Distribution / Demo)</option>
                <option value="flac">FLAC (Lossless Archive)</option>
                <option value="m4a">M4A (AAC 256k)</option>
              </select>
            </label>

            {format === 'wav' || format === 'flac' ? (
              <label className="export-field">
                <span>Bit Depth</span>
                <select
                  value={wavDepth}
                  onChange={(e) => setWavDepth(Number(e.target.value) as WavBitDepth)}
                >
                  <option value={24}>24-bit</option>
                  <option value={16}>16-bit</option>
                </select>
              </label>
            ) : (
              <label className="export-field">
                <span>Bitrate</span>
                <select
                  value={mp3Kbps}
                  onChange={(e) => setMp3Kbps(Number(e.target.value) as 192 | 256 | 320)}
                >
                  <option value={320}>320 kbps</option>
                  <option value={256}>256 kbps</option>
                  <option value={192}>192 kbps</option>
                </select>
              </label>
            )}

            <div className="export-cta">
              <button
                type="button"
                className="btn btn--primary btn--sm"
                disabled={isRenderingBatch || isAnalyzing}
                data-testid="render-batch-btn"
                onClick={() => void handleRenderAll()}
              >
                {isRenderingBatch ? <Loader2 size={14} className="spin" /> : <Sparkles size={14} />}
                <span>{isRenderingBatch ? 'Rendering Batch...' : `Master & Verify All (${items.length})`}</span>
              </button>
            </div>
          </div>

          {statusMsg && (
            <div className="status-banner" style={{ marginBottom: '0.5rem' }}>
              <span>{statusMsg}</span>
            </div>
          )}

          <div className="batch-table-wrap">
            <table className="segment-table">
              <thead>
                <tr>
                  <th>Track</th>
                  <th>Len</th>
                  <th>Source LUFS</th>
                  <th>Crest</th>
                  <th>Cohesion Δ</th>
                  <th>Export</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <tr key={item.id}>
                    <td>{item.fileName}</td>
                    <td>{formatTime(item.durationSec)}</td>
                    <td>{item.analysis.loudness.integratedLufs.toFixed(1)} LUFS</td>
                    <td>{item.analysis.amplitude.crestFactorDb.toFixed(1)} dB</td>
                    <td>
                      {item.lufsDeltaFromAlbum >= 0 ? '+' : ''}
                      {item.lufsDeltaFromAlbum.toFixed(1)} dB
                    </td>
                    <td>
                      {item.status === 'rendering' && <Loader2 size={13} className="spin" />}
                      {item.status === 'analyzed' && <span className="mono-dim">Queued</span>}
                      {item.status === 'error' && (
                        <span className="badge badge--crit" title={item.error}>
                          Error
                        </span>
                      )}
                      {item.status === 'done' && item.artifact && (
                        <a
                          href={item.artifact.objectUrl}
                          download={item.artifact.fileName}
                          className="btn btn--primary btn--xs"
                        >
                          <CheckCircle2 size={12} />
                          <Download size={12} />
                          <span>{formatBytes(item.artifact.fileSizeBytes)}</span>
                        </a>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
