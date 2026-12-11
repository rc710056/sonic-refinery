import { ID3Writer } from 'browser-id3-writer';
import { parseBlob } from 'music-metadata';

export interface ReleaseMetadata {
  title: string;
  artist: string;
  album: string;
  year: string;
  genre: string;
  bpm: string;
  key: string;
  comment: string;
  coverArtBytes: Uint8Array | null;
  coverArtMime: string | null;
  coverArtPreviewUrl: string | null;
}

export function createEmptyReleaseMetadata(defaultTitle = ''): ReleaseMetadata {
  const cleanTitle = defaultTitle.replace(/\.[^.]+$/, '');
  return {
    title: cleanTitle,
    artist: '',
    album: '',
    year: String(new Date().getFullYear()),
    genre: '',
    bpm: '',
    key: '',
    comment: 'Refined with Sonic Refinery',
    coverArtBytes: null,
    coverArtMime: null,
    coverArtPreviewUrl: null,
  };
}

/**
 * Parse embedded ID3 / Vorbis / FLAC / M4A tags on track import completely client-side.
 * Never throws on malformed/missing tags — falls back to filename-derived title.
 */
export async function extractImportedMetadata(file: File): Promise<Partial<ReleaseMetadata>> {
  try {
    const parsed = await parseBlob(file, { skipPostHeaders: false });
    const common = parsed.common;
    const picture = common.picture?.[0];

    let coverArtBytes: Uint8Array | null = null;
    let coverArtMime: string | null = null;
    let coverArtPreviewUrl: string | null = null;

    if (picture && picture.data && picture.data.byteLength > 0) {
      coverArtBytes = new Uint8Array(picture.data);
      coverArtMime = picture.format || 'image/jpeg';
      if (typeof URL !== 'undefined' && typeof Blob !== 'undefined') {
        const ab = new ArrayBuffer(coverArtBytes.byteLength);
        new Uint8Array(ab).set(coverArtBytes);
        coverArtPreviewUrl = URL.createObjectURL(new Blob([ab], { type: coverArtMime }));
      }
    }

    return {
      title: common.title || file.name.replace(/\.[^.]+$/, ''),
      artist: common.artist || common.albumArtist || '',
      album: common.album || '',
      year: common.year ? String(common.year) : String(new Date().getFullYear()),
      genre: common.genres?.[0] || '',
      bpm: common.bpm ? String(Math.round(common.bpm)) : '',
      key: common.key || '',
      coverArtBytes,
      coverArtMime,
      coverArtPreviewUrl,
    };
  } catch {
    return {
      title: file.name.replace(/\.[^.]+$/, ''),
    };
  }
}

function hasAnyReleaseTag(meta: ReleaseMetadata): boolean {
  return Boolean(
    meta.title.trim() ||
      meta.artist.trim() ||
      meta.album.trim() ||
      meta.year.trim() ||
      meta.genre.trim() ||
      meta.bpm.trim() ||
      meta.key.trim() ||
      meta.comment.trim() ||
      meta.coverArtBytes,
  );
}

/**
 * Write ID3v2.3 frames (title, artist, album, year, genre, BPM, key, cover art)
 * directly into an MP3 byte buffer using browser-id3-writer.
 */
export function writeMp3Id3Tags(mp3Bytes: Uint8Array, meta: ReleaseMetadata): Uint8Array {
  if (!hasAnyReleaseTag(meta)) {
    return mp3Bytes;
  }

  const copyBuf = new ArrayBuffer(mp3Bytes.byteLength);
  new Uint8Array(copyBuf).set(mp3Bytes);
  const writer = new ID3Writer(copyBuf);

  if (meta.title.trim()) writer.setFrame('TIT2', meta.title.trim());
  if (meta.artist.trim()) writer.setFrame('TPE1', [meta.artist.trim()]);
  if (meta.album.trim()) writer.setFrame('TALB', meta.album.trim());
  const yearNum = Number(meta.year.trim());
  if (Number.isFinite(yearNum) && yearNum > 1900 && yearNum < 2200) {
    writer.setFrame('TYER', Math.round(yearNum));
  }
  if (meta.genre.trim()) writer.setFrame('TCON', [meta.genre.trim()]);
  const bpmNum = Number(meta.bpm.trim());
  if (Number.isFinite(bpmNum) && bpmNum >= 20 && bpmNum <= 350) {
    writer.setFrame('TBPM', Math.round(bpmNum));
  }
  if (meta.key.trim()) {
    writer.setFrame('TKEY', meta.key.trim().slice(0, 12));
  }
  if (meta.comment.trim()) {
    writer.setFrame('TXXX', {
      description: 'SonicRefinery',
      value: meta.comment.trim(),
    });
  }
  if (meta.coverArtBytes && meta.coverArtBytes.byteLength > 0) {
    const artBuf = new ArrayBuffer(meta.coverArtBytes.byteLength);
    new Uint8Array(artBuf).set(meta.coverArtBytes);
    writer.setFrame('APIC', {
      // 3 = Cover (front) per ID3v2.3 APIC specification
      type: 3,
      data: artBuf,
      description: 'Cover',
    });
  }

  const taggedBuffer = writer.addTag();
  return new Uint8Array(taggedBuffer);
}
