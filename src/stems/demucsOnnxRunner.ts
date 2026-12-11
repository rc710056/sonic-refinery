import type { StemSet } from './stemTypes.ts';

/**
 * Browser WebGPU / ONNX Runtime HT-Demucs Stem Separation Engine + IndexedDB Model Cache.
 * Supports loading user-supplied local `.onnx` HT-Demucs models or caching remote models
 * in IndexedDB (`sonic-refinery-models`), executing via `webgpu` with `wasm` fallback.
 */

const DB_NAME = 'sonic-refinery-models';
const STORE_NAME = 'onnx-models';
const DEFAULT_MODEL_KEY = 'htdemucs-v4-onnx';

export const RECOMMENDED_DEMUCS_REPOS = [
  {
    name: 'StemSplit/demucs-onnx',
    url: 'https://github.com/StemSplit/demucs-onnx',
    note: 'HT-Demucs ONNX exports & inference runtime for WebGPU/ONNX Runtime Web',
  },
  {
    name: 'monteslu/htdemucs-web-onnx',
    url: 'https://huggingface.co/monteslu/htdemucs-web-onnx',
    note: 'Split 21-piece fp16/fp32 ONNX graph engineered to avoid WebGPU UI freezes',
  },
] as const;

export async function detectWebGpuSupport(): Promise<{ available: boolean; detail: string }> {
  try {
    const nav = navigator as Navigator & { gpu?: { requestAdapter?: () => Promise<unknown> } };
    if (!nav.gpu || typeof nav.gpu.requestAdapter !== 'function') {
      return { available: false, detail: 'WebGPU not available in this browser; WASM fallback will be used.' };
    }
    const adapter = await nav.gpu.requestAdapter();
    if (!adapter) {
      return { available: false, detail: 'No WebGPU GPU adapter exposed; WASM fallback will be used.' };
    }
    return { available: true, detail: 'WebGPU GPU adapter active.' };
  } catch {
    return { available: false, detail: 'WebGPU check unavailable; WASM fallback will be used.' };
  }
}

function openModelDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is unavailable in this environment.'));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open IndexedDB model cache.'));
  });
}

export async function saveOnnxModelToCache(
  bytes: ArrayBuffer,
  key = DEFAULT_MODEL_KEY,
): Promise<void> {
  const db = await openModelDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(bytes, key);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error ?? new Error('Failed to save ONNX model to IndexedDB.'));
    };
  });
}

export async function loadOnnxModelFromCache(key = DEFAULT_MODEL_KEY): Promise<ArrayBuffer | null> {
  try {
    const db = await openModelDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(key);
      req.onsuccess = () => {
        db.close();
        resolve((req.result as ArrayBuffer | undefined) ?? null);
      };
      req.onerror = () => {
        db.close();
        reject(req.error);
      };
    });
  } catch {
    return null;
  }
}

export async function clearOnnxModelCache(key = DEFAULT_MODEL_KEY): Promise<void> {
  try {
    const db = await openModelDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(key);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error);
      };
    });
  } catch {
    // ignore
  }
}

async function resampleToRate(
  channels: readonly Float32Array[],
  fromRate: number,
  toRate: number,
): Promise<Float32Array[]> {
  if (fromRate === toRate) return channels.map((c) => new Float32Array(c));
  const length = channels[0]?.length ?? 0;
  const targetLen = Math.max(1, Math.round((length * toRate) / fromRate));
  const ctx = new OfflineAudioContext(channels.length, targetLen, toRate);
  const buf = ctx.createBuffer(channels.length, length, fromRate);
  for (let ch = 0; ch < channels.length; ch++) {
    buf.copyToChannel(new Float32Array(channels[ch]), ch);
  }
  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.connect(ctx.destination);
  src.start(0);
  const rendered = await ctx.startRendering();
  const out: Float32Array[] = [];
  for (let ch = 0; ch < rendered.numberOfChannels; ch++) {
    out.push(new Float32Array(rendered.getChannelData(ch)));
  }
  return out;
}

/**
 * Run HT-Demucs style single-graph ONNX inference in chunked 44.1 kHz windows
 * (`[1, 2, chunkSamples]` -> `[1, 4, 2, chunkSamples]` [drums, bass, other, vocals]).
 */
export async function separateWithDemucsOnnx(
  channels: readonly Float32Array[],
  sampleRate: number,
  modelBytes: ArrayBuffer,
  onProgress?: (pct: number, status: string) => void,
): Promise<StemSet> {
  const ort = await import('onnxruntime-web');
  const gpuInfo = await detectWebGpuSupport();
  const providers: ('webgpu' | 'wasm')[] = gpuInfo.available ? ['webgpu', 'wasm'] : ['wasm'];

  onProgress?.(5, `Initializing ONNX session (${providers[0].toUpperCase()})`);

  const session = await ort.InferenceSession.create(modelBytes, {
    executionProviders: providers,
  });

  const inputName = session.inputNames[0];
  const outputName = session.outputNames[0];
  if (!inputName || !outputName) {
    throw new Error('Invalid ONNX model: missing expected waveform input/output tensor names.');
  }

  const modelRate = 44100;
  const stereoIn =
    channels.length >= 2
      ? [channels[0], channels[1]]
      : [channels[0], new Float32Array(channels[0])];

  onProgress?.(10, 'Preparing 44.1 kHz stereo chunks');
  const workChannels = await resampleToRate(stereoIn, sampleRate, modelRate);
  const totalLen = workChannels[0].length;

  const chunkSamples = 343980; // standard HT-Demucs 7.8s window
  const overlapSamples = Math.round(chunkSamples * 0.2);
  const hopSamples = chunkSamples - overlapSamples;

  const drumsAccum = [new Float32Array(totalLen), new Float32Array(totalLen)];
  const bassAccum = [new Float32Array(totalLen), new Float32Array(totalLen)];
  const otherAccum = [new Float32Array(totalLen), new Float32Array(totalLen)];
  const vocalsAccum = [new Float32Array(totalLen), new Float32Array(totalLen)];
  const weightAccum = new Float32Array(totalLen);

  // Triangular overlap-add taper
  const taper = new Float32Array(chunkSamples).fill(1);
  for (let i = 0; i < overlapSamples; i++) {
    const w = (i + 1) / overlapSamples;
    taper[i] = w;
    taper[chunkSamples - 1 - i] = w;
  }

  const numChunks = Math.max(1, Math.ceil(Math.max(0, totalLen - overlapSamples) / hopSamples));
  const chunkBuf = new Float32Array(2 * chunkSamples);

  for (let c = 0; c < numChunks; c++) {
    const offset = c * hopSamples;
    chunkBuf.fill(0);
    const valid = Math.min(chunkSamples, totalLen - offset);
    for (let i = 0; i < valid; i++) {
      chunkBuf[i] = workChannels[0][offset + i];
      chunkBuf[chunkSamples + i] = workChannels[1][offset + i];
    }

    onProgress?.(
      12 + Math.round((c / numChunks) * 80),
      `Separating chunk ${c + 1}/${numChunks} (${providers[0].toUpperCase()})`,
    );

    const inputTensor = new ort.Tensor('float32', chunkBuf, [1, 2, chunkSamples]);
    const results = await session.run({ [inputName]: inputTensor });
    const outTensor = results[outputName];
    const data = outTensor.data as Float32Array;
    const dims = outTensor.dims;

    // Expected dims: [1, 4, 2, chunkSamples] -> [drums, bass, other, vocals]
    if (dims.length !== 4 || dims[1] < 4 || dims[2] < 2) {
      throw new Error(
        `Unexpected ONNX output tensor shape [${dims.join(', ')}]. Expected [1, 4, 2, ${chunkSamples}].`,
      );
    }

    const stemStride = dims[2] * dims[3];
    const chStride = dims[3];

    for (let i = 0; i < valid; i++) {
      const idx = offset + i;
      const w = taper[i];
      weightAccum[idx] += w;
      for (let ch = 0; ch < 2; ch++) {
        drumsAccum[ch][idx] += data[0 * stemStride + ch * chStride + i] * w;
        bassAccum[ch][idx] += data[1 * stemStride + ch * chStride + i] * w;
        otherAccum[ch][idx] += data[2 * stemStride + ch * chStride + i] * w;
        vocalsAccum[ch][idx] += data[3 * stemStride + ch * chStride + i] * w;
      }
    }
  }

  for (let i = 0; i < totalLen; i++) {
    const inv = weightAccum[i] > 1e-6 ? 1 / weightAccum[i] : 1;
    for (let ch = 0; ch < 2; ch++) {
      drumsAccum[ch][i] *= inv;
      bassAccum[ch][i] *= inv;
      otherAccum[ch][i] *= inv;
      vocalsAccum[ch][i] *= inv;
    }
  }

  onProgress?.(94, 'Resampling stems back to project sample rate');
  const [drums, bass, other, vocals] = await Promise.all([
    resampleToRate(drumsAccum, modelRate, sampleRate),
    resampleToRate(bassAccum, modelRate, sampleRate),
    resampleToRate(otherAccum, modelRate, sampleRate),
    resampleToRate(vocalsAccum, modelRate, sampleRate),
  ]);

  const finalLen = channels[0].length;
  const trimToSource = (arr: Float32Array[]) =>
    arr.slice(0, channels.length).map((ch) => ch.subarray(0, finalLen).slice());

  await session.release().catch(() => undefined);
  onProgress?.(100, 'HT-Demucs ONNX stem separation complete');

  return {
    engine: 'htdemucs_onnx',
    sampleRate,
    lengthSamples: finalLen,
    durationSec: sampleRate > 0 ? finalLen / sampleRate : 0,
    vocals: trimToSource(vocals),
    drums: trimToSource(drums),
    bass: trimToSource(bass),
    other: trimToSource(other),
    notes: [
      `Separated with local ONNX Runtime (${providers[0].toUpperCase()}) neural HT-Demucs graph.`,
    ],
  };
}
