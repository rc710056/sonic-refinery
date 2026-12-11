import { useRef, useState, type DragEvent } from 'react';
import { Upload, AlertTriangle, FileAudio, Loader2 } from 'lucide-react';
import { useStudioStore } from '../state/studioStore.ts';

export function ImportZone({ compact = false }: { compact?: boolean }) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const importStatus = useStudioStore((s) => s.importStatus);
  const importError = useStudioStore((s) => s.importError);
  const importFile = useStudioStore((s) => s.importFile);

  const isBusy =
    importStatus === 'validating' ||
    importStatus === 'decoding' ||
    importStatus === 'waveform' ||
    importStatus === 'analyzing';

  function handleFiles(files: FileList | null) {
    if (!files || files.length === 0 || isBusy) return;
    void importFile(files[0]);
  }

  function handleDragOver(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    e.stopPropagation();
    if (!isDragging) setIsDragging(true);
  }

  function handleDragLeave(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  }

  function handleDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    handleFiles(e.dataTransfer.files);
  }

  return (
    <div
      className={`import-zone ${compact ? 'import-zone--compact' : ''} ${isDragging ? 'import-zone--dragging' : ''}`}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      data-testid="import-dropzone"
    >
      <input
        ref={inputRef}
        type="file"
        accept=".mp3,.wav,.flac,audio/mpeg,audio/wav,audio/x-wav,audio/flac"
        style={{ display: 'none' }}
        data-testid="audio-file-input"
        onChange={(e) => {
          handleFiles(e.target.files);
          e.target.value = '';
        }}
      />

      {compact ? (
        <div className="import-compact-row">
          <button
            type="button"
            className="btn btn--secondary"
            disabled={isBusy}
            onClick={() => inputRef.current?.click()}
          >
            {isBusy ? <Loader2 size={14} className="spin" /> : <Upload size={14} />}
            <span>{isBusy ? `Importing (${importStatus})...` : 'Load New Track'}</span>
          </button>
        </div>
      ) : (
        <div className="import-hero">
          <div className="import-icon-ring">
            {isBusy ? (
              <Loader2 size={28} className="spin" />
            ) : (
              <FileAudio size={28} />
            )}
          </div>
          <h2>Drop an audio file to inspect &amp; refine</h2>
          <p className="import-sub">
            Supports <strong>WAV</strong>, <strong>MP3</strong>, and <strong>FLAC</strong> (browser-decoded locally).
            Original PCM stays untouched; all processing is non-destructive and reversible.
          </p>
          <button
            type="button"
            className="btn btn--primary"
            disabled={isBusy}
            onClick={() => inputRef.current?.click()}
          >
            <Upload size={16} />
            <span>{isBusy ? `Processing (${importStatus})...` : 'Browse Audio File'}</span>
          </button>
          <span className="import-limits">Max 250 MB / 20 min · 100% local processing</span>
        </div>
      )}

      {importError && (
        <div className="status-banner status-banner--error" role="alert" data-testid="import-error">
          <AlertTriangle size={16} />
          <span>{importError}</span>
        </div>
      )}
    </div>
  );
}
