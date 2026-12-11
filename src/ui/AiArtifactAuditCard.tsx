import { Cpu, Sparkles } from 'lucide-react';
import { useStudioStore } from '../state/studioStore.ts';

export function AiArtifactAuditCard() {
  const original = useStudioStore((s) => s.originalAnalysis);
  const refined = useStudioStore((s) => s.refinedAnalysis);
  const musical = useStudioStore((s) => s.musicalAnalysis);
  const isRendering = useStudioStore((s) => s.isRendering);
  const runAdaptiveRefinement = useStudioStore((s) => s.runAdaptiveRefinement);

  if (!original) return null;

  const { spectral, amplitude, stereo, segmentDrift, trackCharacter } = original;

  const resonanceDetected =
    spectral.resonancePeaksHz.length > 0 &&
    spectral.resonanceSeverityDb >= 6.5 &&
    (spectral.harshnessDb > -4.5 || spectral.bandsDb.highMid2k_6k > spectral.bandsDb.mid500_2k - 5.5 || spectral.resonanceSeverityDb >= 11.0);
  const bwLimited = spectral.effectiveBandwidthHz < 17500;
  const squashedDynamics = amplitude.crestFactorDb < 7.5;
  const mudOrPhase =
    spectral.midBuildupDb >= 3.2 || (stereo !== null && stereo.subBassCorrelation < 0.4);
  const driftDetected = segmentDrift.driftDetected;

  const indicators = [
    {
      label: 'Metallic Sheen / Comb Rings',
      status: resonanceDetected ? 'warn' : 'ok',
      value: resonanceDetected
        ? `${spectral.resonancePeaksHz.slice(0, 3).join(', ')} Hz (+${spectral.resonanceSeverityDb.toFixed(1)} dB)`
        : 'No narrow spikes > 6.5 dB',
      after: refined
        ? refined.spectral.resonancePeaksHz.length === 0
          ? 'Cleared'
          : `${refined.spectral.resonancePeaksHz.length} peak(s) (+${refined.spectral.resonanceSeverityDb.toFixed(1)} dB)`
        : null,
    },
    {
      label: 'Codec Bandwidth Knee',
      status: bwLimited ? 'warn' : 'ok',
      value: bwLimited ? `Drops at ~${spectral.effectiveBandwidthHz} Hz` : `Full (${spectral.effectiveBandwidthHz} Hz)`,
      after: null,
    },
    {
      label: 'Transient / Dynamics Margin',
      status: squashedDynamics ? 'warn' : 'ok',
      value: `Crest ${amplitude.crestFactorDb.toFixed(1)} dB`,
      after: refined ? `Crest ${refined.amplitude.crestFactorDb.toFixed(1)} dB` : null,
    },
    {
      label: 'Low-Mid Mud & Sub Phase',
      status: mudOrPhase ? 'warn' : 'ok',
      value: `Mud ${spectral.midBuildupDb >= 0 ? '+' : ''}${spectral.midBuildupDb.toFixed(1)} dB${stereo ? ` · Sub Corr ${stereo.subBassCorrelation.toFixed(2)}` : ''}`,
      after: refined
        ? `Mud ${refined.spectral.midBuildupDb >= 0 ? '+' : ''}${refined.spectral.midBuildupDb.toFixed(1)} dB${refined.stereo ? ` · Sub ${refined.stereo.subBassCorrelation.toFixed(2)}` : ''}`
        : null,
    },
    {
      label: 'Section Level / L-R Drift',
      status: driftDetected ? 'warn' : 'ok',
      value: `Max jump ${segmentDrift.maxRmsJumpDb.toFixed(1)} dB`,
      after: refined ? `Max jump ${refined.segmentDrift.maxRmsJumpDb.toFixed(1)} dB` : null,
    },
  ];

  return (
    <section className="panel ai-audit-panel" data-testid="ai-artifact-audit">
      <div className="panel-header">
        <div className="panel-title">
          <Cpu size={15} />
          <h2>AI Artifact &amp; Mix Integrity Scan</h2>
          <span className="applied-pill" data-testid="track-character-label">
            {trackCharacter.label}
          </span>
        </div>
        <button
          type="button"
          className="btn btn--primary btn--sm"
          disabled={isRendering || amplitude.isDigitalSilence}
          data-testid="ai-repair-run-btn"
          onClick={() => void runAdaptiveRefinement()}
        >
          <Sparkles size={13} />
          <span>Run AI Artifact Repair</span>
        </button>
      </div>

      <div className="track-character-summary mono-dim">
        <span>{trackCharacter.summary}</span>
        <span>
          Sections: Intro {trackCharacter.introRmsDb.toFixed(1)} dB · Body {trackCharacter.bodyRmsDb.toFixed(1)} dB · Drop/Peak {trackCharacter.peakSectionRmsDb.toFixed(1)} dB
        </span>
      </div>

      <div className="musical-telemetry-strip mono-dim" data-testid="musical-telemetry-strip">
        {musical ? (
          <>
            <span>
              Tempo: <strong>{musical.bpm ? `${musical.bpm.toFixed(1)} BPM` : 'N/A'}</strong>
            </span>
            <span>·</span>
            <span>
              Key: <strong>{musical.key && musical.scale ? `${musical.key} ${musical.scale}` : 'N/A'}</strong>
            </span>
            <span>·</span>
            <span>
              Tuning:{' '}
              <strong>
                {musical.tuningHz ? `${musical.tuningHz.toFixed(1)} Hz` : 'N/A'}
                {musical.tuningCents !== null
                  ? ` (${musical.tuningCents >= 0 ? '+' : ''}${musical.tuningCents} cents)`
                  : ''}
              </strong>
            </span>
            <span>·</span>
            <span>
              EBU R128 LRA:{' '}
              <strong>{musical.ebur128LraLu !== null ? `${musical.ebur128LraLu.toFixed(1)} LU` : 'N/A'}</strong>
            </span>
          </>
        ) : (
          <span>Essentia WASM: extracting BPM, Key, Tuning Drift &amp; EBU R128 LRA...</span>
        )}
      </div>

      <div className="ai-audit-grid">
        {indicators.map((ind) => (
          <div className="ai-audit-item" key={ind.label}>
            <div className="ai-audit-top">
              <span className="ai-audit-label">{ind.label}</span>
              <span className={`ai-dot ai-dot--${ind.status}`} />
            </div>
            <div className="ai-audit-val">{ind.value}</div>
            {ind.after && <div className="ai-audit-after">After: {ind.after}</div>}
          </div>
        ))}
      </div>
    </section>
  );
}
