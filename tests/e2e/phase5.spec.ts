import { expect, test } from '@playwright/test';
import { encodeTestWav16, generateSine, mixChannels } from '../signals.ts';

test('Phase 5: Renders, verifies, downloads WAV (48kHz) and MP3 (320kbps), and re-imports exported MP3 cleanly', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });

  await page.goto('/');

  const sr = 44100;
  const sig = mixChannels(generateSine(sr, 2.0, 280, 0.5), generateSine(sr, 2.0, 1000, 0.2));
  const wavBytes = encodeTestWav16([sig, sig], sr);

  await page.getByTestId('audio-file-input').setInputFiles({
    name: 'export-source.wav',
    mimeType: 'audio/wav',
    buffer: Buffer.from(wavBytes),
  });

  await expect(page.getByTestId('quick-adaptive-btn')).toBeEnabled({ timeout: 15_000 });
  await page.getByTestId('quick-adaptive-btn').click();
  await expect(page.getByTestId('ab-refined')).toBeEnabled({ timeout: 15_000 });

  await page.getByTestId('console-tab-export').click();
  await page.getByTestId('export-format').selectOption('wav');
  await page.getByTestId('export-samplerate').selectOption('48000');
  await page.getByTestId('export-render-btn').click();

  const card = page.getByTestId('export-verified-card');
  await expect(card).toBeVisible({ timeout: 20_000 });
  await expect(card).toContainText('Verified Playable');
  await expect(card).toContainText('48000 Hz');
  await expect(card).toContainText('export-source-refined.wav');

  const downloadPromise = page.waitForEvent('download');
  await page.getByTestId('export-download-link').click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe('export-source-refined.wav');

  await page.getByTestId('export-format').selectOption('mp3');
  await page.getByTestId('export-mp3-kbps').selectOption('320');
  await page.getByTestId('export-render-btn').click();

  await expect(card).toContainText('export-source-refined.mp3', { timeout: 25_000 });
  await expect(card).toContainText('Verified Playable');

  await page.getByTestId('export-reimport-btn').click();
  await expect(page.getByTestId('track-metadata')).toContainText('export-source-refined.mp3', {
    timeout: 15_000,
  });
  await expect(page.getByTestId('track-metadata')).toContainText('MP3');

  expect(errors).toEqual([]);
});
