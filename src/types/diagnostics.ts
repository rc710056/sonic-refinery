import type { DspModuleId } from './dsp.ts';

export type IssueCategory =
  | 'sub_sonic_rumble'
  | 'low_mid_buildup'
  | 'high_freq_harshness'
  | 'metallic_comb_resonance'
  | 'weak_low_end'
  | 'dark_recessed_top_end'
  | 'thin_bright_balance'
  | 'over_compression'
  | 'weak_dynamic_contrast'
  | 'section_level_drift'
  | 'clipping_headroom'
  | 'sub_bass_phase'
  | 'mono_compatibility_risk'
  | 'channel_imbalance'
  | 'excessive_ambient_side';

export type IssueSeverity = 'low' | 'medium' | 'high';
export type IssueStatus = 'pending' | 'applied' | 'ignored';

export interface DiagnosticIssue {
  id: string;
  category: IssueCategory;
  title: string;
  severity: IssueSeverity;
  confidence: number; // 0..1
  startTime: number;
  endTime: number;
  explanation: string;
  evidence: string[];
  recommendedModule: DspModuleId;
  recommendedParams: Record<string, number | boolean | string>;
  status: IssueStatus;
}
