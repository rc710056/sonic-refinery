# Sonic Refinery — Local Audio Analysis, Stem Mixing & AI Artifact Repair Studio

A 100% local, browser-based, non-destructive audio analysis, mastering, stem-splitting, and AI-audio repair workstation built with **React 19**, **TypeScript**, **Web Audio API**, **Web Workers**, **AudioWorklet**, **Essentia.js WASM**, and **ONNX Runtime Web**.

No backend, no API keys, and no cloud uploads — all PCM decoding, spectral diagnostics, stem processing, and audio exports run locally in your browser.

---

## Core Capabilities

- **100% Local & Non-Destructive**: Original decoded PCM buffers are stored immutably in memory (`bufferRegistry.ts`); all processing runs off the main thread across dedicated Web Workers and an `AudioWorklet`.
- **Audio Import & Validation**: Drag-and-drop or file picker for **WAV**, **MP3**, and **FLAC** (where browser decoding is supported), with header magic-byte checks, size/duration guards (250 MB / 20 min), and off-thread waveform mipmaps.
- **Genuine PCM & Musical Analysis (`analysis.worker.ts`, `musical.worker.ts`)**:
  - Sample Peak, 4x Catmull-Rom estimated True Peak, RMS, Crest Factor, DC offset, and consecutive clipping run detection.
  - ITU-R BS.1770 K-weighted integrated & short-term loudness variation + compression likelihood indicator.
  - Windowed Radix-2 FFT (STFT) 7-band energy distribution, Spectral Centroid, Spectral Flux, low-mid buildup, and high-frequency harshness/peakiness.
  - Stereo correlation, `<120 Hz` sub-bass correlation, stereo width ratio, and L/R channel imbalance (gracefully omitted for mono).
  - Essentia.js WASM musical extraction, reference track matching, and streaming target loudness checks.
- **AI-Specific Artifact Audit & Repair (`spectralDeResonator.ts`, `AiArtifactAuditCard.tsx`)**:
  - Detects narrow metallic comb-resonances and section drift common in AI-generated music and repairs them via an STFT De-Resonator and section leveler.
- **4-Stem Processing (`stem.worker.ts`, `demucsOnnxRunner.ts`, `hpssSplitter.ts`)**:
  - Client-side stem separation and per-stem balance/mix adjustments.
- **Multi-Evidence Diagnostics & Adaptive Refinement (`diagnosticEngine.ts`, `adaptiveEngine.ts`)**:
  - Corroborated diagnostic findings with Preview, Apply, and Ignore actions.
  - Conflict-free Auto-Refine mastering chain with Studio Mastering Profiles and numeric Before/After deltas.
- **DSP Processing Rack (`render.worker.ts`, `dsp.worklet.ts`)**:
  - Input Trim & DC Blocker, High-Pass & Low-Pass Filters, 4-Band Parametric EQ, Dynamic EQ, Split-Band De-Esser, Conservative Stereo Side Reverb Reducer, Soft-Knee Compressor, Transient & Tone, Analog Color, Stereo Balance, Mid/Side Width with 4th-order Bass-Mono Safety Crossover, Peak Normalizer, Trim/Fade, and Latency-Compensated Lookahead Safety Limiter.
  - Per-module Solo, Reset, Bypass, and parameter-level Undo/Redo history.
- **Synchronized A/B/Δ Playback & Verified Export**:
  - Single-clock dual-stream playback with 18ms crossfading, Delta listen mode, monitor profiles, and optional LUFS loudness matching.
  - Real-time codec audition (e.g. 128 kbps preview) and export to **WAV** (16/24-bit PCM or 32-bit float) or **MP3** (`@breezystack/lamejs`, 192/256/320 kbps with ID3 tags via `browser-id3-writer`), round-trip `decodeAudioData()` verification, and one-click re-import.

---

## Quick Start

```bash
git clone https://github.com/rc710056/sonic-refinery.git
cd sonic-refinery
npm install
npm run dev
```

## Scripts

```bash
npm run dev       # Start local Vite dev server
npm run build     # Type-check (tsc) and build production bundle
npm test          # Run Vitest unit & DSP/analysis/export test suite
npm run test:e2e  # Run Playwright Chromium end-to-end verification
```

---

## Tech Stack

- **UI & State:** React 19, TypeScript, Zustand, Lucide React
- **Audio & DSP:** Web Audio API, AudioWorklet, 6 Web Workers, Essentia.js (`essentia.js`), ONNX Runtime Web (`onnxruntime-web`), `@ffmpeg/ffmpeg`, `@breezystack/lamejs`, `browser-id3-writer`, `music-metadata`
- **Build & QA:** Vite 8, Vitest 5, Playwright

## Known Browser & DSP Limitations

- **FLAC Decoding**: Relies on the browser's native `AudioContext.decodeAudioData()` codec support; exotic bit depths or non-standard metadata chunks may fail browser decoding.
- **Reverb Reduction Scope**: Implemented conservatively as frequency-weighted Mid/Side ambient attenuation (`>350 Hz` uncorrelated Side energy). It does not remove reverb on mono tracks or center-panned dry/wet mixtures.
- **Clipped Peak Reconstruction**: Hard-clipped waveforms cannot be mathematically restored to their original unclipped peaks; the studio reduces headroom, tames harshness, and prevents further downstream clipping.
- **Memory Bounds**: Large files (`>250 MB` or `>20 min` decoded PCM) are blocked to prevent browser tab out-of-memory errors.

## License

[MIT](LICENSE)
