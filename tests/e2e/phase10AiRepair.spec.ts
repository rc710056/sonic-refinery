import { expect, test } from '@playwright/test';
import { encodeTestWav16, generateSine, generateWhiteNoise, mixChannels } from '../signals.ts';

test('Phase 10: AI Artifact Audit detects metallic resonance & section drift and runs AI Artifact Repair', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });

  await page.goto('/');

  // Synthesize a 6s track with narrow 4.8 kHz metallic ring + abrupt 2s->4s RMS jump (+10.5 dB)
  const sr = 44100;
  const noise = generateWhiteNoise(sr, 6.0, 0.04, 515);
  const ring = generateSine(sr, 6.0, 4800, 0.16);
  const sig = mixChannels(noise, ring);
  for (let i = Math.round(sr * 2.0); i < Math.round(sr * 4.0); i++) {
    sig[i] = Math.max(-0.95, Math.min(0.95, sig[i] * 3.4));
  }
  const wavBytes = encodeTestWav16([sig, sig], sr);

  await page.getByTestId('audio-file-input').setInputFiles({
    name: 'ai-metallic-drift.wav',
    mimeType: 'audio/wav',
    buffer: Buffer.from(wavBytes),
  });

  const audit = page.getByTestId('ai-artifact-audit');
  await expect(audit).toBeVisible({ timeout: 15_000 });
  await expect(audit).toContainText('Hz');

  // Run AI Artifact Repair
  await page.getByTestId('ai-repair-run-btn').click();
  await expect(audit).toContainText('After:', { timeout: 20_000 });

  // Verify STFT De-Resonator enabled in Tab 2 & Section Leveler enabled in Tab 3
  await page.getByTestId('console-tab-eq').click();
  await expect(page.getByTestId('dsp-toggle-spectralDeResonator')).toBeChecked();

  await page.getByTestId('console-tab-dynamics').click();
  await expect(page.getByTestId('dsp-toggle-sectionLeveler')).toBeChecked();

  expect(errors).toEqual([]);
});
