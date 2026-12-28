import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { describe, expect, it } from 'vitest';
import {
  EvidenceProcessingPipeline,
  identifyFileSignature,
  IncrementalSha256,
  parseCsvRecords,
  sha256Hex,
} from './index.js';

function buildMinimalPng(width: number, height: number, authorText: string): Uint8Array {
  const sig = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const makeChunk = (type: string, data: Uint8Array) => {
    const out = new Uint8Array(12 + data.length);
    const view = new DataView(out.buffer);
    view.setUint32(0, data.length, false);
    for (let i = 0; i < 4; i += 1) out[4 + i] = type.charCodeAt(i);
    out.set(data, 8);
    return out;
  };
  const ihdr = new Uint8Array(13);
  const ihdrView = new DataView(ihdr.buffer);
  ihdrView.setUint32(0, width, false);
  ihdrView.setUint32(4, height, false);
  ihdr[8] = 8;
  ihdr[9] = 6;

  const textPayload = new TextEncoder().encode(`Author\0${authorText}`);
  const c1 = makeChunk('IHDR', ihdr);
  const c2 = makeChunk('tEXt', textPayload);
  const c3 = makeChunk('IEND', new Uint8Array(0));

  const full = new Uint8Array(sig.length + c1.length + c2.length + c3.length);
  let pos = 0;
  for (const part of [sig, c1, c2, c3]) {
    full.set(part, pos);
    pos += part.length;
  }
  return full;
}

describe('@obscura/core evidence-engine SHA-256', () => {
  it('matches official NIST FIPS 180-4 SHA-256 test vectors', () => {
    expect(sha256Hex(new Uint8Array(0))).toBe(
      'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    );
    expect(sha256Hex(new TextEncoder().encode('abc'))).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
    expect(
      sha256Hex(
        new TextEncoder().encode('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq'),
      ),
    ).toBe('248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1');
  });

  it('produces identical digests across arbitrary chunk boundaries compared to Node crypto', () => {
    const payload = crypto.randomBytes(150_000);
    const expected = crypto.createHash('sha256').update(payload).digest('hex');

    const incremental = new IncrementalSha256();
    const chunkSizes = [7, 63, 64, 65, 1024, 4096, 13337];
    let offset = 0;
    let idx = 0;
    while (offset < payload.length) {
      const size = chunkSizes[idx % chunkSizes.length]!;
      incremental.update(payload.subarray(offset, Math.min(payload.length, offset + size)));
      offset += size;
      idx += 1;
    }

    expect(incremental.digestHex()).toBe(expected);
  });
});

describe('@obscura/core evidence-engine signature & extractors', () => {
  it('detects magic bytes and flags MIME mismatch when declared MIME disagrees', () => {
    const png = buildMinimalPng(1280, 720, 'Port Camera 4');
    const sig = identifyFileSignature(png, 'disguised.txt', 'text/plain');
    expect(sig.detectedMime).toBe('image/png');
    expect(sig.suggestedEvidenceType).toBe('image');
    expect(sig.mimeMismatch).toBe(true);
  });

  it('parses RFC-4180 CSV with quoted commas and escaped quotes', () => {
    const csv = 'vessel,berth,notes,tonnage,verified\n"MV Meridian, II","Berth ""4""",Clear,4200,true\n';
    const parsed = parseCsvRecords(csv);
    expect(parsed.rows).toHaveLength(2);
    expect(parsed.rows[1]).toEqual(['MV Meridian, II', 'Berth "4"', 'Clear', '4200', 'true']);
  });

  it('extracts RFC-5322 email headers and observable indicators via pipeline', async () => {
    const eml = [
      'From: dispatch@meridian-port.example',
      'To: audit@harbor.example',
      'Subject: Berth 4 Delay Notice',
      'Date: Fri, 18 Dec 2026 08:14:00 +0000',
      '',
      'Vessel check logged from 198.51.100.42 at 2026-12-18T08:10:00Z.',
      'Reference manifest: https://manifests.example/case-44',
    ].join('\r\n');

    const pipeline = new EvidenceProcessingPipeline();
    const out = await pipeline.run({
      bytes: new TextEncoder().encode(eml),
      filename: 'notice.eml',
      declaredMime: 'message/rfc822',
    });

    expect(out.signature.detectedMime).toBe('message/rfc822');
    const textRes = out.results.find((r) => r.processorName === 'text-extractor');
    expect(textRes?.status).toBe('completed');
    expect(textRes?.metadata.emailHeaders).toMatchObject({
      from: 'dispatch@meridian-port.example',
      subject: 'Berth 4 Delay Notice',
    });
    expect(
      (textRes?.metadata.observableIndicators as { ipv4Addresses: string[] }).ipv4Addresses,
    ).toContain('198.51.100.42');
  });

  it('extracts PNG dimensions and tEXt metadata chunks', async () => {
    const png = buildMinimalPng(1920, 1080, 'Dock Sensor');
    const pipeline = new EvidenceProcessingPipeline();
    const out = await pipeline.run({
      bytes: png,
      filename: 'berth4.png',
      declaredMime: 'image/png',
    });
    const imgRes = out.results.find((r) => r.processorName === 'image-metadata');
    expect(imgRes?.status).toBe('completed');
    expect(imgRes?.metadata).toMatchObject({
      format: 'PNG',
      width: 1920,
      height: 1080,
      textChunks: { Author: 'Dock Sensor' },
    });
  });

  it('extracts PDF /Info metadata and FlateDecode text streams when inflate is provided', async () => {
    const streamBody = 'BT /F1 12 Tf (Manifest #8841 Cleared) Tj [(Port ) -10 (Authority)] TJ ET';
    const deflated = zlib.deflateSync(Buffer.from(streamBody, 'latin1'));
    const header = Buffer.from(
      '%PDF-1.7\n1 0 obj << /Type /Page >> endobj\n2 0 obj << /Title (Customs Summary) /Author (Port Office) >> endobj\n3 0 obj << /Filter /FlateDecode >> stream\n',
      'latin1',
    );
    const footer = Buffer.from('\nendstream\nendobj\n%%EOF', 'latin1');
    const pdfBytes = new Uint8Array(Buffer.concat([header, deflated, footer]));

    const pipeline = new EvidenceProcessingPipeline();
    const out = await pipeline.run({
      bytes: pdfBytes,
      filename: 'manifest.pdf',
      declaredMime: 'application/pdf',
      inflate: (buf) => new Uint8Array(zlib.inflateSync(buf)),
    });

    const pdfRes = out.results.find((r) => r.processorName === 'pdf-extractor');
    expect(pdfRes?.status).toBe('completed');
    expect(pdfRes?.metadata).toMatchObject({
      pdfVersion: '1.7',
      pageCount: 1,
      flateStreamsDecompressed: 1,
      info: { Title: 'Customs Summary', Author: 'Port Office' },
    });
    expect(pdfRes?.extractedText).toContain('Manifest #8841 Cleared');
    expect(pdfRes?.extractedText).toContain('Port Authority');
  });

  it('isolates individual processor failures without crashing the pipeline', async () => {
    const pipeline = new EvidenceProcessingPipeline();
    pipeline.registerProcessor({
      name: 'failing-custom-processor',
      supports: () => true,
      async process() {
        throw new Error('Simulated parser exception');
      },
    });

    const out = await pipeline.run({
      bytes: new TextEncoder().encode('plain observation text'),
      filename: 'note.txt',
      declaredMime: 'text/plain',
    });

    expect(out.overallStatus).toBe('completed');
    expect(out.processingError).toContain('failing-custom-processor');
    expect(out.results.find((r) => r.processorName === 'text-extractor')?.status).toBe('completed');
    expect(out.results.find((r) => r.processorName === 'failing-custom-processor')?.status).toBe(
      'failed',
    );
  });

  it('reads escaped characters in PDF text exactly once', async () => {
    const body = 'BT (C:\\\\new \\(draft\\) caf\\351) Tj ET';
    const pdf = `%PDF-1.4\n1 0 obj\n<< /Length ${body.length} >>\nstream\n${body}\nendstream\nendobj\n`;
    const out = await new EvidenceProcessingPipeline().run({
      bytes: new TextEncoder().encode(pdf),
      filename: 'a.pdf',
      declaredMime: 'application/pdf',
    });
    const text = out.results.find((r) => r.processorName === 'pdf-extractor')?.extractedText;
    expect(text).toBe('C:\\new (draft) café');
  });
});
