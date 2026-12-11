import { AlertCircle, Check, CheckCircle2, EyeOff, Play, RotateCcw } from 'lucide-react';
import { useStudioStore } from '../state/studioStore.ts';
import { formatTime } from '../utils/format.ts';

export function DiagnosticDrawer() {
  const report = useStudioStore((s) => s.originalAnalysis);
  const diagnostics = useStudioStore((s) => s.diagnostics);
  const isRendering = useStudioStore((s) => s.isRendering);
  const setDiagnosticStatus = useStudioStore((s) => s.setDiagnosticStatus);
  const applyDiagnosticIssue = useStudioStore((s) => s.applyDiagnosticIssue);
  const previewSegment = useStudioStore((s) => s.previewSegment);

  if (!report) return null;

  const activeCount = diagnostics.filter((d) => d.status !== 'ignored').length;
  const appliedCount = diagnostics.filter((d) => d.status === 'applied').length;

  return (
    <section className="panel" data-testid="diagnostics-panel" aria-label="Diagnostic Findings">
      <div className="panel-header">
        <div className="panel-title">
          <AlertCircle size={15} />
          <h2>Diagnostics ({activeCount} active)</h2>
        </div>
        <span className="mono-dim">
          {diagnostics.length === 0
            ? 'No corroborated flaws'
            : `${appliedCount} applied · Click Preview or Apply per issue`}
        </span>
      </div>

      {report.amplitude.isDigitalSilence ? (
        <div className="empty-diag">
          <CheckCircle2 size={18} />
          <span>Track contains digital silence; no corrective processing recommended.</span>
        </div>
      ) : diagnostics.length === 0 ? (
        <div className="empty-diag" data-testid="diagnostics-clean">
          <CheckCircle2 size={18} className="text-emerald" />
          <span>
            No corroborated spectral, clipping, or phase anomalies exceeded conservative thresholds.
          </span>
        </div>
      ) : (
        <div className="diag-list">
          {diagnostics.map((issue) => {
            const isIgnored = issue.status === 'ignored';
            return (
              <article
                key={issue.id}
                className={`diag-card ${isIgnored ? 'diag-card--ignored' : ''}`}
                data-testid={`diag-issue-${issue.category}`}
              >
                <div className="diag-top">
                  <div className="diag-heading">
                    <span className={`sev-pill sev-pill--${issue.severity}`}>
                      {issue.severity.toUpperCase()}
                    </span>
                    <h3>{issue.title}</h3>
                  </div>
                  <div className="diag-meta">
                    <span className="mono-dim">
                      Conf {Math.round(issue.confidence * 100)}%
                    </span>
                    <span className="mono-dim">
                      {formatTime(issue.startTime)}–{formatTime(issue.endTime)}
                    </span>
                  </div>
                </div>

                <p className="diag-expl">{issue.explanation}</p>

                <ul className="diag-evidence">
                  {issue.evidence.map((ev, idx) => (
                    <li key={idx}>{ev}</li>
                  ))}
                </ul>

                <div className="diag-footer">
                  <span className="diag-rec">
                    Rec: <code>{issue.recommendedModule}</code>
                  </span>
                  <div className="diag-actions">
                    <button
                      type="button"
                      className="btn btn--secondary btn--sm"
                      onClick={() => void previewSegment(issue.startTime, issue.endTime)}
                    >
                      <Play size={12} />
                      <span>Preview</span>
                    </button>
                    {issue.status === 'applied' ? (
                      <span className="applied-pill">
                        <Check size={12} /> Applied
                      </span>
                    ) : !isIgnored ? (
                      <button
                        type="button"
                        className="btn btn--primary btn--sm"
                        disabled={isRendering}
                        onClick={() => void applyDiagnosticIssue(issue.id)}
                      >
                        <Check size={12} />
                        <span>Apply</span>
                      </button>
                    ) : null}
                    {isIgnored ? (
                      <button
                        type="button"
                        className="btn btn--ghost btn--sm"
                        onClick={() => setDiagnosticStatus(issue.id, 'pending')}
                      >
                        <RotateCcw size={12} />
                        <span>Restore</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="btn btn--ghost btn--sm"
                        onClick={() => setDiagnosticStatus(issue.id, 'ignored')}
                      >
                        <EyeOff size={12} />
                        <span>Ignore</span>
                      </button>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
