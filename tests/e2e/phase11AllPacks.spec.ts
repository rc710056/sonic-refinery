import { expect, test } from '@playwright/test';
import { encodeTestWav16, generateSilence, generateSine, generateWhiteNoise, mixChannels } from '../signals.ts';

function concatParts(...parts: Float32Array[]): Float32Array {
  const len = parts.reduce((a, p) => a + p.length, 0);
  const out = new Float32Array(len);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
}

test('Phase 11: Full creator workflow (Essentia telemetry, 4-Stem Mix, Reference Match, Trim/Fade, Streaming Check, 128k Codec Audition & ID3 MP3 Export)', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });

  await page.goto('/');

  // Build 4.5s AI-style signal with 0.6s silence head/tail + 80 Hz bass + 880 Hz vocal + rhythm clicks
  const sr = 44100;
  const body = mixChannels(
    generateSine(sr, 3.3, 80, 0.3),
    mixChannels(generateSine(sr, 3.3, 880, 0.25), generateWhiteNoise(sr, 3.3, 0.05, 42)),
  );
  for (let b = 0; b < 6; b++) {
    const idx = Math.round(b * 0.5 * sr);
    for (let k = 0; k < 250 && idx + k < body.length; k++) {
      body[idx + k] += 0.35 * Math.exp(-k / 60);
    }
  }
  const fullSig = concatParts(generateSilence(sr, 0.6), body, generateSilence(sr, 0.6));
  const wavBytes = encodeTestWav16([fullSig, fullSig], sr);

  await page.getByTestId('audio-file-input').setInputFiles({
    name: 'suno-creator-song.wav',
    mimeType: 'audio/wav',
    buffer: Buffer.from(wavBytes),
  });

  // 1. Verify Essentia Musical Telemetry populates inside real browser Worker
  const telemetry = page.getByTestId('musical-telemetry-strip');
  await expect(telemetry).toBeVisible({ timeout: 15_000 });
  await expect(telemetry).toContainText('Key:', { timeout: 25_000 });
  await expect(telemetry).toContainText('EBU R128 LRA:');

  // 2. Tab 5: AI Stems & Mix (Instant Offline HPSS)
  await page.getByTestId('console-tab-stems').click();
  await page.getByTestId('run-hpss-stems-btn').click();
  await expect(page.getByTestId('stem-faders-panel')).toBeVisible({ timeout: 25_000 });
  await expect(page.getByTestId('stem-mix-enabled-toggle')).toBeChecked();

  // 3. Tab 6: Pre-Publish & Reference
  await page.getByTestId('console-tab-prepublish').click();

  // Upload balanced reference WAV
  const refBody = mixChannels(generateSine(sr, 3.0, 120, 0.22), generateWhiteNoise(sr, 3.0, 0.08, 7));
  const refWav = encodeTestWav16([refBody, refBody], sr);
  await page.getByTestId('reference-file-input').setInputFiles({
    name: 'commercial-reference.wav',
    mimeType: 'audio/wav',
    buffer: Buffer.from(refWav),
  });
  await expect(page.getByTestId('reference-match-score')).toBeVisible({ timeout: 15_000 });
  await page.getByTestId('apply-reference-match-btn').click();

  // Auto-trim silence & verify Trim Start moved > 0
  await page.getByTestId('auto-trim-btn').click();
  await expect(page.getByTestId('trim-fade-enabled-toggle')).toBeChecked();
  const trimStartVal = await page.getByTestId('trim-start-input').inputValue();
  expect(Number(trimStartVal)).toBeGreaterThan(0.3);

  // Align streaming level for Spotify -14 LUFS
  await expect(page.getByTestId('streaming-card-spotify')).toBeVisible();
  await page.getByTestId('align-platform-spotify').click();

  // 4. Tab 7: Export, 128k Offline Codec Audition & ID3 Tags
  await page.getByTestId('console-tab-export').click();
  await page.getByTestId('toggle-release-tags-btn').click();
  await page.getByTestId('meta-artist-input').fill('Sonic Creator');

  // Offline 128k MP3 lossy codec audition
  await page.getByTestId('audition-mp3-codec-btn').click();
  await expect(page.getByTestId('codec-audition-card')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('codec-audition-card')).toContainText('128 kbps MP3');

  // Render & verify MP3 export with Trim + Stem Routing + ID3 Metadata
  await page.getByTestId('export-format').selectOption('mp3');
  await page.getByTestId('export-render-btn').click();
  const verifiedCard = page.getByTestId('export-verified-card');
  await expect(verifiedCard).toBeVisible({ timeout: 25_000 });
  await expect(verifiedCard).toContainText('Verified Playable');
  await expect(page.getByTestId('export-actual-size')).toBeVisible();

  // Batch Cohesion panel present and accepts multiple tracks
  await expect(page.getByTestId('batch-cohesion-panel')).toBeVisible();
  await page.getByTestId('batch-files-input').setInputFiles([
    { name: 'ep-track-1.wav', mimeType: 'audio/wav', buffer: Buffer.from(refWav) },
    { name: 'ep-track-2.wav', mimeType: 'audio/wav', buffer: Buffer.from(wavBytes) },
  ]);
  await expect(page.getByTestId('render-batch-btn')).toBeVisible({ timeout: 20_000 });
  await page.getByTestId('render-batch-btn').click();
  await expect(page.getByTestId('batch-cohesion-panel')).toContainText('Batch cohesion render complete.', {
    timeout: 30_000,
  });

  expect(errors).toEqual([]);
});
