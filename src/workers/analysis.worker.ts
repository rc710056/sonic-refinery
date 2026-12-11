import { analyzeTrackPcm } from '../analysis/analyzeTrack.ts';
import type { AnalysisConfig, AnalysisReport } from '../types/analysis.ts';

interface AnalyzeWorkerRequest {
  channels: Float32Array[];
  sampleRate: number;
  config: AnalysisConfig;
}

type AnalyzeWorkerResponse =
  | { type: 'progress'; percent: number }
  | { type: 'complete'; report: AnalysisReport };

self.onmessage = (event: MessageEvent<AnalyzeWorkerRequest>) => {
  const { channels, sampleRate, config } = event.data;
  const report = analyzeTrackPcm(channels, sampleRate, config, (percent) => {
    const msg: AnalyzeWorkerResponse = { type: 'progress', percent };
    self.postMessage(msg);
  });
  const doneMsg: AnalyzeWorkerResponse = { type: 'complete', report };
  self.postMessage(doneMsg);
};
