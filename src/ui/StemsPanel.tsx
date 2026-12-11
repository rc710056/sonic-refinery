import { useEffect, useRef, useState } from 'react';
import { Cpu, Layers, Loader2, Sparkles, Trash2, Upload } from 'lucide-react';
import { useStudioStore } from '../state/studioStore.ts';
import {
  clearOnnxModelCache,
  detectWebGpuSupport,
  loadOnnxModelFromCache,
  RECOMMENDED_DEMUCS_REPOS,
  saveOnnxModelToCache,
} from '../stems/demucsOnnxRunner.ts';
import type { StemId } from '../stems/stemTypes.ts';
import { formatBytes } from '../utils/format.ts';

const STEM_META: Array<{ id: StemId; label: string; desc: string }> = [
  { id: 'vocals', label: 'Vocals / Lead', desc: 'Center vocal core (isolated for de-ess & de-reverb)' },
  { id: 'drums', label: 'Drums / Transients', desc: 'Kicks, snares, hats & percussive attack' },
  { id: 'bass', label: 'Bass / Sub-End', desc: 'Sub & bassline (<185 Hz, phase-locked mono)' },
  { id: 'other', label: 'Music / Other', desc: 'Guitars, synths, pads, brass & backing textures' },
];

export function StemsPanel() {
  const metadata = useStudioStore((s) => s.metadata);
  const stemStatus = useStudioStore((s) => s.stemStatus);
  const stemProgress = useStudioStore((s) => s.stemProgress);
  const stemStatusText = useStudioStore((s) => s.stemStatusText);
  const stemError = useStudioStore((s) => s.stemError);
  const stemEngine = useStudioStore((s) => s.stemEngine);
  const stemNotes = useStudioStore((s) => s.stemNotes);
  const stemMix = useStudioStore((s) => s.stemMix);

  const runHpssStemSeparation = useStudioStore((s) => s.runHpssStemSeparation);
  const runDemucsOnnxSeparation = useStudioStore((s) => s.runDemucsOnnxSeparation);
  const updateStemMix = useStudioStore((s) => s.updateStemMix);
  const clearStems = useStudioStore((s) => s.clearStems);

  const onnxFileRef = useRef<HTMLInputElement>(null);
  const [gpuInfo, setGpuInfo] = useState<{ available: boolean; detail: string }>({
    available: false,
    detail: 'Checking WebGPU...',
  });
  const [cachedModelSize, setCachedModelSize] = useState<number | null>(null);

  useEffect(() => {
    void detectWebGpuSupport().then(setGpuInfo);
    void loadOnnxModelFromCache().then((buf) => {
      setCachedModelSize(buf ? buf.byteLength : null);
    });
  }, []);

  if (!metadata) return null;

  async function handleOnnxFileChange(file: File | undefined) {
    if (!file) return;
    const buf = await file.arrayBuffer();
    await saveOnnxModelToCache(buf).catch(() => undefined);
    setCachedModelSize(buf.byteLength);
    await runDemucsOnnxSeparation(buf);
  }

  async function handleRunCachedOnnx() {
    const cached = await loadOnnxModelFromCache();
    if (!cached) return;
    await runDemucsOnnxSeparation(cached);
  }

  async function handleClearOnnxCache() {
    await clearOnnxModelCache();
    setCachedModelSize(null);
  }

  const isWorking = stemStatus === 'separating';

  return (
    <div className="console-pane" data-testid="stems-panel">
      <section className="panel">
        <div className="panel-header">
          <div className="panel-title">
            <Layers size={15} />
            <h2>Local 4-Stem AI Source Separation &amp; Surgical Stem Mix</h2>
            {stemEngine && (
              <span className="applied-pill">
                {stemEngine === 'htdemucs_onnx' ? 'HT-Demucs Neural ONNX' : 'Offline HPSS + Mid/Side'}
              </span>
            )}
          </div>
          <div className="stem-header-actions">
            <button
              type="button"
              className="btn btn--primary btn--sm"
              disabled={isWorking}
              data-testid="run-hpss-stems-btn"
              onClick={() => void runHpssStemSeparation()}
            >
              {isWorking ? <Loader2 size={14} className="spin" /> : <Sparkles size={14} />}
              <span>
                {isWorking ? `${stemProgress}%` : 'Split 4 Stems (Instant Offline)'}
              </span>
            </button>

            <input
              ref={onnxFileRef}
              type="file"
              accept=".onnx"
              className="sr-only"
              data-testid="onnx-model-input"
              onChange={(e) => {
                void handleOnnxFileChange(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
            <button
              type="button"
              className="btn btn--secondary btn--sm"
              disabled={isWorking}
              data-testid="load-onnx-model-btn"
              onClick={() => onnxFileRef.current?.click()}
            >
              <Upload size={14} />
              <span>Load Local HT-Demucs .onnx</span>
            </button>

            {cachedModelSize !== null && (
              <>
                <button
                  type="button"
                  className="btn btn--secondary btn--sm"
                  disabled={isWorking}
                  onClick={() => void handleRunCachedOnnx()}
                >
                  Run Cached ONNX ({formatBytes(cachedModelSize)})
                </button>
                <button
                  type="button"
                  className="btn btn--ghost btn--xs"
                  title="Clear cached ONNX model from IndexedDB"
                  onClick={() => void handleClearOnnxCache()}
                >
                  <Trash2 size={12} />
                </button>
              </>
            )}

            {stemStatus === 'ready' && (
              <button
                type="button"
                className="btn btn--ghost btn--xs"
                onClick={() => void clearStems()}
              >
                Clear Stems
              </button>
            )}
          </div>
        </div>

        <div className="track-character-summary mono-dim">
          <span>
            <Cpu size={12} style={{ display: 'inline', verticalAlign: '-2px', marginRight: 4 }} />
            WebGPU Status: <strong>{gpuInfo.detail}</strong>
          </span>
          <span>
            Neural Weights: {RECOMMENDED_DEMUCS_REPOS.map((r) => r.name).join(' · ')} (cached locally in IndexedDB when loaded)
          </span>
        </div>

        {isWorking && (
          <div className="status-banner" style={{ marginTop: '0.5rem' }}>
            <Loader2 size={14} className="spin" />
            <span>
              {stemStatusText} ({stemProgress}%)
            </span>
          </div>
        )}

        {stemError && (
          <div className="status-banner status-banner--error" role="alert">
            {stemError}
          </div>
        )}

        {stemNotes.length > 0 && (
          <p className="mono-dim" style={{ fontSize: '0.73rem', margin: '0.45rem 0 0' }}>
            {stemNotes.join(' ')}
          </p>
        )}
      </section>

      {stemStatus === 'ready' && (
        <>
          <section className="panel" data-testid="stem-faders-panel">
            <div className="panel-header">
              <div className="panel-title">
                <h2>Per-Stem Balance &amp; Solo / Mute Mixer</h2>
              </div>
              <label className="stem-route-toggle">
                <input
                  type="checkbox"
                  checked={stemMix.enabled}
                  data-testid="stem-mix-enabled-toggle"
                  onChange={(e) => updateStemMix({ enabled: e.target.checked })}
                />
                <span>Route Separated Stems Into Mastering Chain</span>
              </label>
            </div>

            <div className="stem-mixer-grid">
              {STEM_META.map((stem) => {
                const gain = stemMix.gainsDb[stem.id];
                const isMuted = stemMix.mutedStems[stem.id];
                const isSolo = stemMix.soloStem === stem.id;
                return (
                  <div key={stem.id} className="stem-card" data-testid={`stem-card-${stem.id}`}>
                    <div className="stem-card-top">
                      <div>
                        <strong>{stem.label}</strong>
                        <p className="dsp-explain">{stem.desc}</p>
                      </div>
                      <div className="stem-ms-btns">
                        <button
                          type="button"
                          className={`btn btn--xs ${isMuted ? 'btn--primary' : 'btn--secondary'}`}
                          onClick={() =>
                            updateStemMix({
                              mutedStems: { ...stemMix.mutedStems, [stem.id]: !isMuted },
                            })
                          }
                        >
                          M
                        </button>
                        <button
                          type="button"
                          className={`btn btn--xs ${isSolo ? 'btn--primary' : 'btn--secondary'}`}
                          onClick={() =>
                            updateStemMix({ soloStem: isSolo ? null : stem.id })
                          }
                        >
                          S
                        </button>
                      </div>
                    </div>

                    <div className="slider-row">
                      <span className="slider-label">Level</span>
                      <input
                        type="range"
                        min={-12}
                        max={6}
                        step={0.5}
                        value={gain}
                        data-testid={`stem-gain-${stem.id}`}
                        onChange={(e) =>
                          updateStemMix({
                            gainsDb: { ...stemMix.gainsDb, [stem.id]: Number(e.target.value) },
                          })
                        }
                      />
                      <span className="slider-val">
                        {gain >= 0 ? `+${gain.toFixed(1)}` : gain.toFixed(1)} dB
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          <section className="panel" data-testid="stem-surgical-panel">
            <div className="panel-header">
              <div className="panel-title">
                <h2>Surgical Stem-Only Repair (Vocals, Drums &amp; Bass Independent)</h2>
              </div>
            </div>

            <div className="dsp-grid dsp-grid--3">
              <div className="dsp-card">
                <div className="dsp-card-header">
                  <strong>Vocal Stem Cleanup</strong>
                </div>
                <p className="dsp-explain">
                  De-esses harsh sibilants, reduces baked-in AI reverb smear, and lifts 2.8 kHz presence ONLY on the isolated vocal stem — never dulling hi-hats or cymbals.
                </p>
                <div className="dsp-controls">
                  <div className="slider-row">
                    <span className="slider-label">Vocal De-Ess</span>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={stemMix.vocalDeEssAmount}
                      onChange={(e) =>
                        updateStemMix({ vocalDeEssAmount: Number(e.target.value) })
                      }
                    />
                    <span className="slider-val">{Math.round(stemMix.vocalDeEssAmount * 100)}%</span>
                  </div>
                  <div className="slider-row">
                    <span className="slider-label">Vocal De-Reverb</span>
                    <input
                      type="range"
                      min={0}
                      max={0.75}
                      step={0.05}
                      value={stemMix.vocalDeReverbAmount}
                      onChange={(e) =>
                        updateStemMix({ vocalDeReverbAmount: Number(e.target.value) })
                      }
                    />
                    <span className="slider-val">{Math.round(stemMix.vocalDeReverbAmount * 100)}%</span>
                  </div>
                  <div className="slider-row">
                    <span className="slider-label">Vocal Presence</span>
                    <input
                      type="range"
                      min={-3}
                      max={4}
                      step={0.2}
                      value={stemMix.vocalPresenceDb}
                      onChange={(e) =>
                        updateStemMix({ vocalPresenceDb: Number(e.target.value) })
                      }
                    />
                    <span className="slider-val">
                      {stemMix.vocalPresenceDb >= 0 ? '+' : ''}
                      {stemMix.vocalPresenceDb.toFixed(1)} dB
                    </span>
                  </div>
                </div>
              </div>

              <div className="dsp-card">
                <div className="dsp-card-header">
                  <strong>Drum Stem Transient Punch</strong>
                </div>
                <p className="dsp-explain">
                  Restores crisp kick and snare impact lost during neural vocoder smoothing, without pumping vocal air fizz.
                </p>
                <div className="dsp-controls">
                  <div className="slider-row">
                    <span className="slider-label">Attack Punch</span>
                    <input
                      type="range"
                      min={0}
                      max={0.8}
                      step={0.05}
                      value={stemMix.drumPunchAmount}
                      onChange={(e) =>
                        updateStemMix({ drumPunchAmount: Number(e.target.value) })
                      }
                    />
                    <span className="slider-val">{Math.round(stemMix.drumPunchAmount * 100)}%</span>
                  </div>
                </div>
              </div>

              <div className="dsp-card">
                <div className="dsp-card-header">
                  <strong>Bass Stem Phase Alignment</strong>
                </div>
                <p className="dsp-explain">
                  Locks sub frequencies (&lt; 120 Hz) inside the bass stem strictly to mono phase 0° so club &amp; phone playback never cancels.
                </p>
                <div className="dsp-controls">
                  <label className="stem-route-toggle">
                    <input
                      type="checkbox"
                      checked={stemMix.bassMonoTighten}
                      onChange={(e) =>
                        updateStemMix({ bassMonoTighten: e.target.checked })
                      }
                    />
                    <span>Strict Mono Bass &lt; 120 Hz</span>
                  </label>
                </div>
              </div>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
