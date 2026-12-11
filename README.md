<div align="center">

# Sonic Refinery

### 100% Local Browser Audio Mastering, 4-Stem Mixing & AI Artifact Repair Studio

*Zero backend. Zero API keys. Zero uploads. Non-destructive PCM analysis, STFT de-resonating, stem separation, loudness-matched A/B/Δ auditioning, and verified WAV/MP3 export — all inside your browser.*

[![Live Web App](https://img.shields.io/badge/Live%20Web%20App-GitHub%20Pages-2563EB?style=for-the-badge&logo=github)](https://rc710056.github.io/sonic-refinery/)
[![Open in GitHub Codespaces](https://img.shields.io/badge/Open%20in-Codespaces-181717?style=for-the-badge&logo=github)](https://codespaces.new/rc710056/sonic-refinery)
[![CI & Pages Deploy](https://github.com/rc710056/sonic-refinery/actions/workflows/deploy.yml/badge.svg)](https://github.com/rc710056/sonic-refinery/actions/workflows/deploy.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-10B981.svg)](LICENSE)

<br/>

![Sonic Refinery Live Walkthrough](docs/media/demo.gif)

**[Try the Live App](https://rc710056.github.io/sonic-refinery/)** · **[Watch Full HD Video (`demo.mp4`)](docs/media/demo.mp4)** · **[Architecture](#architecture)** · **[Quick Start](#quick-start)**

</div>

---

## Why Sonic Refinery?

Paid cloud mastering platforms and stem tools charge monthly subscriptions, upload your unreleased tracks to third-party servers, and rarely fix the **metallic comb-resonances** or **abrupt section loudness jumps** common in AI-generated music.

| Capability | Sonic Refinery | Cloud Mastering SaaS | Traditional DAW |
| :--- | :---: | :---: | :---: |
| **Cost** | **Free & Open Source (MIT)** | $10–$30 / mo | Paid license + plugins |
| **Privacy** | **100% Local Browser RAM** | Uploads audio to cloud | Local |
| **AI Comb-Resonance Repair** | **STFT De-Resonator + Section Leveler** | Rarely included | Manual surgical EQ |
| **4-Stem Separation** | **Offline HPSS + Optional ONNX HT-Demucs** | Paywalled | Separate tool required |
| **Pre-Publish Streaming Check** | **Spotify, Apple, YouTube, SoundCloud** | Limited | External metering plugins |
| **Setup Time** | **0 sec (works in browser)** | Account + upload | Heavy install |

---

## Feature Tour

### 1. AI Artifact Audit, Musical Telemetry & Mastering Profiles
Automatically scans decoded PCM off-thread with **Essentia.js WASM** (BPM, musical key, tuning, EBU R128 LRA) and detects narrow metallic comb-resonances, low-mid mud, sub-bass phase issues, and abrupt section level jumps — then repairs them in one click with numeric Before/After deltas.

![AI Artifact Audit and Studio Mastering Console](docs/media/02-master-ai-repair.png)

### 2. Live Spectrum & Corrective EQ Rack
Inspect the **Original vs. Refined** 20 Hz–20 kHz spectrum overlaid with your live EQ response curve. Includes 4-band Parametric EQ, Dynamic EQ, STFT Spectral De-Resonator, Split-Band De-Esser, Soft-Knee Compressor, Analog Color, Stereo Mid/Side Width with 120 Hz bass-mono safety lock, and Latency-Compensated Lookahead Limiter.

![Live Spectrum and Corrective EQ](docs/media/03-eq-spectrum.png)

### 3. Local 4-Stem Separation & Surgical Stem Mix
Split tracks locally into **Vocals / Lead**, **Drums / Transients**, **Bass / Sub**, and **Other / Harmony** using instant offline HPSS + Mid/Side separation (with lossless residual reconstruction) or load a local **HT-Demucs `.onnx`** model via `onnxruntime-web`, then route stem levels directly into the mastering chain.

![Local 4-Stem Separation Mixer](docs/media/04-ai-stems.png)

### 4. Commercial Reference Matching, Auto-Trim & Streaming Target Alignment
Upload any commercial reference track to compute a 7-band tonal delta match, auto-trim dead intro/outro silence with cosine S-curve fades, and align levels to **Spotify / Tidal (`-14 LUFS`)**, **Apple Music (`-16 LUFS`)**, **YouTube (`-14 LUFS`)**, or **SoundCloud (`-9.5 LUFS`)**.

![Pre-Publish Reference Match and Streaming Checker](docs/media/05-prepublish-streaming.png)

### 5. Lossy Codec Audition, Delta A/B/Δ & Verified Export
Audition how your master survives **128 kbps MP3 / AAC** streaming compression before exporting, switch seamlessly between **A (Original)**, **B (Refined)**, and **Δ (Difference)** with loudness matching, embed **ID3 metadata / cover art**, or run **EP / Album Batch Cohesion** across multiple tracks.

![Verified Export and Before/After Metrics](docs/media/06-verified-export.png)

---

## Architecture

All heavy DSP, FFT, WASM, and export encoding runs off the main UI thread in **6 dedicated Web Workers** + an **AudioWorklet** while keeping original PCM buffers immutable:

```mermaid
flowchart LR
    UI["React 19 + Zustand Studio Cockpit"] --> REG["Immutable PCM Buffer Registry"]
    REG --> W1["analysis.worker.ts (BS.1770 LUFS, True Peak, FFT)"]
    REG --> W2["musical.worker.ts (Essentia.js WASM Key / BPM / LRA)"]
    REG --> W3["stem.worker.ts (HPSS + ONNX HT-Demucs)"]
    REG --> W4["render.worker.ts (Non-Destructive DSP Chain)"]
    UI --> AW["dsp.worklet.ts + Single-Clock A/B/Δ Transport"]
    W4 --> EXP["mp3Export.worker.ts / WAV Encoder + ID3 + Decode Verify"]
```

---

## Quick Start

Run it immediately via **[GitHub Pages](https://rc710056.github.io/sonic-refinery/)**, **[GitHub Codespaces](https://codespaces.new/rc710056/sonic-refinery)**, or locally:

```bash
git clone https://github.com/rc710056/sonic-refinery.git
cd sonic-refinery
npm install
npm run dev
```

### Available Commands

```bash
npm run dev       # Start local Vite dev server
npm run build     # Type-check (tsc) and build production bundle
npm test          # Run Vitest unit & DSP/analysis/export suite (49 tests)
npm run test:e2e  # Run Playwright Chromium E2E suite (10 end-to-end specs)
```

---

## Tech Stack

- **Frontend & State:** React 19, TypeScript, Zustand, Lucide React
- **Audio & DSP:** Web Audio API, AudioWorklet, 6 Web Workers, Essentia.js (`essentia.js`), ONNX Runtime Web (`onnxruntime-web`), `@ffmpeg/ffmpeg`, `@breezystack/lamejs`, `browser-id3-writer`, `music-metadata`
- **Build & QA:** Vite 8, Vitest 5, Playwright

## Known Browser & DSP Limitations

- **FLAC Decoding:** Relies on the browser's native `AudioContext.decodeAudioData()` codec support; exotic bit depths or non-standard metadata chunks may fail browser decoding.
- **Reverb Reduction Scope:** Implemented conservatively as frequency-weighted Mid/Side ambient attenuation (`>350 Hz` uncorrelated Side energy). It does not remove reverb on mono tracks or center-panned dry/wet mixtures.
- **Clipped Peak Reconstruction:** Hard-clipped waveforms cannot be mathematically restored to their original unclipped peaks; the studio reduces headroom, tames harshness, and prevents further downstream clipping.
- **Memory Bounds:** Large files (`>250 MB` or `>20 min` decoded PCM) are blocked to prevent browser tab out-of-memory errors.

## License

Released under the [MIT License](LICENSE).
