import { Activity, Loader2 } from 'lucide-react';
import { useStudioStore } from '../state/studioStore.ts';
import type { SegmentIntervalSec } from '../types/analysis.ts';
import { formatTime } from '../utils/format.ts';

const BAND_LABELS: Array<{ key: keyof import('../types/analysis.ts').BandEnergyDb; label: string }> = [
  { key: 'subBass20_60', label: '20–60 Hz' },
  { key: 'bass60_200', label: '60–200 Hz' },
  { key: 'lowMid200_500', label: '200–500 Hz' },
  { key: 'mid500_2k', label: '500–2 kHz' },
  { key: 'highMid2k_6k', label: '2–6 kHz' },
  { key: 'presence6k_10k', label: '6–10 kHz' },
  { key: 'air10k_20k', label: '10–20 kHz' },
];

function dbToPercent(db: number): number {
  // Map -70 dBFS .. 0 dBFS to 0..100%
  return Math.max(0, Math.min(100, ((db + 70) / 70) * 100));
}

export function AnalysisPanel() {
  const report = useStudioStore((s) => s.originalAnalysis);
  const importStatus = useStudioStore((s) => s.importStatus);
  const analysisProgress = useStudioStore((s) => s.analysisProgress);
  const analysisConfig = useStudioStore((s) => s.analysisConfig);
  const reanalyzeOriginal = useStudioStore((s) => s.reanalyzeOriginal);
  const seekTo = useStudioStore((s) => s.seekTo);
  const setSelection = useStudioStore((s) => s.setSelection);

  if (importStatus === 'analyzing' && !report) {
    return (
      <section className="panel" data-testid="analysis-loading">
        <div className="panel-header">
          <Activity size={15} />
          <span>Running PCM Spectral &amp; Dynamics Analysis ({analysisProgress}%)</span>
          <Loader2 size={14} className="spin" />
        </div>
      </section>
    );
  }

  if (!report) return null;

  const { amplitude, loudness, spectral, stereo, silenceRegions, segments } = report;

  return (
    <section className="panel" data-testid="analysis-panel" aria-label="Audio Analysis">
      <div className="panel-header">
        <div className="panel-title">
          <Activity size={15} />
          <h2>Signal Analysis</h2>
          {importStatus === 'analyzing' && (
            <span className="mono-dim">Updating ({analysisProgress}%)...</span>
          )}
        </div>
        <label className="interval-control">
          <span>Segment Interval</span>
          <select
            value={analysisConfig.segmentIntervalSec}
            aria-label="Analysis Segment Interval"
            data-testid="analysis-interval-select"
            onChange={(e) =>
              void reanalyzeOriginal(Number(e.target.value) as SegmentIntervalSec)
            }
          >
            <option value={1}>1.0s</option>
            <option value={2}>2.0s</option>
            <option value={5}>5.0s</option>
          </select>
        </label>
      </div>

      <div className="analysis-grid">
        <div className="meter-block">
          <h3>Amplitude &amp; Loudness</h3>
          <dl className="metric-list">
            <div>
              <dt>Sample Peak</dt>
              <dd data-testid="metric-peak">{amplitude.samplePeakDb.toFixed(2)} dBFS</dd>
            </div>
            <div>
              <dt>Est. True Peak</dt>
              <dd>{amplitude.truePeakApproxDb.toFixed(2)} dBTP</dd>
            </div>
            <div>
              <dt>RMS Energy</dt>
              <dd data-testid="metric-rms">{amplitude.rmsDb.toFixed(2)} dBFS</dd>
            </div>
            <div>
              <dt>Crest Factor</dt>
              <dd data-testid="metric-crest">{amplitude.crestFactorDb.toFixed(2)} dB</dd>
            </div>
            <div>
              <dt>Integrated LUFS</dt>
              <dd>{loudness.integratedLufs.toFixed(1)} LUFS</dd>
            </div>
            <div>
              <dt>Loudness Var (σ)</dt>
              <dd>{loudness.loudnessVariationDb.toFixed(2)} dB</dd>
            </div>
            <div>
              <dt>Clipped Samples</dt>
              <dd className={amplitude.clippedSampleCount > 0 ? 'text-danger' : ''}>
                {amplitude.clippedSampleCount} ({amplitude.clippedRegions.length} runs)
              </dd>
            </div>
            <div>
              <dt>DC Offset</dt>
              <dd>{(amplitude.dcOffset * 100).toFixed(3)}%</dd>
            </div>
          </dl>
        </div>

        <div className="meter-block">
          <h3>7-Band Spectral Distribution</h3>
          <div className="band-bars">
            {BAND_LABELS.map(({ key, label }) => {
              const val = spectral.bandsDb[key];
              return (
                <div className="band-row" key={key}>
                  <span className="band-label">{label}</span>
                  <div className="band-track">
                    <div
                      className="band-fill"
                      style={{ width: `${dbToPercent(val)}%` }}
                    />
                  </div>
                  <span className="band-val">{val <= -115 ? '-∞' : `${val.toFixed(1)}`}</span>
                </div>
              );
            })}
          </div>
          <div className="sub-metrics">
            <span>Centroid: {Math.round(spectral.spectralCentroidHz)} Hz</span>
            <span>Flux: {spectral.spectralFluxMean.toFixed(3)}</span>
            <span>Sibilance: {spectral.sibilanceIndex.toFixed(2)}</span>
            <span>Tilt: {spectral.tonalTiltDb >= 0 ? '+' : ''}{spectral.tonalTiltDb.toFixed(1)} dB</span>
          </div>
        </div>

        <div className="meter-block">
          <h3>Stereo &amp; Phase</h3>
          {stereo ? (
            <dl className="metric-list">
              <div>
                <dt>Correlation</dt>
                <dd data-testid="metric-correlation">{stereo.correlationOverall.toFixed(3)}</dd>
              </div>
              <div>
                <dt>Sub-Bass (&lt;120Hz)</dt>
                <dd>{stereo.subBassCorrelation.toFixed(3)}</dd>
              </div>
              <div>
                <dt>Stereo Width</dt>
                <dd>{(stereo.stereoWidthRatio * 100).toFixed(1)}%</dd>
              </div>
              <div>
                <dt>L/R Imbalance</dt>
                <dd>
                  {stereo.channelImbalanceDb >= 0 ? '+' : ''}
                  {stereo.channelImbalanceDb.toFixed(2)} dB
                </dd>
              </div>
              <div>
                <dt>Mono Compat.</dt>
                <dd
                  data-testid="metric-mono-compat"
                  className={stereo.monoCompatible ? 'text-emerald' : 'text-danger'}
                >
                  {stereo.monoCompatible
                    ? `Safe (-${stereo.monoCompatibilityLossDb.toFixed(1)} dB)`
                    : `Risk (-${stereo.monoCompatibilityLossDb.toFixed(1)} dB)`}
                </dd>
              </div>
            </dl>
          ) : (
            <p className="mono-dim" data-testid="metric-stereo-mono">
              Mono signal (1 ch) — stereo correlation and width metrics not applicable.
            </p>
          )}

          <h3 style={{ marginTop: '0.75rem' }}>Silence / Low-Energy</h3>
          {silenceRegions.length === 0 ? (
            <p className="mono-dim">No silence regions (&lt; -55 dBFS, &ge; 0.5s) detected.</p>
          ) : (
            <ul className="silence-list">
              {silenceRegions.slice(0, 4).map((r, idx) => (
                <li key={idx}>
                  <button
                    type="button"
                    className="link-btn"
                    onClick={() => {
                      setSelection({ startSec: r.startSec, endSec: r.endSec });
                      seekTo(r.startSec);
                    }}
                  >
                    {formatTime(r.startSec)} – {formatTime(r.endSec)} ({r.rmsDb.toFixed(0)} dBFS)
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <div className="segments-wrap">
        <h3>Segment-by-Segment Timeline ({segments.length} segments)</h3>
        <div className="segments-scroll">
          <table className="segments-table">
            <thead>
              <tr>
                <th>Time</th>
                <th>RMS</th>
                <th>Peak</th>
                <th>Crest</th>
                <th>Centroid</th>
                <th>Low-Mid</th>
                <th>6–10k Tilt</th>
                <th>Corr</th>
              </tr>
            </thead>
            <tbody>
              {segments.map((seg) => (
                <tr
                  key={seg.index}
                  className={seg.isSilent ? 'seg-silent' : 'seg-row'}
                  onClick={() => {
                    setSelection({ startSec: seg.startSec, endSec: seg.endSec });
                    seekTo(seg.startSec);
                  }}
                >
                  <td>
                    {formatTime(seg.startSec)}–{formatTime(seg.endSec)}
                  </td>
                  <td>{seg.rmsDb.toFixed(1)}</td>
                  <td>{seg.peakDb.toFixed(1)}</td>
                  <td>{seg.crestFactorDb.toFixed(1)}</td>
                  <td>{seg.isSilent ? 'Silent' : `${Math.round(seg.spectralCentroidHz)} Hz`}</td>
                  <td>{seg.isSilent ? '—' : `${seg.lowMidBuildupDb.toFixed(1)} dB`}</td>
                  <td>{seg.isSilent ? '—' : `${seg.harshnessDb.toFixed(1)} dB`}</td>
                  <td>
                    {seg.stereoCorrelation === null ? '—' : seg.stereoCorrelation.toFixed(2)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
