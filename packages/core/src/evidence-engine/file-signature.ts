import type { EvidenceType } from '@obscura/shared';
import type { FileSignatureInfo } from './types.js';

function startsWithBytes(data: Uint8Array, prefix: readonly number[], offset = 0): boolean {
  if (data.length < offset + prefix.length) return false;
  for (let i = 0; i < prefix.length; i += 1) {
    if (data[offset + i] !== prefix[i]) return false;
  }
  return true;
}

function asciiAt(data: Uint8Array, offset: number, length: number): string {
  if (data.length < offset + length) return '';
  let out = '';
  for (let i = 0; i < length; i += 1) {
    out += String.fromCharCode(data[offset + i]!);
  }
  return out;
}

function getExtension(filename: string | null): string | null {
  if (!filename) return null;
  const idx = filename.lastIndexOf('.');
  if (idx <= 0 || idx === filename.length - 1) return null;
  return filename.slice(idx + 1).toLowerCase();
}

function looksLikeUtf8Text(data: Uint8Array): boolean {
  if (data.length === 0) return true;
  const sampleLen = Math.min(data.length, 4096);
  let suspicious = 0;
  for (let i = 0; i < sampleLen; i += 1) {
    const b = data[i]!;
    if (b === 0) return false; // Null byte indicates binary
    if (b < 0x09 || (b > 0x0d && b < 0x20 && b !== 0x1b)) {
      suspicious += 1;
    }
  }
  return suspicious / sampleLen < 0.05;
}

function inferTextSubtype(
  data: Uint8Array,
  extension: string | null,
): { mime: string; signatureName: string; evidenceType: EvidenceType } {
  const sample = new TextDecoder('utf-8', { fatal: false }).decode(
    data.subarray(0, Math.min(data.length, 8192)),
  );
  const trimmed = sample.trimStart();

  if (extension === 'json' || trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      JSON.parse(new TextDecoder('utf-8', { fatal: false }).decode(data.subarray(0, Math.min(data.length, 262144))));
      return { mime: 'application/json', signatureName: 'JSON Structured Dataset', evidenceType: 'dataset' };
    } catch {
      if (extension === 'json') {
        return { mime: 'application/json', signatureName: 'JSON Text (Malformed)', evidenceType: 'dataset' };
      }
    }
  }

  if (
    extension === 'eml' ||
    (/^(From|Return-Path|Delivered-To|Received|Message-ID):/im.test(trimmed) &&
      /^Subject:/im.test(trimmed))
  ) {
    return { mime: 'message/rfc822', signatureName: 'RFC-5322 Email Message', evidenceType: 'email' };
  }

  if (extension === 'csv' || extension === 'tsv') {
    return { mime: 'text/csv', signatureName: 'Delimited Tabular Dataset (CSV/TSV)', evidenceType: 'dataset' };
  }

  if (extension === 'md' || extension === 'markdown') {
    return { mime: 'text/markdown', signatureName: 'Markdown Text Document', evidenceType: 'text' };
  }

  if (extension === 'log') {
    return { mime: 'text/plain', signatureName: 'Plain Text Log File', evidenceType: 'text' };
  }

  return { mime: 'text/plain', signatureName: 'Plain UTF-8 Text', evidenceType: 'text' };
}

function normalizeMime(mime: string | null): string | null {
  if (!mime) return null;
  return mime.split(';')[0]?.trim().toLowerCase() ?? null;
}

function isMimeCompatible(detected: string, declared: string | null): boolean {
  if (!declared || declared === 'application/octet-stream') return true;
  if (detected === declared) return true;
  if (detected === 'application/json' && declared === 'text/plain') return true;
  if (detected === 'text/csv' && (declared === 'text/plain' || declared === 'application/vnd.ms-excel')) {
    return true;
  }
  if (detected === 'message/rfc822' && declared === 'text/plain') return true;
  if (detected === 'text/markdown' && declared === 'text/plain') return true;
  if (detected === 'application/zip' && declared.startsWith('application/vnd.openxmlformats')) {
    return true;
  }
  return false;
}

export function identifyFileSignature(
  bytes: Uint8Array,
  filename: string | null,
  declaredMime: string | null,
): FileSignatureInfo {
  const extension = getExtension(filename);
  const normDeclared = normalizeMime(declaredMime);

  let detectedMime = 'application/octet-stream';
  let signatureName = 'Unknown Binary Stream';
  let suggestedEvidenceType: EvidenceType = 'document';
  let isTextLike = false;

  if (startsWithBytes(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    detectedMime = 'image/png';
    signatureName = 'PNG Image';
    suggestedEvidenceType = 'image';
  } else if (startsWithBytes(bytes, [0xff, 0xd8, 0xff])) {
    detectedMime = 'image/jpeg';
    signatureName = 'JPEG Image';
    suggestedEvidenceType = 'image';
  } else if (asciiAt(bytes, 0, 6) === 'GIF87a' || asciiAt(bytes, 0, 6) === 'GIF89a') {
    detectedMime = 'image/gif';
    signatureName = 'GIF Image';
    suggestedEvidenceType = 'image';
  } else if (asciiAt(bytes, 0, 4) === 'RIFF' && asciiAt(bytes, 8, 4) === 'WEBP') {
    detectedMime = 'image/webp';
    signatureName = 'WebP Image';
    suggestedEvidenceType = 'image';
  } else if (asciiAt(bytes, 0, 5) === '%PDF-') {
    detectedMime = 'application/pdf';
    signatureName = 'PDF Document';
    suggestedEvidenceType = 'document';
  } else if (startsWithBytes(bytes, [0x50, 0x4b, 0x03, 0x04])) {
    detectedMime = 'application/zip';
    signatureName = 'ZIP / OpenXML Archive';
    suggestedEvidenceType = 'document';
  } else if (asciiAt(bytes, 0, 3) === 'ID3' || startsWithBytes(bytes, [0xff, 0xfb])) {
    detectedMime = 'audio/mpeg';
    signatureName = 'MP3 Audio';
    suggestedEvidenceType = 'audio';
  } else if (asciiAt(bytes, 0, 4) === 'RIFF' && asciiAt(bytes, 8, 4) === 'WAVE') {
    detectedMime = 'audio/wav';
    signatureName = 'WAV Audio';
    suggestedEvidenceType = 'audio';
  } else if (asciiAt(bytes, 0, 4) === 'fLaC') {
    detectedMime = 'audio/flac';
    signatureName = 'FLAC Audio';
    suggestedEvidenceType = 'audio';
  } else if (asciiAt(bytes, 4, 4) === 'ftyp') {
    detectedMime = 'video/mp4';
    signatureName = 'MP4 / ISO-BMFF Media';
    suggestedEvidenceType = 'video';
  } else if (looksLikeUtf8Text(bytes)) {
    const textInfo = inferTextSubtype(bytes, extension);
    detectedMime = textInfo.mime;
    signatureName = textInfo.signatureName;
    suggestedEvidenceType = textInfo.evidenceType;
    isTextLike = true;
  }

  return {
    detectedMime,
    declaredMime: normDeclared,
    signatureName,
    extension,
    suggestedEvidenceType,
    mimeMismatch: !isMimeCompatible(detectedMime, normDeclared),
    isTextLike,
  };
}
