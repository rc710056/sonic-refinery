import type { TimeSelection } from '../types/audio.ts';

export interface PlaybackBounds {
  startSec: number;
  endSec: number;
  loop: boolean;
}

export function resolvePlaybackBounds(
  durationSec: number,
  selection: TimeSelection | null,
  loopSelection: boolean,
): PlaybackBounds {
  if (selection && selection.endSec - selection.startSec >= 0.05) {
    const startSec = Math.max(0, Math.min(durationSec, selection.startSec));
    const endSec = Math.max(startSec, Math.min(durationSec, selection.endSec));
    return { startSec, endSec, loop: loopSelection };
  }
  return { startSec: 0, endSec: Math.max(0, durationSec), loop: false };
}

export function computePlaybackCursor(
  anchorOffsetSec: number,
  anchorContextTimeSec: number,
  currentContextTimeSec: number,
  bounds: PlaybackBounds,
): { timeSec: number; finished: boolean } {
  const elapsed = Math.max(0, currentContextTimeSec - anchorContextTimeSec);
  const rawTime = anchorOffsetSec + elapsed;

  if (bounds.loop && bounds.endSec > bounds.startSec) {
    const span = bounds.endSec - bounds.startSec;
    if (rawTime >= bounds.startSec) {
      const wrapped = bounds.startSec + ((rawTime - bounds.startSec) % span);
      return { timeSec: wrapped, finished: false };
    }
  }

  if (rawTime >= bounds.endSec) {
    return { timeSec: bounds.endSec, finished: true };
  }

  return { timeSec: Math.max(0, rawTime), finished: false };
}
