import { useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowLeftRight,
  Bookmark,
  Disc3,
  Layers,
  Radio,
  Sliders,
  Sparkles,
  Trash2,
  Waves,
} from 'lucide-react';
import { useStudioStore, type ConsoleTab } from '../state/studioStore.ts';
import { AiArtifactAuditCard } from './AiArtifactAuditCard.tsx';
import { AnalysisPanel } from './AnalysisPanel.tsx';
import { BatchCohesionPanel } from './BatchCohesionPanel.tsx';
import { ComparisonPanel } from './ComparisonPanel.tsx';
import { DiagnosticDrawer } from './DiagnosticDrawer.tsx';
import { EqSpectrumCanvas } from './EqSpectrumCanvas.tsx';
import { ExportPanel } from './ExportPanel.tsx';
import { MusicalBalancePanel } from './MusicalBalancePanel.tsx';
import { PrePublishPanel } from './PrePublishPanel.tsx';
import { ProcessingRack } from './ProcessingRack.tsx';
import { StemsPanel } from './StemsPanel.tsx';

export function StudioConsole() {
  const [presetName, setPresetName] = useState('');

  const metadata = useStudioStore((s) => s.metadata);
  const originalAnalysis = useStudioStore((s) => s.originalAnalysis);
  const refinedAnalysis = useStudioStore((s) => s.refinedAnalysis);
  const diagnostics = useStudioStore((s) => s.diagnostics);
  const dspChain = useStudioStore((s) => s.dspChain);
  const degradationWarnings = useStudioStore((s) => s.degradationWarnings);
  const savedConfigs = useStudioStore((s) => s.savedConfigs);
  const activeConsoleTab = useStudioStore((s) => s.activeConsoleTab);
  const isRendering = useStudioStore((s) => s.isRendering);

  const setActiveConsoleTab = useStudioStore((s) => s.setActiveConsoleTab);
  const runAdaptiveRefinement = useStudioStore((s) => s.runAdaptiveRefinement);
  const runCleanNeutralPreset = useStudioStore((s) => s.runCleanNeutralPreset);
  const saveConfigPreset = useStudioStore((s) => s.saveConfigPreset);
  const loadConfigPreset = useStudioStore((s) => s.loadConfigPreset);
  const deleteConfigPreset = useStudioStore((s) => s.deleteConfigPreset);

  if (!metadata) return null;

  const activeIssuesCount = diagnostics.filter((d) => d.status !== 'ignored').length;

  const stemStatus = useStudioStore((s) => s.stemStatus);
  const stemMixEnabled = useStudioStore((s) => s.stemMix.enabled);

  const tabs: Array<{ id: ConsoleTab; label: string; icon: typeof Disc3; badge?: string }> = [
    { id: 'master', label: '1. Master', icon: Disc3 },
    { id: 'eq', label: '2. EQ & Cleanup', icon: Sliders },
    { id: 'dynamics', label: '3. Dynamics', icon: Waves },
    {
      id: 'stereo',
      label: '4. Stereo & Diag',
      icon: Activity,
      badge: activeIssuesCount > 0 ? String(activeIssuesCount) : undefined,
    },
    {
      id: 'stems',
      label: '5. AI Stems',
      icon: Layers,
      badge: stemStatus === 'ready' && stemMixEnabled ? 'ON' : undefined,
    },
    { id: 'prepublish', label: '6. Pre-Publish', icon: Radio },
    { id: 'export', label: '7. Export & Batch', icon: ArrowLeftRight },
  ];

  return (
    <div className="unified-console" data-testid="unified-studio-console">
      {/* Unified Studio Cockpit Header & Category Switcher */}
      <div className="console-topbar">
        <div className="console-tabs" role="tablist" aria-label="Studio Categories">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeConsoleTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                data-testid={`console-tab-${tab.id}`}
                className={`console-tab ${active ? 'console-tab--active' : ''}`}
                onClick={() => setActiveConsoleTab(tab.id)}
              >
                <Icon size={14} />
                <span>{tab.label}</span>
                {tab.badge && <span className="console-tab-badge">{tab.badge}</span>}
              </button>
            );
          })}
        </div>

        <div className="console-quick-actions">
          <button
            type="button"
            className="btn btn--secondary btn--sm"
            disabled={isRendering || !originalAnalysis || originalAnalysis.amplitude.isDigitalSilence}
            data-testid="quick-clean-neutral-btn"
            onClick={() => void runCleanNeutralPreset()}
          >
            Clean Neutral
          </button>
          <button
            type="button"
            className="btn btn--primary btn--sm"
            disabled={isRendering || !originalAnalysis || originalAnalysis.amplitude.isDigitalSilence}
            data-testid="quick-adaptive-btn"
            onClick={() => void runAdaptiveRefinement()}
          >
            <Sparkles size={13} />
            <span>Auto-Refine</span>
          </button>
        </div>
      </div>

      {degradationWarnings.length > 0 && (
        <div className="status-banner status-banner--warn" style={{ margin: 0 }}>
          <AlertTriangle size={15} />
          <span>{degradationWarnings.map((w) => w.message).join(' · ')}</span>
        </div>
      )}

      {/* Categorized Single-Cockpit Body */}
      <div className="console-body">
        {activeConsoleTab === 'master' && (
          <div className="console-pane">
            <AiArtifactAuditCard />
            <MusicalBalancePanel />

            <section className="panel preset-bar-panel" data-testid="saved-presets-panel">
              <div className="panel-header">
                <div className="panel-title">
                  <Bookmark size={15} />
                  <h2>Saved Mastering Configurations</h2>
                </div>
                <div className="preset-save-row">
                  <input
                    type="text"
                    placeholder="Preset name (e.g. Warm Vocal Master)"
                    value={presetName}
                    data-testid="preset-name-input"
                    onChange={(e) => setPresetName(e.target.value)}
                  />
                  <button
                    type="button"
                    className="btn btn--secondary btn--sm"
                    data-testid="save-preset-btn"
                    onClick={() => {
                      saveConfigPreset(presetName);
                      setPresetName('');
                    }}
                  >
                    Save Config
                  </button>
                </div>
              </div>

              {savedConfigs.length === 0 ? (
                <p className="mono-dim" style={{ margin: 0 }}>
                  No saved configurations yet. Save your current DSP chain to recall it on any track.
                </p>
              ) : (
                <ul className="preset-list preset-list--grid">
                  {savedConfigs.map((preset) => (
                    <li key={preset.id} className="preset-item" data-testid={`preset-item-${preset.name}`}>
                      <span>{preset.name}</span>
                      <div className="preset-actions">
                        <button
                          type="button"
                          className="btn btn--secondary btn--xs"
                          onClick={() => void loadConfigPreset(preset.id)}
                        >
                          Load
                        </button>
                        <button
                          type="button"
                          className="btn btn--ghost btn--xs"
                          aria-label={`Delete ${preset.name}`}
                          onClick={() => deleteConfigPreset(preset.id)}
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <DiagnosticDrawer />
          </div>
        )}

        {activeConsoleTab === 'eq' && (
          <div className="console-pane">
            {originalAnalysis && (
              <EqSpectrumCanvas
                original={originalAnalysis.spectral}
                refined={refinedAnalysis?.spectral ?? null}
                dspChain={dspChain}
                sampleRate={metadata.sampleRate}
              />
            )}
            <ProcessingRack category="eq" />
          </div>
        )}

        {activeConsoleTab === 'dynamics' && (
          <div className="console-pane">
            <ProcessingRack category="dynamics" />
          </div>
        )}

        {activeConsoleTab === 'stereo' && (
          <div className="console-pane">
            <ProcessingRack category="stereo" />
            <div className="studio-columns">
              <AnalysisPanel />
              <DiagnosticDrawer />
            </div>
          </div>
        )}

        {activeConsoleTab === 'stems' && <StemsPanel />}

        {activeConsoleTab === 'prepublish' && <PrePublishPanel />}

        {activeConsoleTab === 'export' && (
          <div className="console-pane">
            {!refinedAnalysis && (
              <div className="empty-diag">
                <span>
                  No DSP refinement rendered yet — click <strong>Auto-Refine</strong> or choose a Mastering Profile in Tab 1 to inspect Before/After metrics, or export directly below.
                </span>
              </div>
            )}
            <ComparisonPanel />
            <ExportPanel />
            <BatchCohesionPanel />
          </div>
        )}
      </div>
    </div>
  );
}
