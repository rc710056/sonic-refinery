import { computeWaveformMipmap } from '../audio/waveformMipmap.ts';
import { processOfflineChain } from '../dsp/chainProcessor.ts';
import type { WaveformMipmap } from '../types/audio.ts';
import type { DspChainConfig, DspModuleId } from '../types/dsp.ts';

interface RenderRequest {
  channels: Float32Array[];
  sampleRate: number;
  config: DspChainConfig;
  soloModule?: DspModuleId;
}

type RenderResponse =
  | { type: 'progress'; percent: number }
  | { type: 'complete'; channels: Float32Array[]; mipmap: WaveformMipmap };

self.onmessage = (event: MessageEvent<RenderRequest>) => {
  const { channels, sampleRate, config, soloModule } = event.data;

  const processed = processOfflineChain(channels, sampleRate, config, {
    soloModule,
    onProgress: (percent) => {
      const msg: RenderResponse = { type: 'progress', percent };
      self.postMessage(msg);
    },
  });

  const mipmap = computeWaveformMipmap(processed, sampleRate);
  const transferList: ArrayBuffer[] = [];
  for (const ch of processed) {
    if (ch.buffer instanceof ArrayBuffer) transferList.push(ch.buffer);
  }
  for (const level of mipmap.levels) {
    for (const ch of level.channels) {
      if (ch.buffer instanceof ArrayBuffer) transferList.push(ch.buffer);
    }
  }

  const done: RenderResponse = { type: 'complete', channels: processed, mipmap };
  self.postMessage(done, { transfer: transferList });
};
