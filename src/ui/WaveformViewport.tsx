import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { X } from 'lucide-react';
import { bufferRegistry } from '../audio/bufferRegistry.ts';
import { selectMipLevel } from '../audio/waveformMipmap.ts';
import { useStudioStore } from '../state/studioStore.ts';
import { formatTime } from '../utils/format.ts';

export function WaveformViewport() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const dragStartSecRef = useRef<number | null>(null);
  const [hoverTimeSec, setHoverTimeSec] = useState<number | null>(null);
  const [containerWidth, setContainerWidth] = useState<number>(0);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width ?? 0;
      setContainerWidth(Math.floor(w));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const metadata = useStudioStore((s) => s.metadata);
  const waveformRevision = useStudioStore((s) => s.waveformRevision);
  const currentTimeSec = useStudioStore((s) => s.currentTimeSec);
  const selection = useStudioStore((s) => s.selection);
  const listenTarget = useStudioStore((s) => s.listenTarget);
  const seekTo = useStudioStore((s) => s.seekTo);
  const setSelection = useStudioStore((s) => s.setSelection);

  const durationSec = metadata?.durationSec ?? 0;

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container || !metadata) return;

    const mipmap =
      listenTarget === 'refined' && bufferRegistry.getProcessedMipmap()
        ? bufferRegistry.getProcessedMipmap()
        : bufferRegistry.getOriginalMipmap();
    if (!mipmap) return;

    const rect = container.getBoundingClientRect();
    const width = Math.max(300, Math.floor(rect.width));
    const height = Math.max(180, Math.floor(rect.height));
    const dpr = window.devicePixelRatio || 1;

    if (canvas.width !== Math.floor(width * dpr) || canvas.height !== Math.floor(height * dpr)) {
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.save();
    ctx.scale(dpr, dpr);

    // Background
    ctx.fillStyle = '#0d1017';
    ctx.fillRect(0, 0, width, height);

    const rulerHeight = 22;
    const laneAreaHeight = height - rulerHeight;
    const channelCount = Math.min(2, mipmap.channelCount);
    const laneHeight = laneAreaHeight / channelCount;

    // Time grid & ruler
    ctx.fillStyle = '#121722';
    ctx.fillRect(0, 0, width, rulerHeight);
    ctx.strokeStyle = '#1f2636';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, rulerHeight);
    ctx.lineTo(width, rulerHeight);
    ctx.stroke();

    const tickStepSec = durationSec <= 5 ? 0.5 : durationSec <= 30 ? 2 : durationSec <= 120 ? 10 : 30;
    ctx.fillStyle = '#7e8aa3';
    ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
    for (let t = 0; t <= durationSec; t += tickStepSec) {
      const x = (t / durationSec) * width;
      ctx.strokeStyle = '#192030';
      ctx.beginPath();
      ctx.moveTo(x, rulerHeight);
      ctx.lineTo(x, height);
      ctx.stroke();
      if (x + 44 < width) {
        const label = tickStepSec < 1 ? formatTime(t).slice(0, 7) : formatTime(t).slice(0, 5);
        ctx.fillText(label, x + 4, 14);
      }
    }

    // Selected time region overlay
    if (selection) {
      const x1 = (selection.startSec / durationSec) * width;
      const x2 = (selection.endSec / durationSec) * width;
      ctx.fillStyle = 'rgba(56, 189, 248, 0.14)';
      ctx.fillRect(x1, rulerHeight, Math.max(2, x2 - x1), laneAreaHeight);
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.7)';
      ctx.beginPath();
      ctx.moveTo(x1, rulerHeight);
      ctx.lineTo(x1, height);
      ctx.moveTo(x2, rulerHeight);
      ctx.lineTo(x2, height);
      ctx.stroke();
    }

    // Waveform drawing using selected mip level
    const samplesPerPixel = mipmap.lengthSamples / width;
    const level = selectMipLevel(mipmap, samplesPerPixel);
    const bucketsPerPixel = samplesPerPixel / level.bucketSize;
    const waveColor = listenTarget === 'refined' ? '#34d399' : '#38bdf8';

    for (let ch = 0; ch < channelCount; ch++) {
      const laneTop = rulerHeight + ch * laneHeight;
      const centerY = laneTop + laneHeight / 2;
      const halfAmp = (laneHeight - 14) / 2;
      const data = level.channels[ch];
      const totalBuckets = data.length / 2;

      // Center zero line
      ctx.strokeStyle = '#222b3d';
      ctx.beginPath();
      ctx.moveTo(0, centerY);
      ctx.lineTo(width, centerY);
      ctx.stroke();

      // Channel label
      ctx.fillStyle = '#6b768e';
      ctx.font = '10px ui-monospace, monospace';
      ctx.fillText(channelCount === 1 ? 'MONO' : ch === 0 ? 'L' : 'R', 8, laneTop + 14);

      ctx.fillStyle = waveColor;
      for (let px = 0; px < width; px++) {
        const bStart = Math.floor(px * bucketsPerPixel);
        const bEnd = Math.min(totalBuckets, Math.max(bStart + 1, Math.ceil((px + 1) * bucketsPerPixel)));
        let min = 1;
        let max = -1;
        for (let b = bStart; b < bEnd; b++) {
          const bMin = data[b * 2];
          const bMax = data[b * 2 + 1];
          if (bMin < min) min = bMin;
          if (bMax > max) max = bMax;
        }
        const yTop = centerY - max * halfAmp;
        const yBot = centerY - min * halfAmp;
        const barH = Math.max(1, yBot - yTop);
        ctx.fillRect(px, yTop, 1, barH);
      }
    }

    // Playhead cursor
    if (durationSec > 0) {
      const playX = Math.max(0, Math.min(width - 1, (currentTimeSec / durationSec) * width));
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(playX, 0);
      ctx.lineTo(playX, height);
      ctx.stroke();
    }

    // Hover cursor
    if (hoverTimeSec !== null && durationSec > 0) {
      const hx = (hoverTimeSec / durationSec) * width;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.2)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(hx, rulerHeight);
      ctx.lineTo(hx, height);
      ctx.stroke();
    }

    ctx.restore();
  }, [metadata, waveformRevision, currentTimeSec, selection, listenTarget, hoverTimeSec, durationSec, containerWidth]);

  function clientXToTime(clientX: number): number {
    const canvas = canvasRef.current;
    if (!canvas || durationSec <= 0) return 0;
    const rect = canvas.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    return ratio * durationSec;
  }

  function handlePointerDown(e: PointerEvent<HTMLCanvasElement>) {
    if (!metadata) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const t = clientXToTime(e.clientX);
    dragStartSecRef.current = t;
  }

  function handlePointerMove(e: PointerEvent<HTMLCanvasElement>) {
    if (!metadata) return;
    const t = clientXToTime(e.clientX);
    setHoverTimeSec(t);
    if (dragStartSecRef.current !== null && Math.abs(t - dragStartSecRef.current) > 0.05) {
      setSelection({
        startSec: Math.min(dragStartSecRef.current, t),
        endSec: Math.max(dragStartSecRef.current, t),
      });
    }
  }

  function handlePointerUp(e: PointerEvent<HTMLCanvasElement>) {
    if (!metadata) return;
    const start = dragStartSecRef.current;
    dragStartSecRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    const end = clientXToTime(e.clientX);
    if (start !== null && Math.abs(end - start) < 0.05) {
      seekTo(end);
    }
  }

  return (
    <section className="waveform-panel" aria-label="Waveform Timeline">
      <div className="waveform-header">
        <div className="waveform-title">
          <span className={`badge ${listenTarget === 'refined' ? 'badge--refined' : 'badge--orig'}`}>
            {listenTarget === 'refined' ? 'REFINED VIEW' : 'ORIGINAL VIEW'}
          </span>
          <span className="waveform-hint">Click to seek · Drag to select segment</span>
        </div>

        <div className="waveform-meta-right">
          {hoverTimeSec !== null && (
            <span className="mono-dim">Cursor {formatTime(hoverTimeSec)}</span>
          )}
          {selection && (
            <div className="selection-pill">
              <span>
                Sel: {formatTime(selection.startSec)} – {formatTime(selection.endSec)}
              </span>
              <button
                type="button"
                className="icon-btn"
                title="Clear segment selection"
                aria-label="Clear segment selection"
                onClick={() => setSelection(null)}
              >
                <X size={12} />
              </button>
            </div>
          )}
        </div>
      </div>

      <div ref={containerRef} className="waveform-canvas-wrap">
        <canvas
          ref={canvasRef}
          data-testid="waveform-canvas"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerLeave={() => setHoverTimeSec(null)}
        />
      </div>
    </section>
  );
}
