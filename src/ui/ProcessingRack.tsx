import { useState } from 'react';
import {
  AlertTriangle,
  Headphones,
  HelpCircle,
  Loader2,
  Redo2,
  RotateCcw,
  Sliders,
  Undo2,
} from 'lucide-react';
import { useStudioStore } from '../state/studioStore.ts';
import type { DspModuleId, EqBandParams } from '../types/dsp.ts';

export type RackCategory = 'all' | 'eq' | 'dynamics' | 'stereo';

const MODULE_GUIDE: Record<DspModuleId, { plainTitle: string; effect: string }> = {
  inputTrim: {
    plainTitle: 'Headroom & DC Hum Clean',
    effect: 'Lowers hot volume before processing so later effects never clip, and strips sub-audible DC offset.',
  },
  highPass: {
    plainTitle: 'Remove Sub Rumble (High-Pass)',
    effect: 'Cuts ultra-low mud/rumble below 30 Hz that wastes headroom without adding musical bass.',
  },
  lowPass: {
    plainTitle: 'Smooth Ultrasonic AI Fizz (Low-Pass)',
    effect: 'Gently rolls off harsh ultra-high digital fizz above 16 kHz for smoother listening.',
  },
  parametricEq: {
    plainTitle: 'Corrective Tone EQ (4-Band)',
    effect: 'Shapes Bass, Low-Mid Mud, Vocal Clarity, and Air Brightness with Type, Freq, Gain, and Q.',
  },
  dynamicEq: {
    plainTitle: 'Dynamic EQ (Adaptive Mud & Harshness)',
    effect: 'Only attenuates boxy mud (290 Hz) or harsh vocal mids (3.4 kHz) when they poke out.',
  },
  spectralDeResonator: {
    plainTitle: 'Metallic Sheen Suppressor (STFT De-Resonator)',
    effect: 'Detects and tames narrow metallic neural-vocoder ringing peaks (1.8–11 kHz) without dulling normal instruments.',
  },
  deEsser: {
    plainTitle: 'Vocal Cleanup / De-Esser (5–9 kHz)',
    effect: 'Tames sharp "S/T" vocal sibilance and metallic AI sheen without dulling the mix.',
  },
  compressor: {
    plainTitle: 'Dynamics Compressor',
    effect: 'Evens out quiet and loud passages with adjustable Threshold, Ratio, Knee, Attack & Release.',
  },
  transientShaper: {
    plainTitle: 'Punch & Attack (3-Band Protected)',
    effect: 'Restores drum/pluck snap below 3.5 kHz dulled by AI diffusion while protecting >3.5 kHz from fizz.',
  },
  sectionLeveler: {
    plainTitle: 'Section Level & Balance Rider',
    effect: 'Smooths sudden 1.5s-window volume or Left/Right jumps across AI generation chunks without squashing transients.',
  },
  analogColor: {
    plainTitle: 'Optional Analog Color & Warmth',
    effect: 'Off by default. Adds conservative harmonic density and gentle low warmth without harshness.',
  },
  stereoBalance: {
    plainTitle: 'Left / Right Centering (Balance)',
    effect: 'Corrects mixes leaning louder toward the left or right speaker.',
  },
  stereoWidth: {
    plainTitle: 'Stereo Width + Mono Bass Lock',
    effect: 'Adjusts stereo spread while locking sub-bass (<120 Hz) to mono for speaker compatibility.',
  },
  reverbReducer: {
    plainTitle: 'Tighten Echo / Wash (Side Reducer)',
    effect: 'Reduces wide stereo room wash so vocals feel closer (stereo-only; ineffective on mono reverb).',
  },
  peakNormalizer: {
    plainTitle: 'Auto Volume Level (Peak Normalizer)',
    effect: 'Scales quiet mixes cleanly up to a safe peak ceiling.',
  },
  limiter: {
    plainTitle: 'Clip-Proof Safety Ceiling (Limiter)',
    effect: 'Lookahead ceiling prevents digital clipping at 0 dBFS on every playback system.',
  },
};

export function ProcessingRack({ category = 'all' }: { category?: RackCategory }) {
  const [showExplanations, setShowExplanations] = useState(true);
  const dspChain = useStudioStore((s) => s.dspChain);
  const metadata = useStudioStore((s) => s.metadata);
  const originalAnalysis = useStudioStore((s) => s.originalAnalysis);
  const undoStack = useStudioStore((s) => s.undoStack);
  const redoStack = useStudioStore((s) => s.redoStack);
  const soloModule = useStudioStore((s) => s.soloModule);
  const isRendering = useStudioStore((s) => s.isRendering);
  const renderError = useStudioStore((s) => s.renderError);

  const updateDspChain = useStudioStore((s) => s.updateDspChain);
  const undoDsp = useStudioStore((s) => s.undoDsp);
  const redoDsp = useStudioStore((s) => s.redoDsp);
  const resetModule = useStudioStore((s) => s.resetModule);
  const resetAllDsp = useStudioStore((s) => s.resetAllDsp);
  const toggleSoloModule = useStudioStore((s) => s.toggleSoloModule);
  const renderNow = useStudioStore((s) => s.renderNow);

  if (!metadata) return null;
  const isStereo = metadata.channelCount >= 2;
  const show = (cat: Exclude<RackCategory, 'all'>) => category === 'all' || category === cat;

  function renderHeader(
    id: DspModuleId,
    enabled: boolean,
    onToggle: (next: boolean) => void,
  ) {
    const isSolo = soloModule === id;
    const guide = MODULE_GUIDE[id];
    return (
      <>
        <div className="dsp-module-head">
          <label className="dsp-toggle">
            <input
              type="checkbox"
              checked={enabled}
              data-testid={`dsp-toggle-${id}`}
              onChange={(e) => onToggle(e.target.checked)}
            />
            <span>{guide.plainTitle}</span>
          </label>
          <div className="dsp-module-actions">
            <button
              type="button"
              className={`btn btn--ghost btn--xs ${isSolo ? 'btn--active' : ''}`}
              title="Hear only this effect isolated"
              onClick={() => void toggleSoloModule(id)}
            >
              <Headphones size={12} />
              <span>{isSolo ? 'Soloed' : 'Solo'}</span>
            </button>
            <button
              type="button"
              className="btn btn--ghost btn--xs"
              title="Reset module parameters"
              onClick={() => void resetModule(id)}
            >
              <RotateCcw size={12} />
            </button>
          </div>
        </div>
        {showExplanations && (
          <p className="dsp-guide-text" data-testid={`dsp-guide-${id}`}>
            {guide.effect}
          </p>
        )}
      </>
    );
  }

  return (
    <section className="panel" data-testid="processing-rack" aria-label="DSP Processing Chain">
      <div className="panel-header">
        <div className="panel-title">
          <Sliders size={15} />
          <h2>
            {category === 'eq'
              ? 'Corrective EQ & Dynamic Vocal Cleanup'
              : category === 'dynamics'
                ? 'Dynamics, Punch & Optional Analog Color'
                : category === 'stereo'
                  ? 'Stereo & Spatial Integrity'
                  : 'DSP Processing Chain'}
          </h2>
          {isRendering && (
            <span className="mono-dim" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <Loader2 size={12} className="spin" /> Rendering...
            </span>
          )}
        </div>

        <div className="rack-toolbar">
          <button
            type="button"
            className={`btn btn--sm ${showExplanations ? 'btn--active' : 'btn--secondary'}`}
            data-testid="dsp-toggle-guide"
            onClick={() => setShowExplanations((v) => !v)}
          >
            <HelpCircle size={13} />
            <span>{showExplanations ? 'Hide Guide' : 'Explain Effects'}</span>
          </button>
          <button
            type="button"
            className="btn btn--secondary btn--sm"
            disabled={undoStack.length === 0}
            data-testid="dsp-undo"
            onClick={() => void undoDsp()}
          >
            <Undo2 size={13} />
            <span>Undo</span>
          </button>
          <button
            type="button"
            className="btn btn--secondary btn--sm"
            disabled={redoStack.length === 0}
            data-testid="dsp-redo"
            onClick={() => void redoDsp()}
          >
            <Redo2 size={13} />
            <span>Redo</span>
          </button>
          <button
            type="button"
            className="btn btn--secondary btn--sm"
            data-testid="dsp-render-now"
            onClick={() => void renderNow()}
          >
            Render &amp; Re-Analyze
          </button>
          <button
            type="button"
            className="btn btn--ghost btn--sm"
            data-testid="dsp-reset-all"
            onClick={() => void resetAllDsp()}
          >
            Reset All
          </button>
        </div>
      </div>

      {renderError && <div className="status-banner status-banner--error">{renderError}</div>}

      <div className={`dsp-grid ${category === 'dynamics' || category === 'stereo' ? 'dsp-grid--3' : 'dsp-grid--eq'}`}>
        {show('eq') && (
          <>
            <div className={`dsp-card dsp-card--full ${dspChain.parametricEq.enabled ? '' : 'dsp-card--off'}`}>
              {renderHeader('parametricEq', dspChain.parametricEq.enabled, (v) =>
                updateDspChain((c) => ({ ...c, parametricEq: { ...c.parametricEq, enabled: v } }), { immediate: true }),
              )}
              <div className="eq-bands-grid">
                {dspChain.parametricEq.bands.map((band, idx) => (
                  <div className={`eq-band-box ${band.enabled ? '' : 'dsp-card--off'}`} key={band.id}>
                    <div className="eq-band-title">
                      <label className="check-row">
                        <input
                          type="checkbox"
                          checked={band.enabled}
                          data-testid={`eq-band-${idx}-enable`}
                          onChange={(e) =>
                            updateDspChain(
                              (c) => {
                                const bands = [...c.parametricEq.bands] as typeof c.parametricEq.bands;
                                bands[idx] = { ...bands[idx], enabled: e.target.checked };
                                return { ...c, parametricEq: { ...c.parametricEq, bands } };
                              },
                              { immediate: true },
                            )
                          }
                        />
                        <span>{band.label}</span>
                      </label>
                      <span>{band.gainDb >= 0 ? '+' : ''}{band.gainDb.toFixed(1)} dB</span>
                    </div>

                    <select
                      className="eq-type-select"
                      value={band.type}
                      aria-label={`${band.label} filter type`}
                      data-testid={`eq-band-${idx}-type`}
                      onChange={(e) =>
                        updateDspChain(
                          (c) => {
                            const bands = [...c.parametricEq.bands] as typeof c.parametricEq.bands;
                            bands[idx] = {
                              ...bands[idx],
                              type: e.target.value as EqBandParams['type'],
                            };
                            return { ...c, parametricEq: { ...c.parametricEq, bands } };
                          },
                          { immediate: true },
                        )
                      }
                    >
                      <option value="lowshelf">Low Shelf</option>
                      <option value="peaking">Bell (Peak)</option>
                      <option value="highshelf">High Shelf</option>
                    </select>

                    <label className="slider-row">
                      <span>Freq ({band.frequencyHz} Hz)</span>
                      <input
                        type="range"
                        min={band.type === 'lowshelf' ? 40 : band.type === 'highshelf' ? 4000 : 100}
                        max={band.type === 'lowshelf' ? 300 : band.type === 'highshelf' ? 16000 : 8000}
                        step={10}
                        value={band.frequencyHz}
                        onChange={(e) =>
                          updateDspChain((c) => {
                            const bands = [...c.parametricEq.bands] as typeof c.parametricEq.bands;
                            bands[idx] = { ...bands[idx], frequencyHz: Number(e.target.value) };
                            return { ...c, parametricEq: { ...c.parametricEq, bands } };
                          })
                        }
                      />
                    </label>
                    <label className="slider-row">
                      <span>Gain ({band.gainDb.toFixed(1)} dB)</span>
                      <input
                        type="range"
                        min={-6}
                        max={6}
                        step={0.2}
                        value={band.gainDb}
                        data-testid={`eq-band-${idx}-gain`}
                        onChange={(e) =>
                          updateDspChain((c) => {
                            const bands = [...c.parametricEq.bands] as typeof c.parametricEq.bands;
                            bands[idx] = { ...bands[idx], gainDb: Number(e.target.value) };
                            return { ...c, parametricEq: { ...c.parametricEq, bands } };
                          })
                        }
                      />
                    </label>
                    <label className="slider-row">
                      <span>Q Width ({band.q.toFixed(2)})</span>
                      <input
                        type="range"
                        min={0.4}
                        max={5.0}
                        step={0.05}
                        value={band.q}
                        data-testid={`eq-band-${idx}-q`}
                        onChange={(e) =>
                          updateDspChain((c) => {
                            const bands = [...c.parametricEq.bands] as typeof c.parametricEq.bands;
                            bands[idx] = { ...bands[idx], q: Number(e.target.value) };
                            return { ...c, parametricEq: { ...c.parametricEq, bands } };
                          })
                        }
                      />
                    </label>
                  </div>
                ))}
              </div>
            </div>

            <div className={`dsp-card ${dspChain.highPass.enabled ? '' : 'dsp-card--off'}`}>
              {renderHeader('highPass', dspChain.highPass.enabled, (v) =>
                updateDspChain((c) => ({ ...c, highPass: { ...c.highPass, enabled: v } }), { immediate: true }),
              )}
              <div className="dsp-controls">
                <label className="slider-row">
                  <span>Cutoff ({dspChain.highPass.frequencyHz} Hz)</span>
                  <input
                    type="range"
                    min={20}
                    max={160}
                    step={1}
                    value={dspChain.highPass.frequencyHz}
                    onChange={(e) =>
                      updateDspChain((c) => ({
                        ...c,
                        highPass: { ...c.highPass, frequencyHz: Number(e.target.value) },
                      }))
                    }
                  />
                </label>
              </div>
            </div>

            <div className={`dsp-card ${dspChain.lowPass.enabled ? '' : 'dsp-card--off'}`}>
              {renderHeader('lowPass', dspChain.lowPass.enabled, (v) =>
                updateDspChain((c) => ({ ...c, lowPass: { ...c.lowPass, enabled: v } }), { immediate: true }),
              )}
              <div className="dsp-controls">
                <label className="slider-row">
                  <span>Cutoff ({dspChain.lowPass.frequencyHz} Hz)</span>
                  <input
                    type="range"
                    min={6000}
                    max={20000}
                    step={100}
                    value={dspChain.lowPass.frequencyHz}
                    onChange={(e) =>
                      updateDspChain((c) => ({
                        ...c,
                        lowPass: { ...c.lowPass, frequencyHz: Number(e.target.value) },
                      }))
                    }
                  />
                </label>
              </div>
            </div>

            <div className={`dsp-card ${dspChain.dynamicEq.enabled ? '' : 'dsp-card--off'}`}>
              {renderHeader('dynamicEq', dspChain.dynamicEq.enabled, (v) =>
                updateDspChain((c) => ({ ...c, dynamicEq: { ...c.dynamicEq, enabled: v } }), { immediate: true }),
              )}
              <div className="dsp-controls">
                <label className="slider-row">
                  <span>Mud Freq ({dspChain.dynamicEq.mudFreqHz} Hz · max -{dspChain.dynamicEq.mudMaxCutDb.toFixed(1)} dB)</span>
                  <input
                    type="range"
                    min={180}
                    max={450}
                    step={10}
                    value={dspChain.dynamicEq.mudFreqHz}
                    onChange={(e) =>
                      updateDspChain((c) => ({
                        ...c,
                        dynamicEq: { ...c.dynamicEq, mudFreqHz: Number(e.target.value) },
                      }))
                    }
                  />
                </label>
                <label className="slider-row">
                  <span>Mud Max Cut ({dspChain.dynamicEq.mudMaxCutDb.toFixed(1)} dB)</span>
                  <input
                    type="range"
                    min={0}
                    max={6}
                    step={0.2}
                    value={dspChain.dynamicEq.mudMaxCutDb}
                    onChange={(e) =>
                      updateDspChain((c) => ({
                        ...c,
                        dynamicEq: { ...c.dynamicEq, mudMaxCutDb: Number(e.target.value) },
                      }))
                    }
                  />
                </label>
                <label className="slider-row">
                  <span>Vocal Harsh ({dspChain.dynamicEq.harshFreqHz} Hz · max -{dspChain.dynamicEq.harshMaxCutDb.toFixed(1)} dB)</span>
                  <input
                    type="range"
                    min={2400}
                    max={5500}
                    step={100}
                    value={dspChain.dynamicEq.harshFreqHz}
                    onChange={(e) =>
                      updateDspChain((c) => ({
                        ...c,
                        dynamicEq: { ...c.dynamicEq, harshFreqHz: Number(e.target.value) },
                      }))
                    }
                  />
                </label>
                <label className="slider-row">
                  <span>Harsh Max Cut ({dspChain.dynamicEq.harshMaxCutDb.toFixed(1)} dB)</span>
                  <input
                    type="range"
                    min={0}
                    max={6}
                    step={0.2}
                    value={dspChain.dynamicEq.harshMaxCutDb}
                    onChange={(e) =>
                      updateDspChain((c) => ({
                        ...c,
                        dynamicEq: { ...c.dynamicEq, harshMaxCutDb: Number(e.target.value) },
                      }))
                    }
                  />
                </label>
              </div>
            </div>

            <div className={`dsp-card dsp-card--span2 ${dspChain.spectralDeResonator.enabled ? '' : 'dsp-card--off'}`}>
              {renderHeader('spectralDeResonator', dspChain.spectralDeResonator.enabled, (v) =>
                updateDspChain((c) => ({ ...c, spectralDeResonator: { ...c.spectralDeResonator, enabled: v } }), { immediate: true }),
              )}
              <div className="dsp-controls">
                <label className="slider-row">
                  <span>Sensitivity ({dspChain.spectralDeResonator.sensitivityDb.toFixed(1)} dB peak)</span>
                  <input
                    type="range"
                    min={4}
                    max={10}
                    step={0.5}
                    value={dspChain.spectralDeResonator.sensitivityDb}
                    onChange={(e) =>
                      updateDspChain((c) => ({
                        ...c,
                        spectralDeResonator: { ...c.spectralDeResonator, sensitivityDb: Number(e.target.value) },
                      }))
                    }
                  />
                </label>
                <label className="slider-row">
                  <span>Max Notch ({dspChain.spectralDeResonator.maxReductionDb.toFixed(1)} dB)</span>
                  <input
                    type="range"
                    min={1}
                    max={9}
                    step={0.5}
                    value={dspChain.spectralDeResonator.maxReductionDb}
                    onChange={(e) =>
                      updateDspChain((c) => ({
                        ...c,
                        spectralDeResonator: { ...c.spectralDeResonator, maxReductionDb: Number(e.target.value) },
                      }))
                    }
                  />
                </label>
                <label className="slider-row">
                  <span>Blend ({Math.round(dspChain.spectralDeResonator.amount * 100)}%)</span>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={dspChain.spectralDeResonator.amount}
                    data-testid="deresonator-amount"
                    onChange={(e) =>
                      updateDspChain((c) => ({
                        ...c,
                        spectralDeResonator: { ...c.spectralDeResonator, amount: Number(e.target.value) },
                      }))
                    }
                  />
                </label>
              </div>
            </div>

            <div className={`dsp-card ${dspChain.deEsser.enabled ? '' : 'dsp-card--off'}`}>
              {renderHeader('deEsser', dspChain.deEsser.enabled, (v) =>
                updateDspChain((c) => ({ ...c, deEsser: { ...c.deEsser, enabled: v } }), { immediate: true }),
              )}
              <div className="dsp-controls">
                <label className="slider-row">
                  <span>Center ({dspChain.deEsser.frequencyHz} Hz)</span>
                  <input
                    type="range"
                    min={4000}
                    max={10000}
                    step={100}
                    value={dspChain.deEsser.frequencyHz}
                    onChange={(e) =>
                      updateDspChain((c) => ({
                        ...c,
                        deEsser: { ...c.deEsser, frequencyHz: Number(e.target.value) },
                      }))
                    }
                  />
                </label>
                <label className="slider-row">
                  <span>Thresh ({dspChain.deEsser.thresholdDb} dB)</span>
                  <input
                    type="range"
                    min={-36}
                    max={-6}
                    step={1}
                    value={dspChain.deEsser.thresholdDb}
                    onChange={(e) =>
                      updateDspChain((c) => ({
                        ...c,
                        deEsser: { ...c.deEsser, thresholdDb: Number(e.target.value) },
                      }))
                    }
                  />
                </label>
                <label className="slider-row">
                  <span>Max GR ({dspChain.deEsser.maxReductionDb.toFixed(1)} dB)</span>
                  <input
                    type="range"
                    min={0.5}
                    max={8}
                    step={0.5}
                    value={dspChain.deEsser.maxReductionDb}
                    onChange={(e) =>
                      updateDspChain((c) => ({
                        ...c,
                        deEsser: { ...c.deEsser, maxReductionDb: Number(e.target.value) },
                      }))
                    }
                  />
                </label>
              </div>
            </div>
          </>
        )}

        {show('dynamics') && (
          <>
            <div className={`dsp-card dsp-card--full ${dspChain.compressor.enabled ? '' : 'dsp-card--off'}`}>
              {renderHeader('compressor', dspChain.compressor.enabled, (v) =>
                updateDspChain((c) => ({ ...c, compressor: { ...c.compressor, enabled: v } }), { immediate: true }),
              )}
              <div className="comp-params-grid">
                <label className="slider-row">
                  <span>Thresh ({dspChain.compressor.thresholdDb} dB)</span>
                  <input
                    type="range"
                    min={-36}
                    max={0}
                    step={1}
                    value={dspChain.compressor.thresholdDb}
                    onChange={(e) =>
                      updateDspChain((c) => ({
                        ...c,
                        compressor: { ...c.compressor, thresholdDb: Number(e.target.value) },
                      }))
                    }
                  />
                </label>
                <label className="slider-row">
                  <span>Ratio ({dspChain.compressor.ratio.toFixed(1)}:1)</span>
                  <input
                    type="range"
                    min={1.2}
                    max={6.0}
                    step={0.1}
                    value={dspChain.compressor.ratio}
                    onChange={(e) =>
                      updateDspChain((c) => ({
                        ...c,
                        compressor: { ...c.compressor, ratio: Number(e.target.value) },
                      }))
                    }
                  />
                </label>
                <label className="slider-row">
                  <span>Knee ({dspChain.compressor.kneeDb.toFixed(1)} dB)</span>
                  <input
                    type="range"
                    min={0}
                    max={12}
                    step={0.5}
                    value={dspChain.compressor.kneeDb}
                    data-testid="comp-knee"
                    onChange={(e) =>
                      updateDspChain((c) => ({
                        ...c,
                        compressor: { ...c.compressor, kneeDb: Number(e.target.value) },
                      }))
                    }
                  />
                </label>
                <label className="slider-row">
                  <span>Attack ({dspChain.compressor.attackMs} ms)</span>
                  <input
                    type="range"
                    min={5}
                    max={80}
                    step={1}
                    value={dspChain.compressor.attackMs}
                    data-testid="comp-attack"
                    onChange={(e) =>
                      updateDspChain((c) => ({
                        ...c,
                        compressor: { ...c.compressor, attackMs: Number(e.target.value) },
                      }))
                    }
                  />
                </label>
                <label className="slider-row">
                  <span>Release ({dspChain.compressor.releaseMs} ms)</span>
                  <input
                    type="range"
                    min={40}
                    max={400}
                    step={5}
                    value={dspChain.compressor.releaseMs}
                    data-testid="comp-release"
                    onChange={(e) =>
                      updateDspChain((c) => ({
                        ...c,
                        compressor: { ...c.compressor, releaseMs: Number(e.target.value) },
                      }))
                    }
                  />
                </label>
                <label className="slider-row">
                  <span>Makeup (+{dspChain.compressor.makeupDb.toFixed(1)} dB)</span>
                  <input
                    type="range"
                    min={0}
                    max={6}
                    step={0.2}
                    value={dspChain.compressor.makeupDb}
                    onChange={(e) =>
                      updateDspChain((c) => ({
                        ...c,
                        compressor: { ...c.compressor, makeupDb: Number(e.target.value) },
                      }))
                    }
                  />
                </label>
              </div>
            </div>

            <div className={`dsp-card ${dspChain.inputTrim.enabled ? '' : 'dsp-card--off'}`}>
              {renderHeader('inputTrim', dspChain.inputTrim.enabled, (v) =>
                updateDspChain((c) => ({ ...c, inputTrim: { ...c.inputTrim, enabled: v } }), { immediate: true }),
              )}
              <div className="dsp-controls">
                <label className="slider-row">
                  <span>Gain ({dspChain.inputTrim.gainDb.toFixed(1)} dB)</span>
                  <input
                    type="range"
                    min={-12}
                    max={6}
                    step={0.1}
                    value={dspChain.inputTrim.gainDb}
                    onChange={(e) =>
                      updateDspChain((c) => ({
                        ...c,
                        inputTrim: { ...c.inputTrim, gainDb: Number(e.target.value) },
                      }))
                    }
                  />
                </label>
                <label className="check-row">
                  <input
                    type="checkbox"
                    checked={dspChain.inputTrim.removeDc}
                    onChange={(e) =>
                      updateDspChain(
                        (c) => ({ ...c, inputTrim: { ...c.inputTrim, removeDc: e.target.checked } }),
                        { immediate: true },
                      )
                    }
                  />
                  <span>Remove DC offset</span>
                </label>
              </div>
            </div>

            <div className={`dsp-card ${dspChain.transientShaper.enabled ? '' : 'dsp-card--off'}`}>
              {renderHeader('transientShaper', dspChain.transientShaper.enabled, (v) =>
                updateDspChain((c) => ({ ...c, transientShaper: { ...c.transientShaper, enabled: v } }), { immediate: true }),
              )}
              <div className="dsp-controls">
                <label className="slider-row">
                  <span>Attack Punch ({Math.round(dspChain.transientShaper.attackBoost * 100)}%)</span>
                  <input
                    type="range"
                    min={-0.5}
                    max={0.8}
                    step={0.05}
                    value={dspChain.transientShaper.attackBoost}
                    onChange={(e) =>
                      updateDspChain((c) => ({
                        ...c,
                        transientShaper: { ...c.transientShaper, attackBoost: Number(e.target.value) },
                      }))
                    }
                  />
                </label>
                <label className="slider-row">
                  <span>Sustain / Tail ({Math.round(dspChain.transientShaper.sustainTrim * 100)}%)</span>
                  <input
                    type="range"
                    min={-0.5}
                    max={0.4}
                    step={0.05}
                    value={dspChain.transientShaper.sustainTrim}
                    onChange={(e) =>
                      updateDspChain((c) => ({
                        ...c,
                        transientShaper: { ...c.transientShaper, sustainTrim: Number(e.target.value) },
                      }))
                    }
                  />
                </label>
                <label className="check-row">
                  <input
                    type="checkbox"
                    checked={dspChain.transientShaper.highAirProtect}
                    onChange={(e) =>
                      updateDspChain(
                        (c) => ({
                          ...c,
                          transientShaper: { ...c.transientShaper, highAirProtect: e.target.checked },
                        }),
                        { immediate: true },
                      )
                    }
                  />
                  <span>Protect &gt;3.5 kHz from AI fizz</span>
                </label>
              </div>
            </div>

            <div className={`dsp-card ${dspChain.sectionLeveler.enabled ? '' : 'dsp-card--off'}`}>
              {renderHeader('sectionLeveler', dspChain.sectionLeveler.enabled, (v) =>
                updateDspChain((c) => ({ ...c, sectionLeveler: { ...c.sectionLeveler, enabled: v } }), { immediate: true }),
              )}
              <div className="dsp-controls">
                <label className="slider-row">
                  <span>Max Correction (±{dspChain.sectionLeveler.maxGainDb.toFixed(1)} dB)</span>
                  <input
                    type="range"
                    min={0.5}
                    max={4.0}
                    step={0.25}
                    value={dspChain.sectionLeveler.maxGainDb}
                    data-testid="section-leveler-gain"
                    onChange={(e) =>
                      updateDspChain((c) => ({
                        ...c,
                        sectionLeveler: { ...c.sectionLeveler, maxGainDb: Number(e.target.value) },
                      }))
                    }
                  />
                </label>
                <label className="check-row">
                  <input
                    type="checkbox"
                    checked={dspChain.sectionLeveler.smoothBalance}
                    onChange={(e) =>
                      updateDspChain(
                        (c) => ({
                          ...c,
                          sectionLeveler: { ...c.sectionLeveler, smoothBalance: e.target.checked },
                        }),
                        { immediate: true },
                      )
                    }
                  />
                  <span>Smooth L/R balance drift</span>
                </label>
              </div>
            </div>

            <div className={`dsp-card ${dspChain.analogColor.enabled ? '' : 'dsp-card--off'}`}>
              {renderHeader('analogColor', dspChain.analogColor.enabled, (v) =>
                updateDspChain((c) => ({ ...c, analogColor: { ...c.analogColor, enabled: v } }), { immediate: true }),
              )}
              <div className="dsp-controls">
                <label className="slider-row">
                  <span>Harmonic Drive ({Math.round((dspChain.analogColor.drive / 0.35) * 100)}%)</span>
                  <input
                    type="range"
                    min={0}
                    max={0.35}
                    step={0.01}
                    value={dspChain.analogColor.drive}
                    data-testid="color-drive"
                    onChange={(e) =>
                      updateDspChain((c) => ({
                        ...c,
                        analogColor: { ...c.analogColor, drive: Number(e.target.value) },
                      }))
                    }
                  />
                </label>
                <label className="slider-row">
                  <span>Low Warmth (+{dspChain.analogColor.warmthDb.toFixed(1)} dB)</span>
                  <input
                    type="range"
                    min={0}
                    max={2.0}
                    step={0.1}
                    value={dspChain.analogColor.warmthDb}
                    onChange={(e) =>
                      updateDspChain((c) => ({
                        ...c,
                        analogColor: { ...c.analogColor, warmthDb: Number(e.target.value) },
                      }))
                    }
                  />
                </label>
                <label className="slider-row">
                  <span>Tone Brightness ({dspChain.analogColor.brightnessDb >= 0 ? '+' : ''}{dspChain.analogColor.brightnessDb.toFixed(1)} dB)</span>
                  <input
                    type="range"
                    min={-1.5}
                    max={1.5}
                    step={0.1}
                    value={dspChain.analogColor.brightnessDb}
                    onChange={(e) =>
                      updateDspChain((c) => ({
                        ...c,
                        analogColor: { ...c.analogColor, brightnessDb: Number(e.target.value) },
                      }))
                    }
                  />
                </label>
              </div>
            </div>

            <div className={`dsp-card ${dspChain.peakNormalizer.enabled ? '' : 'dsp-card--off'}`}>
              {renderHeader('peakNormalizer', dspChain.peakNormalizer.enabled, (v) =>
                updateDspChain((c) => ({ ...c, peakNormalizer: { ...c.peakNormalizer, enabled: v } }), { immediate: true }),
              )}
              <div className="dsp-controls">
                <label className="slider-row">
                  <span>Target ({dspChain.peakNormalizer.targetPeakDb.toFixed(1)} dBFS)</span>
                  <input
                    type="range"
                    min={-6}
                    max={-0.3}
                    step={0.1}
                    value={dspChain.peakNormalizer.targetPeakDb}
                    onChange={(e) =>
                      updateDspChain((c) => ({
                        ...c,
                        peakNormalizer: { ...c.peakNormalizer, targetPeakDb: Number(e.target.value) },
                      }))
                    }
                  />
                </label>
              </div>
            </div>

            <div className={`dsp-card ${dspChain.limiter.enabled ? '' : 'dsp-card--off'}`}>
              {renderHeader('limiter', dspChain.limiter.enabled, (v) =>
                updateDspChain((c) => ({ ...c, limiter: { ...c.limiter, enabled: v } }), { immediate: true }),
              )}
              <div className="dsp-controls">
                <label className="slider-row">
                  <span>Ceiling ({dspChain.limiter.ceilingDb.toFixed(1)} dBFS)</span>
                  <input
                    type="range"
                    min={-3}
                    max={-0.1}
                    step={0.1}
                    value={dspChain.limiter.ceilingDb}
                    onChange={(e) =>
                      updateDspChain((c) => ({
                        ...c,
                        limiter: { ...c.limiter, ceilingDb: Number(e.target.value) },
                      }))
                    }
                  />
                </label>
              </div>
            </div>
          </>
        )}

        {show('stereo') && (
          <>
            <div className={`dsp-card ${dspChain.stereoBalance.enabled ? '' : 'dsp-card--off'}`}>
              {renderHeader('stereoBalance', dspChain.stereoBalance.enabled, (v) =>
                updateDspChain((c) => ({ ...c, stereoBalance: { ...c.stereoBalance, enabled: v } }), { immediate: true }),
              )}
              <div className="dsp-controls">
                <label className="slider-row">
                  <span>L/R ({dspChain.stereoBalance.balanceDb >= 0 ? '+' : ''}{dspChain.stereoBalance.balanceDb.toFixed(2)} dB)</span>
                  <input
                    type="range"
                    disabled={!isStereo}
                    min={-4}
                    max={4}
                    step={0.1}
                    value={dspChain.stereoBalance.balanceDb}
                    onChange={(e) =>
                      updateDspChain((c) => ({
                        ...c,
                        stereoBalance: { ...c.stereoBalance, balanceDb: Number(e.target.value) },
                      }))
                    }
                  />
                </label>
                {!isStereo && <span className="mono-dim">Disabled on mono audio</span>}
              </div>
            </div>

            <div className={`dsp-card ${dspChain.stereoWidth.enabled ? '' : 'dsp-card--off'}`}>
              {renderHeader('stereoWidth', dspChain.stereoWidth.enabled, (v) =>
                updateDspChain((c) => ({ ...c, stereoWidth: { ...c.stereoWidth, enabled: v } }), { immediate: true }),
              )}
              <div className="dsp-controls">
                <label className="slider-row">
                  <span>Width ({Math.round(dspChain.stereoWidth.width * 100)}%)</span>
                  <input
                    type="range"
                    disabled={!isStereo}
                    min={0.5}
                    max={1.4}
                    step={0.02}
                    value={dspChain.stereoWidth.width}
                    onChange={(e) =>
                      updateDspChain((c) => ({
                        ...c,
                        stereoWidth: { ...c.stereoWidth, width: Number(e.target.value) },
                      }))
                    }
                  />
                </label>
                <label className="check-row">
                  <input
                    type="checkbox"
                    disabled={!isStereo}
                    checked={dspChain.stereoWidth.bassMonoEnabled}
                    onChange={(e) =>
                      updateDspChain(
                        (c) => ({
                          ...c,
                          stereoWidth: { ...c.stereoWidth, bassMonoEnabled: e.target.checked },
                        }),
                        { immediate: true },
                      )
                    }
                  />
                  <span>Mono below {dspChain.stereoWidth.bassMonoHz} Hz</span>
                </label>
                {isStereo &&
                  (dspChain.stereoWidth.width > 1.22 ||
                    (!dspChain.stereoWidth.bassMonoEnabled &&
                      (originalAnalysis?.stereo?.subBassCorrelation ?? 1) < 0.35)) && (
                    <span className="stereo-safety-warn" data-testid="stereo-safety-warning">
                      <AlertTriangle size={12} /> Wide width / unlocked bass can cause mono cancellation.
                    </span>
                  )}
              </div>
            </div>

            <div className={`dsp-card ${dspChain.reverbReducer.enabled ? '' : 'dsp-card--off'}`}>
              {renderHeader('reverbReducer', dspChain.reverbReducer.enabled, (v) =>
                updateDspChain((c) => ({ ...c, reverbReducer: { ...c.reverbReducer, enabled: v } }), { immediate: true }),
              )}
              <div className="dsp-controls">
                <label className="slider-row">
                  <span>Reduction ({Math.round(dspChain.reverbReducer.amount * 100)}%)</span>
                  <input
                    type="range"
                    disabled={!isStereo}
                    min={0}
                    max={0.6}
                    step={0.02}
                    value={dspChain.reverbReducer.amount}
                    onChange={(e) =>
                      updateDspChain((c) => ({
                        ...c,
                        reverbReducer: { ...c.reverbReducer, amount: Number(e.target.value) },
                      }))
                    }
                  />
                </label>
                <span className="mono-dim" style={{ fontSize: '0.68rem' }}>
                  Stereo-only: attenuates diffuse Side decay &gt; {dspChain.reverbReducer.cutoffHz} Hz; cannot remove mono reverb.
                </span>
              </div>
            </div>
          </>
        )}
      </div>
    </section>
  );
}
