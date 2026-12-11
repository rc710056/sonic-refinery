import { Play, Pause, Square, Repeat, Volume2 } from 'lucide-react';
import { useStudioStore } from '../state/studioStore.ts';
import { formatTime } from '../utils/format.ts';

export function TransportBar() {
  const metadata = useStudioStore((s) => s.metadata);
  const playbackStatus = useStudioStore((s) => s.playbackStatus);
  const currentTimeSec = useStudioStore((s) => s.currentTimeSec);
  const volume = useStudioStore((s) => s.volume);
  const selection = useStudioStore((s) => s.selection);
  const loopSelection = useStudioStore((s) => s.loopSelection);
  const listenTarget = useStudioStore((s) => s.listenTarget);
  const hasRefined = useStudioStore((s) => s.refinedAnalysis !== null);
  const loudnessMatchEnabled = useStudioStore((s) => s.loudnessMatchEnabled);
  const togglePlayPause = useStudioStore((s) => s.togglePlayPause);
  const stopPlayback = useStudioStore((s) => s.stopPlayback);
  const setVolume = useStudioStore((s) => s.setVolume);
  const setLoopSelection = useStudioStore((s) => s.setLoopSelection);
  const setListenTarget = useStudioStore((s) => s.setListenTarget);
  const setLoudnessMatchEnabled = useStudioStore((s) => s.setLoudnessMatchEnabled);

  const disabled = !metadata;
  const durationSec = metadata?.durationSec ?? 0;

  return (
    <div className="transport-bar" role="region" aria-label="Playback Controls">
      <div className="transport-buttons">
        <button
          type="button"
          className="btn btn--primary btn--transport"
          disabled={disabled}
          aria-label={playbackStatus === 'playing' ? 'Pause' : 'Play'}
          data-testid="transport-play-pause"
          onClick={() => void togglePlayPause()}
        >
          {playbackStatus === 'playing' ? <Pause size={16} /> : <Play size={16} />}
          <span>{playbackStatus === 'playing' ? 'Pause' : 'Play'}</span>
        </button>

        <button
          type="button"
          className="btn btn--secondary btn--transport"
          disabled={disabled}
          aria-label="Stop"
          data-testid="transport-stop"
          onClick={stopPlayback}
        >
          <Square size={14} />
          <span>Stop</span>
        </button>

        <button
          type="button"
          className={`btn btn--secondary ${loopSelection ? 'btn--active' : ''}`}
          disabled={disabled || !selection}
          title={selection ? 'Loop selected segment' : 'Select a waveform region to loop'}
          aria-pressed={loopSelection}
          onClick={() => setLoopSelection(!loopSelection)}
        >
          <Repeat size={14} />
          <span>Loop Sel</span>
        </button>
      </div>

      <div className="ab-switch" role="group" aria-label="A/B Listen Target">
        <button
          type="button"
          className={`ab-btn ${listenTarget === 'original' ? 'ab-btn--active-orig' : ''}`}
          disabled={disabled}
          data-testid="ab-original"
          onClick={() => setListenTarget('original')}
        >
          A · Original
        </button>
        <button
          type="button"
          className={`ab-btn ${listenTarget === 'refined' ? 'ab-btn--active-ref' : ''}`}
          disabled={disabled || !hasRefined}
          data-testid="ab-refined"
          onClick={() => setListenTarget('refined')}
        >
          B · Refined
        </button>
        <button
          type="button"
          className={`ab-btn ${listenTarget === 'delta' ? 'ab-btn--active-delta' : ''}`}
          disabled={disabled || !hasRefined}
          title="Listen only to the difference removed/changed between Original and Refined"
          data-testid="ab-delta"
          onClick={() => setListenTarget('delta')}
        >
          Δ · Diff
        </button>
        <label className="match-toggle" title="Compensate gain difference during A/B listening">
          <input
            type="checkbox"
            checked={loudnessMatchEnabled}
            disabled={!hasRefined}
            data-testid="ab-loudness-match"
            onChange={(e) => setLoudnessMatchEnabled(e.target.checked)}
          />
          <span>Match Loudness</span>
        </label>
      </div>

      <div className="transport-clock" data-testid="transport-clock">
        <span className="clock-current">{formatTime(currentTimeSec)}</span>
        <span className="clock-sep">/</span>
        <span className="clock-total">{formatTime(durationSec)}</span>
      </div>

      <div className="transport-volume">
        <Volume2 size={15} />
        <input
          type="range"
          min={0}
          max={1}
          step={0.01}
          value={volume}
          aria-label="Master Volume"
          data-testid="transport-volume"
          onChange={(e) => setVolume(Number(e.target.value))}
        />
        <span className="mono-dim">{Math.round(volume * 100)}%</span>
      </div>
    </div>
  );
}
