import { useMemo, useRef, useState } from 'react';
import { Disc, Loader2, Radio, Scissors, Sparkles, Upload, X } from 'lucide-react';
import { compareTrackToReference } from '../analysis/referenceMatcher.ts';
import { evaluateStreamingTargets } from '../analysis/streamingTargets.ts';
import type { FadeCurveType } from '../dsp/trimAndFade.ts';
import { useStudioStore } from '../state/studioStore.ts';
import { formatTime } from '../utils/format.ts';

export function PrePublishPanel() {
  const metadata = useStudioStore((s) => s.metadata);
  const originalAnalysis = useStudioStore((s) => s.originalAnalysis);
  const refinedAnalysis = useStudioStore((s) => s.refinedAnalysis);
  const musicalAnalysis = useStudioStore((s) => s.musicalAnalysis);
  const trimFade = useStudioStore((s) => s.trimFade);
  const referenceTrack = useStudioStore((s) => s.referenceTrack);
  const referenceLoading = useStudioStore((s) => s.referenceLoading);
  const referenceError = useStudioStore((s) => s.referenceError);
  const isRendering = useStudioStore((s) => s.isRendering);

  const updateTrimFade = useStudioStore((s) => s.updateTrimFade);
  const autoSuggestTrim = useStudioStore((s) => s.autoSuggestTrim);
  const loadReferenceFile = useStudioStore((s) => s.loadReferenceFile);
  const clearReferenceTrack = useStudioStore((s) => s.clearReferenceTrack);
  const applyReferenceMatch = useStudioStore((s) => s.applyReferenceMatch);
  const alignGainToPlatform = useStudioStore((s) => s.alignGainToPlatform);

  const refInputRef = useRef<HTMLInputElement>(null);
  const [matchStrength, setMatchStrength] = useState(70);

  const activeReport = refinedAnalysis ?? originalAnalysis;

  const refComparison = useMemo(() => {
    if (!activeReport || !referenceTrack) return null;
    return compareTrackToReference(activeReport, referenceTrack.report);
  }, [activeReport, referenceTrack]);

  const streamingAudits = useMemo(() => {
    if (!activeReport) return [];
    return evaluateStreamingTargets(activeReport, musicalAnalysis?.ebur128LraLu ?? null);
  }, [activeReport, musicalAnalysis?.ebur128LraLu]);

  if (!metadata || !activeReport) return null;

  const effectiveEnd = trimFade.endSec > 0 ? trimFade.endSec : metadata.durationSec;
  const trimmedDuration = trimFade.enabled
    ? Math.max(0.05, effectiveEnd - trimFade.startSec)
    : metadata.durationSec;

  return (
    <div className="console-pane" data-testid="prepublish-panel">
      {/* 1. Reference Track Matcher */}
      <section className="panel" data-testid="reference-matcher-panel">
        <div className="panel-header">
          <div className="panel-title">
            <Disc size={15} />
            <h2>Commercial Reference Track Matcher</h2>
            {refComparison && (
              <span className="applied-pill" data-testid="reference-match-score">
                {refComparison.matchScorePct}% Tonal Match
              </span>
            )}
          </div>
          <div className="preset-actions">
            <input
              ref={refInputRef}
              type="file"
              accept=".wav,.wave,.mp3,.flac,.m4a,.aac,audio/*"
              className="sr-only"
              data-testid="reference-file-input"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void loadReferenceFile(file);
                e.target.value = '';
              }}
            />
            <button
              type="button"
              className="btn btn--secondary btn--sm"
              disabled={referenceLoading}
              data-testid="upload-reference-btn"
              onClick={() => refInputRef.current?.click()}
            >
              {referenceLoading ? <Loader2 size={14} className="spin" /> : <Upload size={14} />}
              <span>{referenceTrack ? 'Replace Reference Track' : 'Load Reference Track'}</span>
            </button>
            {referenceTrack && (
              <button
                type="button"
                className="btn btn--ghost btn--xs"
                onClick={clearReferenceTrack}
              >
                <X size={13} />
              </button>
            )}
          </div>
        </div>

        {referenceError && (
          <div className="status-banner status-banner--error" role="alert">
            {referenceError}
          </div>
        )}

        {!referenceTrack ? (
          <p className="mono-dim" style={{ margin: 0, fontSize: '0.76rem' }}>
            Upload a commercial human-mastered song to compare 7 tonal bands, LUFS, Crest Factor, and Stereo Width against your AI track—and apply a safe ±4 dB EQ match.
          </p>
        ) : refComparison ? (
          <div className="reference-body">
            <div className="track-character-summary mono-dim">
              <span>
                Reference: <strong>{referenceTrack.fileName}</strong> ({referenceTrack.report.loudness.integratedLufs.toFixed(1)} LUFS · Crest {referenceTrack.report.amplitude.crestFactorDb.toFixed(1)} dB)
              </span>
              <span>{refComparison.summaryNote}</span>
            </div>

            <div className="band-diff-grid">
              {refComparison.bandDiffs.map((b) => {
                const sign = b.deltaDb > 0 ? '+' : '';
                const barWidth = Math.min(100, Math.abs(b.deltaDb) * 12);
                return (
                  <div key={b.id} className="band-diff-row">
                    <span className="band-diff-label">{b.label}</span>
                    <div className="band-diff-bar-track">
                      <div
                        className={`band-diff-bar-fill ${b.deltaDb >= 0 ? 'band-diff-bar-fill--boost' : 'band-diff-bar-fill--cut'}`}
                        style={{ width: `${barWidth}%` }}
                      />
                    </div>
                    <span className="band-diff-val">
                      {sign}
                      {b.deltaDb.toFixed(1)} dB
                    </span>
                  </div>
                );
              })}
            </div>

            <div className="reference-apply-row">
              <div className="slider-row" style={{ flex: 1 }}>
                <span className="slider-label">Match Strength</span>
                <input
                  type="range"
                  min={15}
                  max={100}
                  step={5}
                  value={matchStrength}
                  onChange={(e) => setMatchStrength(Number(e.target.value))}
                />
                <span className="slider-val">{matchStrength}%</span>
              </div>
              <button
                type="button"
                className="btn btn--primary btn--sm"
                disabled={isRendering}
                data-testid="apply-reference-match-btn"
                onClick={() => void applyReferenceMatch(matchStrength)}
              >
                <Sparkles size={14} />
                <span>Apply Reference EQ Match</span>
              </button>
            </div>
          </div>
        ) : null}
      </section>

      {/* 2. Intro/Outro Trim, Boundary De-Click & Musical Fades */}
      <section className="panel" data-testid="trim-fade-panel">
        <div className="panel-header">
          <div className="panel-title">
            <Scissors size={15} />
            <h2>Intro / Outro Trim, Boundary De-Click &amp; Fade-In / Fade-Out</h2>
            <span className="mono-dim" style={{ fontSize: '0.73rem' }}>
              Export Length: <strong>{formatTime(trimmedDuration)}</strong>
            </span>
          </div>
          <div className="preset-actions">
            <button
              type="button"
              className="btn btn--secondary btn--sm"
              data-testid="auto-trim-btn"
              onClick={autoSuggestTrim}
            >
              Auto-Trim Dead Silence
            </button>
            <label className="stem-route-toggle">
              <input
                type="checkbox"
                checked={trimFade.enabled}
                data-testid="trim-fade-enabled-toggle"
                onChange={(e) => updateTrimFade({ enabled: e.target.checked })}
              />
              <span>Apply on Export</span>
            </label>
          </div>
        </div>

        <div className="export-grid">
          <label className="export-field">
            <span>Start Trim (sec)</span>
            <input
              type="number"
              min={0}
              max={Math.max(0, effectiveEnd - 0.1)}
              step={0.05}
              value={trimFade.startSec}
              data-testid="trim-start-input"
              onChange={(e) =>
                updateTrimFade({ enabled: true, startSec: Math.max(0, Number(e.target.value)) })
              }
            />
          </label>

          <label className="export-field">
            <span>End Trim (sec)</span>
            <input
              type="number"
              min={Math.min(metadata.durationSec, trimFade.startSec + 0.1)}
              max={metadata.durationSec}
              step={0.05}
              value={Number(effectiveEnd.toFixed(2))}
              data-testid="trim-end-input"
              onChange={(e) =>
                updateTrimFade({
                  enabled: true,
                  endSec: Math.min(metadata.durationSec, Math.max(0.1, Number(e.target.value))),
                })
              }
            />
          </label>

          <label className="export-field">
            <span>Fade-In (sec)</span>
            <input
              type="number"
              min={0}
              max={15}
              step={0.1}
              value={trimFade.fadeInSec}
              data-testid="fade-in-input"
              onChange={(e) =>
                updateTrimFade({ enabled: true, fadeInSec: Math.max(0, Number(e.target.value)) })
              }
            />
          </label>

          <label className="export-field">
            <span>Fade-Out (sec)</span>
            <input
              type="number"
              min={0}
              max={20}
              step={0.1}
              value={trimFade.fadeOutSec}
              data-testid="fade-out-input"
              onChange={(e) =>
                updateTrimFade({ enabled: true, fadeOutSec: Math.max(0, Number(e.target.value)) })
              }
            />
          </label>

          <label className="export-field">
            <span>Fade Curve</span>
            <select
              value={trimFade.fadeCurve}
              onChange={(e) => updateTrimFade({ fadeCurve: e.target.value as FadeCurveType })}
            >
              <option value="cosine">Musical S-Curve (Cosine)</option>
              <option value="linear">Linear</option>
              <option value="exp">Exponential Smooth</option>
            </select>
          </label>

          <label className="export-field">
            <span>Boundary De-Click (ms)</span>
            <input
              type="number"
              min={0}
              max={25}
              step={1}
              value={trimFade.deClickMs}
              onChange={(e) =>
                updateTrimFade({ deClickMs: Math.max(0, Math.min(25, Number(e.target.value))) })
              }
            />
          </label>
        </div>
      </section>

      {/* 3. Streaming Platform Compliance Checker */}
      <section className="panel" data-testid="streaming-checker-panel">
        <div className="panel-header">
          <div className="panel-title">
            <Radio size={15} />
            <h2>Pre-Publish Streaming Loudness &amp; Penalty Checker</h2>
            <span className="mono-dim" style={{ fontSize: '0.73rem' }}>
              Active Mix: <strong>{activeReport.loudness.integratedLufs.toFixed(1)} LUFS</strong> · Peak{' '}
              <strong>{activeReport.amplitude.samplePeakDb.toFixed(1)} dBFS</strong>
            </span>
          </div>
        </div>

        <div className="streaming-grid">
          {streamingAudits.map((audit) => (
            <div
              key={audit.spec.id}
              className={`streaming-card streaming-card--${audit.peakRisk}`}
              data-testid={`streaming-card-${audit.spec.id}`}
            >
              <div className="streaming-card-top">
                <div>
                  <strong>{audit.spec.name}</strong>
                  <div className="mono-dim" style={{ fontSize: '0.7rem' }}>
                    Target {audit.spec.targetLufs.toFixed(1)} LUFS · Ceiling {audit.spec.maxTruePeakDb.toFixed(1)} dBTP
                  </div>
                </div>
                <span className={`risk-pill risk-pill--${audit.peakRisk}`}>
                  {audit.gainChangeDb >= 0 ? `+${audit.gainChangeDb.toFixed(1)}` : audit.gainChangeDb.toFixed(1)} dB shift
                </span>
              </div>
              <p className="dsp-explain">{audit.verdict}</p>
              <div className="streaming-card-foot">
                <span className="mono-dim" style={{ fontSize: '0.7rem' }}>
                  Post-Norm Peak: <strong>{audit.predictedPeakAfterNormDb.toFixed(1)} dBTP</strong>
                </span>
                <button
                  type="button"
                  className="btn btn--secondary btn--xs"
                  disabled={isRendering}
                  data-testid={`align-platform-${audit.spec.id}`}
                  onClick={() => void alignGainToPlatform(audit.spec.id)}
                >
                  Align Level
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
