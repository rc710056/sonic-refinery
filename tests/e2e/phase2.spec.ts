import { expect, test } from '@playwright/test';
import { encodeTestWav16, generateSine, mixChannels } from '../signals.ts';

test('Phase 2: Runs real off-thread PCM analysis, updates segment interval, and displays corroborated diagnostics', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });

  await page.goto('/');

  const sr = 44100;
  const mudBase = mixChannels(generateSine(sr, 4.0, 280, 0.5), generateSine(sr, 4.0, 1000, 0.14));
  const wavBytes = encodeTestWav16([mudBase, mudBase.map((v) => v * 0.45)], sr);

  await page.getByTestId('audio-file-input').setInputFiles({
    name: 'muddy-imbalanced.wav',
    mimeType: 'audio/wav',
    buffer: Buffer.from(wavBytes),
  });

  await expect(page.getByTestId('diagnostics-panel')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('diag-issue-low_mid_buildup')).toBeVisible();
  await expect(page.getByTestId('diag-issue-channel_imbalance')).toBeVisible();

  const mudIssue = page.getByTestId('diag-issue-low_mid_buildup');
  await mudIssue.getByRole('button', { name: 'Ignore' }).click();
  await expect(mudIssue.getByRole('button', { name: 'Restore' })).toBeVisible();
  await mudIssue.getByRole('button', { name: 'Restore' }).click();

  // Switch to Stereo & Diagnostics tab to inspect full Analysis + Segment Interval
  await page.getByTestId('console-tab-stereo').click();
  await expect(page.getByTestId('analysis-panel')).toBeVisible();
  await expect(page.getByTestId('metric-peak')).toContainText('dBFS');
  await expect(page.getByTestId('metric-correlation')).toContainText('1.000');
  await expect(page.getByTestId('metric-mono-compat')).toContainText('Safe');

  await expect(page.locator('.segments-table tbody tr')).toHaveCount(2);
  await page.getByTestId('analysis-interval-select').selectOption('1');
  await expect(page.locator('.segments-table tbody tr')).toHaveCount(4, { timeout: 10_000 });

  expect(errors).toEqual([]);
});
