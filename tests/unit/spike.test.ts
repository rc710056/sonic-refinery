import { describe, expect, it } from 'vitest';
import { Mp3Encoder } from '@breezystack/lamejs';

describe('Phase 0 compatibility spike', () => {
  it('encodes synthetic 440Hz sine PCM to non-empty MP3 frames via @breezystack/lamejs', () => {
    const sampleRate = 44100;
    const length = 4410; // 100ms
    const pcm16 = new Int16Array(length);
    for (let i = 0; i < length; i++) {
      pcm16[i] = Math.round(Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 16000);
    }

    const encoder = new Mp3Encoder(1, sampleRate, 128);
    const chunk = encoder.encodeBuffer(pcm16);
    const tail = encoder.flush();

    expect(chunk.length + tail.length).toBeGreaterThan(500);
  });
});
