import { identifyFileSignature } from './file-signature.js';
import { imageMetadataProcessor } from './image-metadata.js';
import { pdfExtractorProcessor } from './pdf-extractor.js';
import { sha256Hex } from './sha256.js';
import { structuredDataProcessor } from './structured-data.js';
import { textExtractorProcessor } from './text-extractor.js';
import type {
  EvidencePipelineOutput,
  EvidenceProcessor,
  EvidenceProcessorInput,
  EvidenceProcessorResult,
  InflateFn,
} from './types.js';

export const fileSignatureProcessor: EvidenceProcessor = {
  name: 'file-signature',
  supports(): boolean {
    return true;
  },
  async process(input: EvidenceProcessorInput) {
    return {
      contentType: 'application/vnd.obscura.file-signature+json',
      status: 'completed',
      extractedText: null,
      metadata: {
        detectedMime: input.signature.detectedMime,
        declaredMime: input.signature.declaredMime,
        signatureName: input.signature.signatureName,
        extension: input.signature.extension,
        suggestedEvidenceType: input.signature.suggestedEvidenceType,
        mimeMismatch: input.signature.mimeMismatch,
        byteLength: input.bytes.byteLength,
      },
      errorMessage: null,
    };
  },
};

export class EvidenceProcessingPipeline {
  private readonly processors: EvidenceProcessor[];

  constructor(processors?: EvidenceProcessor[]) {
    this.processors = processors ?? [
      fileSignatureProcessor,
      textExtractorProcessor,
      structuredDataProcessor,
      imageMetadataProcessor,
      pdfExtractorProcessor,
    ];
  }

  registerProcessor(processor: EvidenceProcessor): void {
    this.processors.push(processor);
  }

  listProcessorNames(): string[] {
    return this.processors.map((p) => p.name);
  }

  async run(params: {
    bytes: Uint8Array;
    filename: string | null;
    declaredMime: string | null;
    precomputedSha256?: string;
    inflate?: InflateFn;
  }): Promise<EvidencePipelineOutput> {
    const signature = identifyFileSignature(params.bytes, params.filename, params.declaredMime);
    const sha256 = params.precomputedSha256 ?? sha256Hex(params.bytes);

    const input: EvidenceProcessorInput = {
      bytes: params.bytes,
      filename: params.filename,
      declaredMime: params.declaredMime,
      signature,
      inflate: params.inflate,
    };

    const results: EvidenceProcessorResult[] = [];
    const errors: string[] = [];

    for (const processor of this.processors) {
      if (!processor.supports(input)) {
        continue;
      }

      const start = performance.now();
      try {
        const res = await processor.process(input);
        const durationMs = Math.max(0, Math.round(performance.now() - start));
        results.push({
          processorName: processor.name,
          ...res,
          durationMs,
        });
        if (res.status === 'failed' && res.errorMessage) {
          errors.push(`${processor.name}: ${res.errorMessage}`);
        }
      } catch (err) {
        const durationMs = Math.max(0, Math.round(performance.now() - start));
        const message = err instanceof Error ? err.message : 'Unexpected processor failure.';
        errors.push(`${processor.name}: ${message}`);
        results.push({
          processorName: processor.name,
          contentType: 'application/octet-stream',
          status: 'failed',
          extractedText: null,
          metadata: {},
          errorMessage: message,
          durationMs,
        });
      }
    }

    const allFailed =
      results.length > 0 && results.every((result) => result.status === 'failed');

    return {
      signature,
      sha256Hash: sha256,
      overallStatus: allFailed ? 'failed' : 'completed',
      processingError: errors.length > 0 ? errors.join('; ') : null,
      results,
    };
  }
}
