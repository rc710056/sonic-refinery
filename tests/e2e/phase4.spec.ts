import { expect, test } from '@playwright/test';
import { encodeTestWav16, generateSine, mixChannels } from '../signals.ts';

test('Phase 4: Auto-Refine builds tailored chain, re-analyzes deltas, and supports synchronized A/B playback', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });

  await page.goto('/');

  const sr = 44100;
  const mud = mixChannels(generateSine(sr, 3.0, 280, 0.55), generateSine(sr, 3.0, 1000, 0.14));
  const wavBytes = encodeTestWav16([mud, mud.map((v) => v * 0.45)], sr);

  await page.getByTestId('audio-file-input').setInputFiles({
    name: 'adaptive-test.wav',
    mimeType: 'audio/wav',
    buffer: Buffer.from(wavBytes),
  });

  await expect(page.getByTestId('quick-adaptive-btn')).toBeEnabled({ timeout: 15_000 });
  await page.getByTestId('quick-adaptive-btn').click();
  await expect(page.getByTestId('ab-refined')).toBeEnabled({ timeout: 15_000 });

  await page.getByTestId('console-tab-export').click();
  await expect(page.getByTestId('comparison-panel')).toBeVisible();
  await expect(page.getByTestId('adaptive-rationale')).toContainText('Profile:');
  await expect(page.getByTestId('comparison-panel')).toContainText('L/R Imbalance');
  await expect(page.getByTestId('comparison-panel')).toContainText('Low-Mid Buildup');

  await page.getByTestId('transport-play-pause').click();
  await page.waitForTimeout(200);
  await page.getByTestId('ab-original').click();
  await page.waitForTimeout(150);
  await page.getByTestId('ab-refined').click();
  await page.waitForTimeout(150);
  await page.getByTestId('transport-stop').click();

  expect(errors).toEqual([]);
});
