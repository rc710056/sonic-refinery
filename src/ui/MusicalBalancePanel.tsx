import { Headphones, Disc3, SlidersHorizontal } from 'lucide-react';
import {
  extractMusicalBalance,
  MASTERING_PROFILES,
} from '../dsp/masteringProfiles.ts';
import { MONITOR_PROFILES } from '../playback/monitorProfiles.ts';
import { useStudioStore } from '../state/studioStore.ts';

export function MusicalBalancePanel() {
  const metadata = useStudioStore((s) => s.metadata);
  const originalAnalysis = useStudioStore((s) => s.originalAnalysis);
  const dspChain = useStudioStore((s) => s.dspChain);
  const activeProfileId = useStudioStore((s) => s.activeProfileId);
  const monitorProfileId = useStudioStore((s) => s.monitorProfileId);
  const isRendering = useStudioStore((s) => s.isRendering);

  const applyMasteringProfile = useStudioStore((s) => s.applyMasteringProfile);
  const updateMusicalBalance = useStudioStore((s) => s.updateMusicalBalance);
  const setMonitorProfile = useStudioStore((s) => s.setMonitorProfile);

  if (!metadata || !originalAnalysis) return null;

  const balance = extractMusicalBalance(dspChain);
  const activeMonitor = MONITOR_PROFILES.find((m) => m.id === monitorProfileId) ?? MONITOR_PROFILES[0];

  return (
    <section
      className="panel musical-panel"
      data-testid="musical-balance-panel"
      aria-label="Studio Sound Profiles, Vocal/Bass Bars, and Device Check"
    >
      {/* 1. Studio Mastering Sound Profiles (Affects Export) */}
      <div className="musical-section">
        <div className="panel-header">
          <div className="panel-title">
            <Disc3 size={15} />
            <h2>Studio Mastering Profiles</h2>
          </div>
          <span className="mono-dim">Shapes DSP chain &amp; final exported audio</span>
        </div>

        <div className="profile-cards-grid">
          {MASTERING_PROFILES.map((profile) => {
            const active = activeProfileId === profile.id;
            return (
              <button
                key={profile.id}
                type="button"
                disabled={isRendering}
                data-testid={`master-profile-${profile.id}`}
                className={`profile-card ${active ? 'profile-card--active' : ''}`}
                onClick={() => void applyMasteringProfile(profile.id)}
              >
                <div className="profile-card-top">
                  <strong>{profile.name}</strong>
                </div>
                <span className="profile-tag">{profile.bestFor}</span>
                <p>{profile.tagline}</p>
              </button>
            );
          })}
        </div>
      </div>

      {/* 2. Musical Mix Balance Bars + 3. Device Translation Monitor */}
      <div className="musical-split">
        <div className="meter-block">
          <div className="musical-subhead">
            <h3>
              <SlidersHorizontal size={13} /> Musical Mix Balance (Frequency &amp; Transient Bars)
            </h3>
            <span className="mono-dim" style={{ fontSize: '0.68rem' }}>
              Shapes EQ bands &amp; attack across the mix (not isolated neural stems)
            </span>
          </div>

          <div className="balance-bars-grid">
            <label className="balance-bar-row">
              <div className="balance-bar-label">
                <span>Bass Weight (40–180 Hz)</span>
                <strong>{balance.bassDb >= 0 ? '+' : ''}{balance.bassDb.toFixed(1)} dB</strong>
              </div>
              <input
                type="range"
                min={-6}
                max={6}
                step={0.2}
                value={balance.bassDb}
                data-testid="mix-bar-bass"
                onChange={(e) => updateMusicalBalance({ bassDb: Number(e.target.value) })}
              />
            </label>

            <label className="balance-bar-row">
              <div className="balance-bar-label">
                <span>Music / Body (200–500 Hz)</span>
                <strong>{balance.musicBodyDb >= 0 ? '+' : ''}{balance.musicBodyDb.toFixed(1)} dB</strong>
              </div>
              <input
                type="range"
                min={-6}
                max={6}
                step={0.2}
                value={balance.musicBodyDb}
                data-testid="mix-bar-music"
                onChange={(e) => updateMusicalBalance({ musicBodyDb: Number(e.target.value) })}
              />
            </label>

            <label className="balance-bar-row">
              <div className="balance-bar-label">
                <span>Vocals / Presence (1.5–4 kHz)</span>
                <strong>{balance.vocalsDb >= 0 ? '+' : ''}{balance.vocalsDb.toFixed(1)} dB</strong>
              </div>
              <input
                type="range"
                min={-6}
                max={6}
                step={0.2}
                value={balance.vocalsDb}
                data-testid="mix-bar-vocals"
                onChange={(e) => updateMusicalBalance({ vocalsDb: Number(e.target.value) })}
              />
            </label>

            <label className="balance-bar-row">
              <div className="balance-bar-label">
                <span>Treble / Air (8–16 kHz)</span>
                <strong>{balance.trebleAirDb >= 0 ? '+' : ''}{balance.trebleAirDb.toFixed(1)} dB</strong>
              </div>
              <input
                type="range"
                min={-6}
                max={6}
                step={0.2}
                value={balance.trebleAirDb}
                data-testid="mix-bar-treble"
                onChange={(e) => updateMusicalBalance({ trebleAirDb: Number(e.target.value) })}
              />
            </label>

            <label className="balance-bar-row">
              <div className="balance-bar-label">
                <span>Drum &amp; Pluck Punch (Attack)</span>
                <strong>{balance.punchPercent}%</strong>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                value={balance.punchPercent}
                data-testid="mix-bar-punch"
                onChange={(e) => updateMusicalBalance({ punchPercent: Number(e.target.value) })}
              />
            </label>
          </div>
        </div>

        <div className="meter-block">
          <div className="musical-subhead">
            <h3>
              <Headphones size={13} /> Playback Device Check (Listen Only)
            </h3>
            <span className="mono-dim" style={{ fontSize: '0.68rem' }}>
              Simulates how your track translates on real speakers — does not alter export
            </span>
          </div>

          <div className="monitor-pills" role="group" aria-label="Playback Device Simulation">
            {MONITOR_PROFILES.map((m) => (
              <button
                key={m.id}
                type="button"
                data-testid={`monitor-profile-${m.id}`}
                className={`btn btn--sm ${monitorProfileId === m.id ? 'btn--active' : 'btn--secondary'}`}
                onClick={() => setMonitorProfile(m.id)}
              >
                {m.label}
              </button>
            ))}
          </div>

          <p className="monitor-desc" data-testid="monitor-profile-desc">
            <strong>Active Monitor:</strong> {activeMonitor.shortDesc}
          </p>
        </div>
      </div>
    </section>
  );
}
