import type { EvidenceProcessor, EvidenceProcessorInput } from './types.js';

const EXIF_TAG_NAMES: Record<number, string> = {
  0x010f: 'cameraMake',
  0x0110: 'cameraModel',
  0x0112: 'orientation',
  0x0131: 'software',
  0x0132: 'modifiedAt',
  0x013b: 'artist',
  0x8298: 'copyright',
  0x8769: 'exifIfdPointer',
  0x8825: 'gpsIfdPointer',
  0x9003: 'dateTimeOriginal',
  0x9004: 'dateTimeDigitized',
};

function readAscii(view: DataView, start: number, length: number): string {
  let out = '';
  const end = Math.min(view.byteLength, start + length);
  for (let i = start; i < end; i += 1) {
    const ch = view.getUint8(i);
    if (ch === 0) break;
    if (ch >= 0x20 && ch <= 0x7e) {
      out += String.fromCharCode(ch);
    }
  }
  return out.trim();
}

function parsePngMetadata(bytes: Uint8Array): Record<string, unknown> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const meta: Record<string, unknown> = { format: 'PNG' };
  const textChunks: Record<string, string> = {};

  let offset = 8;
  while (offset + 12 <= bytes.length) {
    const chunkLen = view.getUint32(offset, false);
    const chunkType = readAscii(view, offset + 4, 4);
    const dataStart = offset + 8;
    const dataEnd = dataStart + chunkLen;
    if (dataEnd + 4 > bytes.length) break;

    if (chunkType === 'IHDR' && chunkLen >= 13) {
      meta.width = view.getUint32(dataStart, false);
      meta.height = view.getUint32(dataStart + 4, false);
      meta.bitDepth = view.getUint8(dataStart + 8);
      meta.colorType = view.getUint8(dataStart + 9);
    } else if (chunkType === 'tEXt' && chunkLen > 0 && chunkLen < 4096) {
      let sep = -1;
      for (let i = dataStart; i < dataEnd; i += 1) {
        if (bytes[i] === 0) {
          sep = i;
          break;
        }
      }
      if (sep > dataStart) {
        const key = readAscii(view, dataStart, sep - dataStart);
        const val = readAscii(view, sep + 1, dataEnd - sep - 1);
        if (key && val) textChunks[key] = val;
      }
    } else if (chunkType === 'IEND') {
      break;
    }

    offset = dataEnd + 4;
  }

  if (Object.keys(textChunks).length > 0) {
    meta.textChunks = textChunks;
  }
  return meta;
}

function parseTiffIfd(
  view: DataView,
  tiffStart: number,
  ifdOffset: number,
  littleEndian: boolean,
  out: Record<string, unknown>,
): { exifIfdOffset?: number; hasGpsIfd?: boolean } {
  const start = tiffStart + ifdOffset;
  if (start + 2 > view.byteLength) return {};
  const count = view.getUint16(start, littleEndian);
  const pointers: { exifIfdOffset?: number; hasGpsIfd?: boolean } = {};

  for (let i = 0; i < count; i += 1) {
    const entry = start + 2 + i * 12;
    if (entry + 12 > view.byteLength) break;
    const tag = view.getUint16(entry, littleEndian);
    const type = view.getUint16(entry + 2, littleEndian);
    const numValues = view.getUint32(entry + 4, littleEndian);
    const tagName = EXIF_TAG_NAMES[tag];
    if (!tagName) continue;

    if (tag === 0x8769 && type === 4) {
      pointers.exifIfdOffset = view.getUint32(entry + 8, littleEndian);
    } else if (tag === 0x8825) {
      pointers.hasGpsIfd = true;
    } else if (type === 2 && numValues > 0 && numValues < 512) {
      const valueOffset = numValues <= 4 ? entry + 8 : tiffStart + view.getUint32(entry + 8, littleEndian);
      if (valueOffset + numValues <= view.byteLength) {
        const text = readAscii(view, valueOffset, numValues);
        if (text) out[tagName] = text;
      }
    } else if (type === 3 && numValues === 1) {
      out[tagName] = view.getUint16(entry + 8, littleEndian);
    }
  }

  return pointers;
}

function parseJpegMetadata(bytes: Uint8Array): Record<string, unknown> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const meta: Record<string, unknown> = { format: 'JPEG' };
  const exif: Record<string, unknown> = {};

  let offset = 2;
  while (offset + 4 <= bytes.length) {
    if (bytes[offset] !== 0xff) break;
    const marker = bytes[offset + 1]!;
    offset += 2;
    if (marker === 0xd9 || marker === 0xda) break; // EOI or SOS
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) continue;

    if (offset + 2 > bytes.length) break;
    const segLen = view.getUint16(offset, false);
    if (segLen < 2 || offset + segLen > bytes.length) break;

    // SOF0 / SOF1 / SOF2 frame dimensions
    if ((marker === 0xc0 || marker === 0xc1 || marker === 0xc2) && segLen >= 9) {
      meta.precisionBits = view.getUint8(offset + 2);
      meta.height = view.getUint16(offset + 3, false);
      meta.width = view.getUint16(offset + 5, false);
    }

    // APP1 EXIF header
    if (marker === 0xe1 && segLen > 14 && readAscii(view, offset + 2, 4) === 'Exif') {
      const tiffStart = offset + 8;
      const byteOrder = readAscii(view, tiffStart, 2);
      const littleEndian = byteOrder === 'II';
      if (byteOrder === 'II' || byteOrder === 'MM') {
        const firstIfdOffset = view.getUint32(tiffStart + 4, littleEndian);
        const ptrs = parseTiffIfd(view, tiffStart, firstIfdOffset, littleEndian, exif);
        if (ptrs.exifIfdOffset !== undefined) {
          parseTiffIfd(view, tiffStart, ptrs.exifIfdOffset, littleEndian, exif);
        }
        if (ptrs.hasGpsIfd) {
          exif.hasGpsTag = true;
        }
      }
    }

    offset += segLen;
  }

  if (Object.keys(exif).length > 0) {
    meta.exif = exif;
  }
  return meta;
}

function parseGifMetadata(bytes: Uint8Array): Record<string, unknown> {
  if (bytes.length < 10) return { format: 'GIF' };
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return {
    format: 'GIF',
    version: readAscii(view, 0, 6),
    width: view.getUint16(6, true),
    height: view.getUint16(8, true),
  };
}

function parseWebpMetadata(bytes: Uint8Array): Record<string, unknown> {
  if (bytes.length < 30) return { format: 'WebP' };
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const chunk = readAscii(view, 12, 4);
  if (chunk === 'VP8X' && bytes.length >= 30) {
    const width = 1 + (bytes[24]! | (bytes[25]! << 8) | (bytes[26]! << 16));
    const height = 1 + (bytes[27]! | (bytes[28]! << 8) | (bytes[29]! << 16));
    return { format: 'WebP', variant: 'VP8X', width, height };
  }
  return { format: 'WebP', variant: chunk || 'unknown' };
}

export const imageMetadataProcessor: EvidenceProcessor = {
  name: 'image-metadata',

  supports(input: EvidenceProcessorInput): boolean {
    return input.signature.detectedMime.startsWith('image/');
  },

  async process(input: EvidenceProcessorInput) {
    let metadata: Record<string, unknown>;
    switch (input.signature.detectedMime) {
      case 'image/png':
        metadata = parsePngMetadata(input.bytes);
        break;
      case 'image/jpeg':
        metadata = parseJpegMetadata(input.bytes);
        break;
      case 'image/gif':
        metadata = parseGifMetadata(input.bytes);
        break;
      case 'image/webp':
        metadata = parseWebpMetadata(input.bytes);
        break;
      default:
        metadata = { format: input.signature.detectedMime };
    }

    const summaryParts: string[] = [];
    if (metadata.format) summaryParts.push(`Format: ${String(metadata.format)}`);
    if (metadata.width && metadata.height) {
      summaryParts.push(`Dimensions: ${String(metadata.width)}x${String(metadata.height)}px`);
    }
    if (metadata.exif && typeof metadata.exif === 'object') {
      for (const [k, v] of Object.entries(metadata.exif as Record<string, unknown>)) {
        summaryParts.push(`EXIF ${k}: ${String(v)}`);
      }
    }

    return {
      contentType: 'application/vnd.obscura.image-metadata+json',
      status: 'completed',
      extractedText: summaryParts.length > 0 ? summaryParts.join('\n') : null,
      metadata,
      errorMessage: null,
    };
  },
};
