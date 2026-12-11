import { ArrowLeftRight, Sparkles } from 'lucide-react';
import { useStudioStore } from '../state/studioStore.ts';
import { SideBySideSpectrum } from './SideBySideSpectrum.tsx';

interface DeltaRow {
  label: string;
  before: string;
  after: string;
  delta: string;
  tone: 'neutral' | 'improved' | 'warn';
}

function fmtDelta(val: number, unit: string, decimals = 2): string {
  const sign = val > 0 ? '+' : '';
  return `${sign}${val.toFixed(decimals)} ${unit}`;
}

export function ComparisonPanel() {
  const original = useStudioStore((s) => s.originalAnalysis);
  const refined = useStudioStore((s) => s.refinedAnalysis);
  const adaptiveProposal = useStudioStore((s) => s.adaptiveProposal);
  const listenTarget = useStudioStore((s) => s.listenTarget);
  const loudnessMatchEnabled = useStudioStore((s) => s.loudnessMatchEnabled);
  const loudnessMatchTrimDb = useStudioStore((s) => s.loudnessMatchTrimDb);
  const setListenTarget = useStudioStore((s) => s.setListenTarget);
  const setLoudnessMatchEnabled = useStudioStore((s) => s.setLoudnessMatchEnabled);
  const resetAllDsp = useStudioStore((s) => s.resetAllDsp);

  if (!original || !refined) return null;

  const rows: DeltaRow[] = [
    {
      label: 'Sample Peak',
      before: `${original.amplitude.samplePeakDb.toFixed(2)} dBFS`,
      after: `${refined.amplitude.samplePeakDb.toFixed(2)} dBFS`,
      delta: fmtDelta(refined.amplitude.samplePeakDb - original.amplitude.samplePeakDb, 'dB'),
      tone: refined.amplitude.samplePeakDb <= -0.95 ? 'improved' : 'neutral',
    },
    {
      label: 'Est. True Peak',
      before: `${original.amplitude.truePeakApproxDb.toFixed(2)} dBTP`,
      after: `${refined.amplitude.truePeakApproxDb.toFixed(2)} dBTP`,
      delta: fmtDelta(
        refined.amplitude.truePeakApproxDb - original.amplitude.truePeakApproxDb,
        'dB',
      ),
      tone:
        refined.amplitude.truePeakApproxDb < original.amplitude.truePeakApproxDb &&
        refined.amplitude.truePeakApproxDb <= -0.5
          ? 'improved'
          : 'neutral',
    },
    {
      label: 'RMS Energy',
      before: `${original.amplitude.rmsDb.toFixed(2)} dBFS`,
      after: `${refined.amplitude.rmsDb.toFixed(2)} dBFS`,
      delta: fmtDelta(refined.amplitude.rmsDb - original.amplitude.rmsDb, 'dB'),
      tone: 'neutral',
    },
    {
      label: 'Crest Factor',
      before: `${original.amplitude.crestFactorDb.toFixed(2)} dB`,
      after: `${refined.amplitude.crestFactorDb.toFixed(2)} dB`,
      delta: fmtDelta(refined.amplitude.crestFactorDb - original.amplitude.crestFactorDb, 'dB'),
      tone:
        refined.amplitude.crestFactorDb >= original.amplitude.crestFactorDb - 0.3
          ? 'neutral'
          : 'warn',
    },
    {
      label: 'Integrated LUFS',
      before: `${original.loudness.integratedLufs.toFixed(1)} LUFS`,
      after: `${refined.loudness.integratedLufs.toFixed(1)} LUFS`,
      delta: fmtDelta(refined.loudness.integratedLufs - original.loudness.integratedLufs, 'LU', 1),
      tone: 'neutral',
    },
    {
      label: 'Clipped Samples',
      before: `${original.amplitude.clippedSampleCount}`,
      after: `${refined.amplitude.clippedSampleCount}`,
      delta: `${refined.amplitude.clippedSampleCount - original.amplitude.clippedSampleCount}`,
      tone:
        refined.amplitude.clippedSampleCount < original.amplitude.clippedSampleCount
          ? 'improved'
          : refined.amplitude.clippedSampleCount > 0
            ? 'warn'
            : 'neutral',
    },
    {
      label: 'Spectral Centroid',
      before: `${Math.round(original.spectral.spectralCentroidHz)} Hz`,
      after: `${Math.round(refined.spectral.spectralCentroidHz)} Hz`,
      delta: fmtDelta(
        refined.spectral.spectralCentroidHz - original.spectral.spectralCentroidHz,
        'Hz',
        0,
      ),
      tone: 'neutral',
    },
    {
      label: 'Low-Mid Buildup',
      before: `${original.spectral.midBuildupDb.toFixed(2)} dB`,
      after: `${refined.spectral.midBuildupDb.toFixed(2)} dB`,
      delta: fmtDelta(refined.spectral.midBuildupDb - original.spectral.midBuildupDb, 'dB'),
      tone:
        Math.abs(refined.spectral.midBuildupDb) < Math.abs(original.spectral.midBuildupDb)
          ? 'improved'
          : 'neutral',
    },
    {
      label: '6–10k Harshness',
      before: `${original.spectral.harshnessDb.toFixed(2)} dB`,
      after: `${refined.spectral.harshnessDb.toFixed(2)} dB`,
      delta: fmtDelta(refined.spectral.harshnessDb - original.spectral.harshnessDb, 'dB'),
      tone:
        refined.spectral.harshnessDb < original.spectral.harshnessDb &&
        original.spectral.harshnessDb > 1.5
          ? 'improved'
          : 'neutral',
    },
  ];

  if (original.stereo && refined.stereo) {
    rows.push(
      {
        label: 'Sub-Bass Corr (<120Hz)',
        before: original.stereo.subBassCorrelation.toFixed(3),
        after: refined.stereo.subBassCorrelation.toFixed(3),
        delta: fmtDelta(
          refined.stereo.subBassCorrelation - original.stereo.subBassCorrelation,
          '',
          3,
        ),
        tone:
          refined.stereo.subBassCorrelation > original.stereo.subBassCorrelation + 0.05
            ? 'improved'
            : 'neutral',
      },
      {
        label: 'L/R Imbalance',
        before: `${original.stereo.channelImbalanceDb.toFixed(2)} dB`,
        after: `${refined.stereo.channelImbalanceDb.toFixed(2)} dB`,
        delta: fmtDelta(
          Math.abs(refined.stereo.channelImbalanceDb) -
            Math.abs(original.stereo.channelImbalanceDb),
          'dB',
        ),
        tone:
          Math.abs(refined.stereo.channelImbalanceDb) <
          Math.abs(original.stereo.channelImbalanceDb) - 0.3
            ? 'improved'
            : 'neutral',
      },
    );
  }

  return (
    <section className="panel" data-testid="comparison-panel" aria-label="Before and After Comparison">
      <div className="panel-header">
        <div className="panel-title">
          <ArrowLeftRight size={15} />
          <h2>Before / After Measurement Comparison</h2>
        </div>

        <div className="compare-controls">
          <div className="compare-listen-pills" role="group" aria-label="Side by side listen">
            <button
              type="button"
              className={`btn btn--sm ${listenTarget === 'original' ? 'btn--active' : 'btn--secondary'}`}
              data-testid="compare-listen-a"
              onClick={() => setListenTarget('original')}
            >
              Hear A (Original)
            </button>
            <button
              type="button"
              className={`btn btn--sm ${listenTarget === 'refined' ? 'btn--active' : 'btn--secondary'}`}
              data-testid="compare-listen-b"
              onClick={() => setListenTarget('refined')}
            >
              Hear B (Refined)
            </button>
            <button
              type="button"
              className={`btn btn--sm ${listenTarget === 'delta' ? 'btn--active' : 'btn--secondary'}`}
              data-testid="compare-listen-delta"
              onClick={() => setListenTarget('delta')}
            >
              Hear Δ (Removed)
            </button>
          </div>
          <label className="match-toggle">
            <input
              type="checkbox"
              checked={loudnessMatchEnabled}
              onChange={(e) => setLoudnessMatchEnabled(e.target.checked)}
            />
            <span>
              Loudness Match ({loudnessMatchTrimDb >= 0 ? '+' : ''}
              {loudnessMatchTrimDb.toFixed(2)} dB)
            </span>
          </label>
          <button
            type="button"
            className="btn btn--ghost btn--sm"
            onClick={() => void resetAllDsp()}
          >
            Reset to Original
          </button>
        </div>
      </div>

      <div className="side-by-side-cards" data-testid="side-by-side-cards">
        <div className={`sbs-card ${listenTarget === 'original' ? 'sbs-card--active-a' : ''}`}>
          <div className="sbs-head">
            <span className="badge badge--orig">A · ORIGINAL SOURCE</span>
            <span className="mono-dim">{original.loudness.integratedLufs.toFixed(1)} LUFS</span>
          </div>
          <div className="sbs-stats">
            <div><span>Bass (60–200 Hz)</span><strong>{original.spectral.bandsDb.bass60_200.toFixed(1)} dB</strong></div>
            <div><span>Low-Mid (200–500)</span><strong>{original.spectral.bandsDb.lowMid200_500.toFixed(1)} dB</strong></div>
            <div><span>Presence (6–10k)</span><strong>{original.spectral.bandsDb.presence6k_10k.toFixed(1)} dB</strong></div>
            <div><span>Crest / Peak</span><strong>{original.amplitude.crestFactorDb.toFixed(1)} dB / {original.amplitude.samplePeakDb.toFixed(1)}</strong></div>
          </div>
        </div>

        <div className={`sbs-card ${listenTarget === 'refined' ? 'sbs-card--active-b' : ''}`}>
          <div className="sbs-head">
            <span className="badge badge--refined">B · REFINED OUTPUT</span>
            <span className="mono-dim">{refined.loudness.integratedLufs.toFixed(1)} LUFS</span>
          </div>
          <div className="sbs-stats">
            <div><span>Bass (60–200 Hz)</span><strong>{refined.spectral.bandsDb.bass60_200.toFixed(1)} dB</strong></div>
            <div><span>Low-Mid (200–500)</span><strong>{refined.spectral.bandsDb.lowMid200_500.toFixed(1)} dB</strong></div>
            <div><span>Presence (6–10k)</span><strong>{refined.spectral.bandsDb.presence6k_10k.toFixed(1)} dB</strong></div>
            <div><span>Crest / Peak</span><strong>{refined.amplitude.crestFactorDb.toFixed(1)} dB / {refined.amplitude.samplePeakDb.toFixed(1)}</strong></div>
          </div>
        </div>
      </div>

      <SideBySideSpectrum original={original.spectral} refined={refined.spectral} />

      {adaptiveProposal && (
        <div className="adaptive-summary" data-testid="adaptive-rationale">
          <div className="adaptive-title">
            <Sparkles size={14} className="text-emerald" />
            <strong>Profile: {adaptiveProposal.profileName}</strong>
          </div>
          <ul className="adaptive-decisions">
            {adaptiveProposal.decisions.map((d, i) => (
              <li key={i}>
                <span className={`dec-pill dec-pill--${d.action}`}>{d.action.toUpperCase()}</span>
                <code>{d.moduleId}</code> — {d.reason}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="segments-scroll">
        <table className="segments-table compare-table">
          <thead>
            <tr>
              <th>Metric</th>
              <th>Original (A)</th>
              <th>Refined (B)</th>
              <th>Delta (B - A)</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.label}>
                <td>{r.label}</td>
                <td>{r.before}</td>
                <td>{r.after}</td>
                <td className={`delta-${r.tone}`}>{r.delta}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
