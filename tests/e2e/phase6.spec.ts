import { expect, test } from '@playwright/test';
import { encodeTestWav16, generateSilence, generateSine } from '../signals.ts';

test('Phase 6: Mono track, silent track, unified category tabs, and keyboard shortcuts work cleanly', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });

  await page.goto('/');

  const sr = 44100;
  const silentWav = encodeTestWav16([generateSilence(sr, 1.0)], sr);
  await page.getByTestId('audio-file-input').setInputFiles({
    name: 'digital-silence.wav',
    mimeType: 'audio/wav',
    buffer: Buffer.from(silentWav),
  });
  await expect(page.getByTestId('diagnostics-panel')).toContainText('digital silence', {
    timeout: 15_000,
  });

  const monoTone = generateSine(sr, 2.0, 440, 0.5);
  const monoWav = encodeTestWav16([monoTone], sr);
  await page.getByTestId('audio-file-input').setInputFiles({
    name: 'mono-tone.wav',
    mimeType: 'audio/wav',
    buffer: Buffer.from(monoWav),
  });

  await expect(page.getByTestId('console-tab-stereo')).toBeVisible({ timeout: 15_000 });
  await page.getByTestId('console-tab-stereo').click();
  await expect(page.getByTestId('metric-stereo-mono')).toBeVisible();

  await page.getByTestId('console-tab-eq').click();
  await expect(page.getByTestId('eq-spectrum-canvas')).toBeVisible();

  await page.getByTestId('console-tab-dynamics').click();
  await expect(page.getByTestId('comp-knee')).toBeVisible();

  await page.getByTestId('console-tab-master').click();
  await expect(page.getByTestId('musical-balance-panel')).toBeVisible();

  await page.keyboard.press('Space');
  await expect(page.getByTestId('transport-play-pause')).toContainText('Pause');
  await page.keyboard.press('Space');
  await expect(page.getByTestId('transport-play-pause')).toContainText('Play');

  await page.getByTestId('quick-adaptive-btn').click();
  await expect(page.getByTestId('ab-refined')).toBeEnabled({ timeout: 15_000 });
  await page.keyboard.press('c');
  await expect(page.getByTestId('ab-original')).toHaveClass(/ab-btn--active-orig/);
  await page.keyboard.press('c');
  await expect(page.getByTestId('ab-refined')).toHaveClass(/ab-btn--active-ref/);

  expect(errors).toEqual([]);
});
