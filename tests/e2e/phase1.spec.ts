import { expect, test } from '@playwright/test';
import { encodeTestWav16, generateSine } from '../signals.ts';

test('Phase 1: Imports real WAV, renders waveform, plays/pauses/stops, and rejects invalid files', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      errors.push(msg.text());
    }
  });

  await page.goto('/');

  // 1. Test invalid corrupted file rejection first
  await page.getByTestId('audio-file-input').setInputFiles({
    name: 'broken.wav',
    mimeType: 'audio/wav',
    buffer: Buffer.from('not-a-valid-wav-file'),
  });
  await expect(page.getByTestId('import-error')).toContainText('valid WAV header');

  // 2. Import real 1.5s stereo 44.1kHz WAV file
  const sr = 44100;
  const left = generateSine(sr, 1.5, 440, 0.6);
  const right = generateSine(sr, 1.5, 660, 0.4);
  const wavBytes = encodeTestWav16([left, right], sr);

  await page.getByTestId('audio-file-input').setInputFiles({
    name: 'studio-tone.wav',
    mimeType: 'audio/wav',
    buffer: Buffer.from(wavBytes),
  });

  await expect(page.getByTestId('track-metadata')).toContainText('studio-tone.wav');
  await expect(page.getByTestId('track-metadata')).toContainText('WAV');
  await expect(page.getByTestId('track-metadata')).toContainText('2 ch');
  await expect(page.getByTestId('track-metadata')).toContainText('00:01.50');

  // 3. Verify waveform canvas actually drew non-uniform pixels
  const canvas = page.getByTestId('waveform-canvas');
  await expect(canvas).toBeVisible();
  const hasWaveformPixels = await canvas.evaluate((el: HTMLCanvasElement) => {
    const ctx = el.getContext('2d');
    if (!ctx || el.width === 0 || el.height === 0) return false;
    const data = ctx.getImageData(0, 0, el.width, el.height).data;
    // Check that sky-blue waveform pixels (#38bdf8 -> r~56, g~189, b~248) appear
    let cyanPixels = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i] < 80 && data[i + 1] > 160 && data[i + 2] > 220) {
        cyanPixels++;
      }
    }
    return cyanPixels > 50;
  });
  expect(hasWaveformPixels).toBe(true);

  // 4. Test Play -> clock advances -> Pause -> Stop
  const playBtn = page.getByTestId('transport-play-pause');
  await playBtn.click();
  await expect(playBtn).toContainText('Pause');

  await page.waitForTimeout(350);
  const clockText = await page.getByTestId('transport-clock').innerText();
  expect(clockText).not.toContain('00:00.00 /');

  await playBtn.click();
  await expect(playBtn).toContainText('Play');

  await page.getByTestId('transport-stop').click();
  await expect(page.getByTestId('transport-clock')).toContainText('00:00.00');

  expect(errors).toEqual([]);
});
