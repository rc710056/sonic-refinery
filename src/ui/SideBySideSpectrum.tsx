import { useEffect, useRef } from 'react';
import type { SpectralMetrics } from '../types/analysis.ts';

interface Props {
  original: SpectralMetrics;
  refined: SpectralMetrics;
}

const FREQ_TICKS = [30, 60, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];

export function SideBySideSpectrum({ original, refined }: Props) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;

    const draw = () => {
      const rect = wrap.getBoundingClientRect();
      const width = Math.max(320, Math.floor(rect.width));
      const height = 190;
      const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;

      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.save();
      ctx.scale(dpr, dpr);

      ctx.fillStyle = '#0b0e14';
      ctx.fillRect(0, 0, width, height);

      const padLeft = 34;
      const padRight = 12;
      const padTop = 14;
      const padBottom = 24;
      const plotW = width - padLeft - padRight;
      const plotH = height - padTop - padBottom;

      const dbMin = -80;
      const dbMax = -5;
      const mapY = (db: number) => {
        const clamped = Math.max(dbMin, Math.min(dbMax, db));
        return padTop + ((dbMax - clamped) / (dbMax - dbMin)) * plotH;
      };

      // Horizontal dB grid
      ctx.font = '10px ui-monospace, monospace';
      for (const db of [-20, -40, -60]) {
        const y = mapY(db);
        ctx.strokeStyle = '#1b2232';
        ctx.beginPath();
        ctx.moveTo(padLeft, y);
        ctx.lineTo(width - padRight, y);
        ctx.stroke();
        ctx.fillStyle = '#6c7790';
        ctx.fillText(`${db}`, 4, y + 3);
      }

      // Log frequency ticks
      for (const f of FREQ_TICKS) {
        const ratio = Math.log(f / 20) / Math.log(20000 / 20);
        const x = padLeft + ratio * plotW;
        ctx.strokeStyle = '#181f2e';
        ctx.beginPath();
        ctx.moveTo(x, padTop);
        ctx.lineTo(x, padTop + plotH);
        ctx.stroke();
        ctx.fillStyle = '#6c7790';
        const label = f >= 1000 ? `${f / 1000}k` : `${f}`;
        ctx.fillText(label, x - 8, height - 7);
      }

      const origCurve = original.spectrumCurveDb;
      const refCurve = refined.spectrumCurveDb;
      const n = Math.min(origCurve.length, refCurve.length);
      if (n >= 2) {
        const mapX = (i: number) => padLeft + (i / (n - 1)) * plotW;

        // Shaded cut/attenuation delta between Original and Refined
        ctx.fillStyle = 'rgba(245, 158, 11, 0.14)';
        ctx.beginPath();
        for (let i = 0; i < n; i++) {
          const x = mapX(i);
          const y = mapY(origCurve[i]);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        for (let i = n - 1; i >= 0; i--) {
          ctx.lineTo(mapX(i), mapY(refCurve[i]));
        }
        ctx.closePath();
        ctx.fill();

        // Original curve (Cyan dashed)
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 1.7;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        for (let i = 0; i < n; i++) {
          const x = mapX(i);
          const y = mapY(origCurve[i]);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
        ctx.setLineDash([]);

        // Refined curve (Emerald solid)
        ctx.strokeStyle = '#34d399';
        ctx.lineWidth = 2.1;
        ctx.beginPath();
        for (let i = 0; i < n; i++) {
          const x = mapX(i);
          const y = mapY(refCurve[i]);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }

      ctx.restore();
    };

    draw();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(draw) : null;
    ro?.observe(wrap);
    return () => ro?.disconnect();
  }, [original, refined]);

  return (
    <div className="spectrum-compare-box" data-testid="side-by-side-spectrum">
      <div className="spectrum-legend">
        <span>Frequency Spectrum Difference (20 Hz – 20 kHz)</span>
        <div className="legend-items">
          <span className="legend-orig">- - Original (A)</span>
          <span className="legend-ref">── Refined (B)</span>
          <span className="legend-delta">■ Shaded Δ Changed</span>
        </div>
      </div>
      <div ref={wrapRef} className="spectrum-canvas-wrap">
        <canvas ref={canvasRef} />
      </div>
    </div>
  );
}
