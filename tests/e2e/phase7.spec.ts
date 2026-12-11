import { expect, test } from '@playwright/test';
import { encodeTestWav16, generateSine, mixChannels } from '../signals.ts';

test('Phase 7: Clean Neutral Master, Side-by-Side Spectrum, Delta A-B-Δ listen, and 24-bit WAV export', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });

  await page.goto('/');

  const sr = 44100;
  const sig = mixChannels(
    mixChannels(generateSine(sr, 2.0, 90, 0.55), generateSine(sr, 2.0, 1000, 0.15)),
    generateSine(sr, 2.0, 7500, 0.3),
  );
  const wavBytes = encodeTestWav16([sig, sig], sr);

  await page.getByTestId('audio-file-input').setInputFiles({
    name: 'ai-demo-track.wav',
    mimeType: 'audio/wav',
    buffer: Buffer.from(wavBytes),
  });

  await expect(page.getByTestId('quick-clean-neutral-btn')).toBeEnabled({ timeout: 15_000 });
  await page.getByTestId('quick-clean-neutral-btn').click();
  await expect(page.getByTestId('ab-refined')).toBeEnabled({ timeout: 15_000 });

  await page.getByTestId('console-tab-export').click();
  await expect(page.getByTestId('side-by-side-cards')).toBeVisible();
  await expect(page.getByTestId('side-by-side-spectrum')).toBeVisible();

  const spectrumHasPixels = await page
    .locator('[data-testid="side-by-side-spectrum"] canvas')
    .evaluate((el: HTMLCanvasElement) => {
      const ctx = el.getContext('2d');
      if (!ctx || el.width === 0) return false;
      const data = ctx.getImageData(0, 0, el.width, el.height).data;
      let emerald = 0;
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 1] > 180 && data[i + 2] > 120) emerald++;
      }
      return emerald > 30;
    });
  expect(spectrumHasPixels).toBe(true);

  await page.getByTestId('transport-play-pause').click();
  await page.waitForTimeout(150);
  await page.getByTestId('ab-delta').click();
  await expect(page.getByTestId('ab-delta')).toHaveClass(/ab-btn--active-delta/);
  await page.waitForTimeout(150);
  await page.getByTestId('transport-stop').click();

  await page.getByTestId('export-format').selectOption('wav');
  await page.getByTestId('export-wav-depth').selectOption('24');
  await page.getByTestId('export-render-btn').click();
  await expect(page.getByTestId('export-verified-card')).toContainText('Verified Playable', {
    timeout: 20_000,
  });

  expect(errors).toEqual([]);
});
