import type { WaveformMipmap } from '../types/audio.ts';
import type { DspChainConfig, DspModuleId } from '../types/dsp.ts';

export interface RenderResult {
  channels: Float32Array[];
  mipmap: WaveformMipmap;
}

export function renderChainOffThread(
  originalChannels: readonly Float32Array[],
  sampleRate: number,
  config: DspChainConfig,
  soloModule?: DspModuleId,
  onProgress?: (percent: number) => void,
): Promise<RenderResult> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('../workers/render.worker.ts', import.meta.url), {
      type: 'module',
    });

    const copies = originalChannels.map((ch) => new Float32Array(ch));
    const transfers = copies
      .map((ch) => ch.buffer)
      .filter((buf): buf is ArrayBuffer => buf instanceof ArrayBuffer);

    worker.onmessage = (
      event: MessageEvent<
        | { type: 'progress'; percent: number }
        | { type: 'complete'; channels: Float32Array[]; mipmap: WaveformMipmap }
      >,
    ) => {
      if (event.data.type === 'progress') {
        onProgress?.(event.data.percent);
      } else {
        worker.terminate();
        resolve({
          channels: event.data.channels,
          mipmap: event.data.mipmap,
        });
      }
    };

    worker.onerror = (err) => {
      worker.terminate();
      reject(new Error(`DSP render failed: ${err.message}`));
    };

    worker.postMessage(
      { channels: copies, sampleRate, config, soloModule },
      transfers,
    );
  });
}
