import { useEffect, useRef } from 'react';
import { computeChainEqResponseDb } from '../dsp/eqResponse.ts';
import type { SpectralMetrics } from '../types/analysis.ts';
import type { DspChainConfig } from '../types/dsp.ts';

interface Props {
  original: SpectralMetrics;
  refined: SpectralMetrics | null;
  dspChain: DspChainConfig;
  sampleRate: number;
}

const FREQ_TICKS = [30, 60, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];

export function EqSpectrumCanvas({ original, refined, dspChain, sampleRate }: Props) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;

    const draw = () => {
      const rect = wrap.getBoundingClientRect();
      const width = Math.max(320, Math.floor(rect.width));
      const height = 210;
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

      const padLeft = 36;
      const padRight = 34;
      const padTop = 14;
      const padBottom = 24;
      const plotW = width - padLeft - padRight;
      const plotH = height - padTop - padBottom;

      const dbMin = -80;
      const dbMax = -5;
      const mapSpecY = (db: number) => {
        const clamped = Math.max(dbMin, Math.min(dbMax, db));
        return padTop + ((dbMax - clamped) / (dbMax - dbMin)) * plotH;
      };

      const eqMin = -12;
      const eqMax = 12;
      const mapEqY = (db: number) => {
        const clamped = Math.max(eqMin, Math.min(eqMax, db));
        return padTop + ((eqMax - clamped) / (eqMax - eqMin)) * plotH;
      };

      // Grid lines
      ctx.font = '10px ui-monospace, monospace';
      for (const db of [-20, -40, -60]) {
        const y = mapSpecY(db);
        ctx.strokeStyle = '#1b2232';
        ctx.beginPath();
        ctx.moveTo(padLeft, y);
        ctx.lineTo(width - padRight, y);
        ctx.stroke();
        ctx.fillStyle = '#6c7790';
        ctx.fillText(`${db}`, 4, y + 3);
      }

      // 0 dB EQ center line + right-axis EQ dB labels
      const zeroEqY = mapEqY(0);
      ctx.strokeStyle = '#28334a';
      ctx.beginPath();
      ctx.moveTo(padLeft, zeroEqY);
      ctx.lineTo(width - padRight, zeroEqY);
      ctx.stroke();
      ctx.fillStyle = '#f59e0b';
      ctx.fillText('+6', width - padRight + 4, mapEqY(6) + 3);
      ctx.fillText(' 0', width - padRight + 4, zeroEqY + 3);
      ctx.fillText('-6', width - padRight + 4, mapEqY(-6) + 3);

      // Log frequency grid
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
      const refCurve = refined?.spectrumCurveDb ?? null;
      const n = origCurve.length;
      if (n >= 2) {
        const mapX = (i: number) => padLeft + (i / (n - 1)) * plotW;

        if (refCurve && refCurve.length === n) {
          ctx.fillStyle = 'rgba(245, 158, 11, 0.12)';
          ctx.beginPath();
          for (let i = 0; i < n; i++) {
            const x = mapX(i);
            const y = mapSpecY(origCurve[i]);
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          for (let i = n - 1; i >= 0; i--) {
            ctx.lineTo(mapX(i), mapSpecY(refCurve[i]));
          }
          ctx.closePath();
          ctx.fill();
        }

        // Original Spectrum (Cyan dashed)
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 1.6;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        for (let i = 0; i < n; i++) {
          const x = mapX(i);
          const y = mapSpecY(origCurve[i]);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
        ctx.setLineDash([]);

        // Refined Spectrum (Emerald solid)
        if (refCurve && refCurve.length === n) {
          ctx.strokeStyle = '#34d399';
          ctx.lineWidth = 2.0;
          ctx.beginPath();
          for (let i = 0; i < n; i++) {
            const x = mapX(i);
            const y = mapSpecY(refCurve[i]);
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.stroke();
        }
      }

      // Live Biquad EQ Transfer Curve (Amber)
      const eqCurve = computeChainEqResponseDb(dspChain, sampleRate, 48);
      if (eqCurve.length >= 2) {
        ctx.strokeStyle = '#f59e0b';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        for (let i = 0; i < eqCurve.length; i++) {
          const x = padLeft + (i / (eqCurve.length - 1)) * plotW;
          const y = mapEqY(eqCurve[i]);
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
  }, [original, refined, dspChain, sampleRate]);

  return (
    <div className="spectrum-compare-box" data-testid="eq-spectrum-canvas-box">
      <div className="spectrum-legend">
        <span>Live Spectrum &amp; Corrective EQ Curve (20 Hz – 20 kHz)</span>
        <div className="legend-items">
          <span className="legend-orig">- - Original</span>
          {refined && <span className="legend-ref">── Refined</span>}
          <span className="legend-delta">── EQ Response (±12 dB)</span>
        </div>
      </div>
      <div ref={wrapRef} className="spectrum-canvas-wrap" style={{ height: 210 }}>
        <canvas ref={canvasRef} data-testid="eq-spectrum-canvas" />
      </div>
    </div>
  );
}
