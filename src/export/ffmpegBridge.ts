import { FFmpeg } from '@ffmpeg/ffmpeg';
import { toBlobURL } from '@ffmpeg/util';
import type { ReleaseMetadata } from './id3Metadata.ts';

/**
 * Lazy-loaded @ffmpeg/ffmpeg WASM bridge for FLAC lossless and M4A (AAC) distribution encoding.
 * Loads @ffmpeg/core dynamically only when FLAC / M4A / AAC codec preview is requested
 * so core app boot, WAV, and MP3 remain instantaneous and offline-safe.
 */

const CORE_CDN_BASES = [
  'https://unpkg.com/@ffmpeg/core@0.12.10/dist/esm',
  'https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.10/dist/esm',
];

let ffmpegInstance: FFmpeg | null = null;
let loadPromise: Promise<FFmpeg> | null = null;

export function isFfmpegLoaded(): boolean {
  return ffmpegInstance !== null && ffmpegInstance.loaded;
}

export async function ensureFfmpegLoaded(
  onProgress?: (stage: string, pct: number) => void,
): Promise<FFmpeg> {
  if (ffmpegInstance && ffmpegInstance.loaded) {
    return ffmpegInstance;
  }
  if (loadPromise) {
    return loadPromise;
  }

  loadPromise = (async () => {
    const ffmpeg = new FFmpeg();
    let lastError: unknown = null;

    for (let i = 0; i < CORE_CDN_BASES.length; i++) {
      const base = CORE_CDN_BASES[i];
      try {
        onProgress?.('Fetching FFmpeg audio WASM core (~31 MB, one-time)', 15);
        const coreURL = await toBlobURL(`${base}/ffmpeg-core.js`, 'text/javascript');
        onProgress?.('Fetching FFmpeg binary module', 35);
        const wasmURL = await toBlobURL(`${base}/ffmpeg-core.wasm`, 'application/wasm');
        onProgress?.('Initializing FFmpeg WASM', 50);
        await ffmpeg.load({ coreURL, wasmURL });
        ffmpegInstance = ffmpeg;
        return ffmpeg;
      } catch (err) {
        lastError = err;
      }
    }

    loadPromise = null;
    throw new Error(
      `Unable to load @ffmpeg/core WASM for FLAC/M4A encoding (offline or CDN blocked). Use WAV or MP3 offline, or retry with internet access. Detail: ${
        lastError instanceof Error ? lastError.message : String(lastError)
      }`,
    );
  })();

  return loadPromise;
}

function buildMetadataArgs(meta?: ReleaseMetadata): string[] {
  if (!meta) return [];
  const args: string[] = [];
  if (meta.title.trim()) args.push('-metadata', `title=${meta.title.trim()}`);
  if (meta.artist.trim()) args.push('-metadata', `artist=${meta.artist.trim()}`);
  if (meta.album.trim()) args.push('-metadata', `album=${meta.album.trim()}`);
  if (meta.year.trim()) args.push('-metadata', `date=${meta.year.trim()}`);
  if (meta.genre.trim()) args.push('-metadata', `genre=${meta.genre.trim()}`);
  if (meta.bpm.trim()) args.push('-metadata', `TBPM=${meta.bpm.trim()}`);
  if (meta.comment.trim()) args.push('-metadata', `comment=${meta.comment.trim()}`);
  return args;
}

export async function transcodeWavWithFfmpeg(
  wavBytes: Uint8Array,
  target: 'flac' | 'm4a',
  options: { aacKbps?: 128 | 192 | 256 | 320; wavBitDepth?: 16 | 24 },
  metadata?: ReleaseMetadata,
  onProgress?: (stage: string, pct: number) => void,
): Promise<Uint8Array> {
  const ffmpeg = await ensureFfmpegLoaded(onProgress);

  const inName = `in_${Date.now()}.wav`;
  const outName = `out_${Date.now()}.${target}`;

  const progressHandler = ({ progress }: { progress: number }) => {
    const pct = Math.max(0, Math.min(100, Math.round(progress * 100)));
    onProgress?.(`Encoding ${target.toUpperCase()}`, 55 + Math.round(pct * 0.35));
  };

  ffmpeg.on('progress', progressHandler);
  try {
    await ffmpeg.writeFile(inName, new Uint8Array(wavBytes));

    const metaArgs = buildMetadataArgs(metadata);
    const args =
      target === 'flac'
        ? [
            '-i',
            inName,
            '-c:a',
            'flac',
            '-compression_level',
            '5',
            '-sample_fmt',
            options.wavBitDepth === 16 ? 's16' : 's32',
            ...metaArgs,
            outName,
          ]
        : [
            '-i',
            inName,
            '-c:a',
            'aac',
            '-b:a',
            `${options.aacKbps ?? 256}k`,
            '-movflags',
            '+faststart',
            ...metaArgs,
            outName,
          ];

    onProgress?.(`Encoding ${target.toUpperCase()}`, 55);
    const code = await ffmpeg.exec(args);
    if (code !== 0) {
      throw new Error(`FFmpeg exited with status ${code} while encoding ${target.toUpperCase()}.`);
    }

    const outData = await ffmpeg.readFile(outName);
    if (typeof outData === 'string') {
      throw new Error('Unexpected text output from FFmpeg file read.');
    }
    return new Uint8Array(outData);
  } finally {
    ffmpeg.off('progress', progressHandler);
    await ffmpeg.deleteFile(inName).catch(() => undefined);
    await ffmpeg.deleteFile(outName).catch(() => undefined);
  }
}
