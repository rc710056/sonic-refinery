import { useEffect } from 'react';
import { AlertTriangle, Trash2, Waves } from 'lucide-react';
import { bufferRegistry } from './audio/bufferRegistry.ts';
import { useStudioStore } from './state/studioStore.ts';
import { BatchCohesionPanel } from './ui/BatchCohesionPanel.tsx';
import { ImportZone } from './ui/ImportZone.tsx';
import { StudioConsole } from './ui/StudioConsole.tsx';
import { TransportBar } from './ui/TransportBar.tsx';
import { WaveformViewport } from './ui/WaveformViewport.tsx';
import { formatBytes, formatTime } from './utils/format.ts';

export function App() {
  const metadata = useStudioStore((s) => s.metadata);
  const clearTrack = useStudioStore((s) => s.clearTrack);

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'select' || tag === 'textarea') {
        return;
      }

      const state = useStudioStore.getState();
      if (!state.metadata) return;

      if (e.code === 'Space') {
        e.preventDefault();
        void state.togglePlayPause();
      } else if (e.key.toLowerCase() === 'c' && !e.ctrlKey && !e.metaKey) {
        if (bufferRegistry.getProcessed()) {
          state.setListenTarget(state.listenTarget === 'original' ? 'refined' : 'original');
        }
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) {
          void state.redoDsp();
        } else {
          void state.undoDsp();
        }
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        void state.redoDsp();
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  return (
    <div className="studio-shell">
      <header className="studio-header">
        <div className="brand">
          <Waves size={20} className="brand-icon" />
          <div>
            <h1>Sonic Refinery</h1>
            <span className="brand-sub">AI Music Finishing, Corrective Mastering &amp; Audio Refinement Studio</span>
          </div>
        </div>

        <div className="header-actions">
          {metadata && <ImportZone compact />}
          {metadata && (
            <button
              type="button"
              className="btn btn--ghost"
              title="Unload track"
              onClick={clearTrack}
            >
              <Trash2 size={14} />
              <span>Unload</span>
            </button>
          )}
        </div>
      </header>

      {metadata && (
        <div className="track-strip" data-testid="track-metadata">
          <span className="track-name" title={metadata.fileName}>
            {metadata.fileName}
          </span>
          <span className="track-chip">{metadata.format.toUpperCase()}</span>
          <span className="track-chip">{metadata.sampleRate} Hz</span>
          <span className="track-chip">
            {metadata.channelCount === 1 ? 'Mono (1 ch)' : `${metadata.channelCount} ch`}
          </span>
          <span className="track-chip">{formatTime(metadata.durationSec)}</span>
          <span className="track-chip">{formatBytes(metadata.fileSizeBytes)}</span>
        </div>
      )}

      {metadata && metadata.warnings.length > 0 && (
        <div className="status-banner status-banner--warn">
          <AlertTriangle size={15} />
          <span>{metadata.warnings.join(' · ')}</span>
        </div>
      )}

      <main className="studio-main">
        {!metadata ? (
          <div className="workspace-stack">
            <ImportZone />
            <BatchCohesionPanel />
          </div>
        ) : (
          <div className="workspace-stack">
            <TransportBar />
            <WaveformViewport />
            <StudioConsole />
          </div>
        )}
      </main>

      <footer className="studio-footer">
        <span>
          Shortcuts: <code>Space</code> Play/Pause · <code>C</code> A/B Toggle · <code>Ctrl+Z</code>/<code>Ctrl+Y</code> Undo/Redo
        </span>
        <span>
          Measurements reflect objective PCM metrics; perceptual quality remains subjective.
        </span>
      </footer>
    </div>
  );
}
