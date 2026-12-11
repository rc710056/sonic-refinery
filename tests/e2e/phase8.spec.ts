import { expect, test } from '@playwright/test';
import { encodeTestWav16, generateSine, mixChannels } from '../signals.ts';

test('Phase 8 & 9: Unified Studio Console profiles, Vocal/Bass bars, EQ Q/Curve, Compressor Knee/Color, Presets & Export sizes', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });

  await page.goto('/');

  const sr = 44100;
  const sig = mixChannels(generateSine(sr, 2.0, 280, 0.45), generateSine(sr, 2.0, 2600, 0.25));
  const wavBytes = encodeTestWav16([sig, sig], sr);

  await page.getByTestId('audio-file-input').setInputFiles({
    name: 'ai-vocal-track.wav',
    mimeType: 'audio/wav',
    buffer: Buffer.from(wavBytes),
  });

  await expect(page.getByTestId('unified-studio-console')).toBeVisible({ timeout: 15_000 });

  // 1. Apply Vocal Clarity profile (one of the 6 Mastering Profiles)
  await page.getByTestId('master-profile-vocal_clarity').click();
  await expect(page.getByTestId('ab-refined')).toBeEnabled({ timeout: 15_000 });

  // 2. Adjust Vocals & Bass balance bars + Device Monitor
  await page.getByTestId('mix-bar-vocals').fill('2.8');
  await page.getByTestId('mix-bar-bass').fill('-1.6');
  await page.getByTestId('monitor-profile-headphones').click();
  await expect(page.getByTestId('monitor-profile-desc')).toContainText('over-ear headphone');

  // 3. Save a preset configuration
  await page.getByTestId('preset-name-input').fill('My Vocal Master');
  await page.getByTestId('save-preset-btn').click();
  await expect(page.getByTestId('preset-item-My Vocal Master')).toBeVisible();

  // 4. Open Tab 2: EQ & Vocal Cleanup -> verify EQ curve canvas, Q slider, and Dynamic EQ
  await page.getByTestId('console-tab-eq').click();
  await expect(page.getByTestId('eq-spectrum-canvas')).toBeVisible();
  await expect(page.getByTestId('eq-band-1-q')).toBeVisible();
  await expect(page.getByTestId('dsp-toggle-dynamicEq')).toBeChecked();

  // 5. Open Tab 3: Dynamics & Color -> verify Knee/Attack/Release & optional Analog Color
  await page.getByTestId('console-tab-dynamics').click();
  await expect(page.getByTestId('comp-knee')).toBeVisible();
  await expect(page.getByTestId('dsp-toggle-analogColor')).not.toBeChecked();
  await page.getByTestId('dsp-toggle-analogColor').check();
  await expect(page.getByTestId('dsp-toggle-analogColor')).toBeChecked();

  // 6. Open Tab 5: Compare & Export -> verify file sizes and verified WAV export
  await page.getByTestId('console-tab-export').click();
  await expect(page.getByTestId('export-size-estimate')).toContainText('Source File:');
  await expect(page.getByTestId('export-size-estimate')).toContainText('Est. Export:');
  await page.getByTestId('export-render-btn').click();
  await expect(page.getByTestId('export-actual-size')).toContainText('→', { timeout: 20_000 });

  expect(errors).toEqual([]);
});
