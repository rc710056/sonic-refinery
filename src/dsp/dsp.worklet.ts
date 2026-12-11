import { createDefaultDspChain, type DspChainConfig } from '../types/dsp.ts';
import { DspChainProcessor } from './chainProcessor.ts';

type WorkletMessage =
  | { type: 'config'; config: DspChainConfig }
  | { type: 'bypass'; bypassed: boolean }
  | { type: 'reset' };

class SonicRefineryWorkletProcessor extends AudioWorkletProcessor {
  private processor: DspChainProcessor;
  private bypassed = false;

  constructor() {
    super();
    this.processor = new DspChainProcessor(2, sampleRate, createDefaultDspChain());
    this.port.onmessage = (event: MessageEvent<WorkletMessage>) => {
      const msg = event.data;
      if (msg.type === 'config') {
        this.processor.updateConfig(msg.config);
      } else if (msg.type === 'bypass') {
        this.bypassed = msg.bypassed;
      } else if (msg.type === 'reset') {
        this.processor.reset();
      }
    };
  }

  process(inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    const input = inputs[0];
    const output = outputs[0];
    if (!input || !output || input.length === 0 || output.length === 0) {
      return true;
    }

    const chCount = Math.min(input.length, output.length);
    const frameCount = output[0].length;
    const activeChannels: Float32Array[] = [];

    for (let ch = 0; ch < chCount; ch++) {
      output[ch].set(input[ch]);
      activeChannels.push(output[ch]);
    }

    if (!this.bypassed) {
      this.processor.processBlock(activeChannels, frameCount);
    }

    return true;
  }
}

registerProcessor('sonic-refinery-dsp', SonicRefineryWorkletProcessor);
