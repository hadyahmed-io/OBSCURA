import type { EvidenceType } from '@obscura/shared';

export type InflateFn = (compressed: Uint8Array) => Uint8Array;

export interface FileSignatureInfo {
  detectedMime: string;
  declaredMime: string | null;
  signatureName: string;
  extension: string | null;
  suggestedEvidenceType: EvidenceType;
  mimeMismatch: boolean;
  isTextLike: boolean;
}

export interface EvidenceProcessorInput {
  readonly bytes: Uint8Array;
  readonly filename: string | null;
  readonly declaredMime: string | null;
  readonly signature: FileSignatureInfo;
  readonly inflate?: InflateFn;
}

export interface EvidenceProcessorResult {
  readonly processorName: string;
  readonly contentType: string;
  readonly status: 'completed' | 'failed' | 'skipped';
  readonly extractedText: string | null;
  readonly metadata: Record<string, unknown>;
  readonly errorMessage: string | null;
  readonly durationMs: number;
}

export interface EvidenceProcessor {
  readonly name: string;
  supports(input: EvidenceProcessorInput): boolean;
  process(input: EvidenceProcessorInput): Promise<Omit<EvidenceProcessorResult, 'processorName' | 'durationMs'>>;
}

export interface EvidencePipelineOutput {
  readonly signature: FileSignatureInfo;
  readonly sha256Hash: string;
  readonly overallStatus: 'completed' | 'failed';
  readonly processingError: string | null;
  readonly results: EvidenceProcessorResult[];
}
