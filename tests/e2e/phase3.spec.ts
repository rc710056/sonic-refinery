import { expect, test } from '@playwright/test';
import { encodeTestWav16, generateSine, mixChannels } from '../signals.ts';

test('Phase 3: Applies diagnostic fix via DSP worker, enables B Refined, and supports Undo/Redo/Reset', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });

  await page.goto('/');

  const sr = 44100;
  const mud = mixChannels(generateSine(sr, 2.5, 280, 0.55), generateSine(sr, 2.5, 1000, 0.14));
  const wavBytes = encodeTestWav16([mud, mud], sr);

  await page.getByTestId('audio-file-input').setInputFiles({
    name: 'muddy-rack-test.wav',
    mimeType: 'audio/wav',
    buffer: Buffer.from(wavBytes),
  });

  const mudIssue = page.getByTestId('diag-issue-low_mid_buildup');
  await expect(mudIssue).toBeVisible({ timeout: 15_000 });

  await mudIssue.getByRole('button', { name: 'Apply' }).click();
  await expect(page.getByTestId('ab-refined')).toBeEnabled({ timeout: 15_000 });

  // Open EQ & Vocal Cleanup tab to inspect active EQ, Q, Undo/Redo, Reset All
  await page.getByTestId('console-tab-eq').click();
  await expect(page.getByTestId('dsp-toggle-parametricEq')).toBeChecked();

  await page.getByTestId('dsp-undo').click();
  await expect(page.getByTestId('dsp-toggle-parametricEq')).not.toBeChecked({ timeout: 10_000 });

  await page.getByTestId('dsp-redo').click();
  await expect(page.getByTestId('dsp-toggle-parametricEq')).toBeChecked({ timeout: 10_000 });

  await page.getByTestId('dsp-reset-all').click();
  await expect(page.getByTestId('ab-refined')).toBeDisabled({ timeout: 10_000 });

  expect(errors).toEqual([]);
});
