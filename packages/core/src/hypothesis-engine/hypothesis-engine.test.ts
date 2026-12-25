import { describe, expect, it } from 'vitest';
import {
  buildHypothesisComparisonMatrix,
  buildHypothesisRevisionEntry,
  evaluateHypothesisStructure,
  type HypothesisEvaluationInput,
} from './index.js';

describe('@obscura/core hypothesis-engine', () => {
  it('evaluates structural balance and epistemic hygiene warnings without fabricating probability scores', () => {
    const h: HypothesisEvaluationInput = {
      id: 'h1',
      title: 'Unauthorized Nighttime Transshipment',
      description: 'Cargo transferred while transponder was disabled.',
      status: 'supported',
      epistemicCategory: 'hypothesis',
      assumptions: ['Dock CCTV gap was intentional'],
      unresolvedQuestions: ['Who authorized crane operator overtime?'],
      relatedEntityIds: ['e1'],
      relatedEventIds: ['ev1'],
      evidenceLinks: [
        {
          evidenceId: 'ev-doc-1',
          title: 'Manifest Export',
          evidenceType: 'dataset',
          originalFilename: 'manifest.csv',
          stance: 'supports',
          notes: 'Weight discrepancy matches transfer.',
        },
        {
          evidenceId: 'ev-doc-2',
          title: 'Harbor Patrol Log',
          evidenceType: 'text',
          originalFilename: null,
          stance: 'contradicts',
          notes: 'Patrol boat logged berth empty at 02:00 UTC.',
        },
      ],
      investigatorAssessment: '',
    };

    const diag = evaluateHypothesisStructure(h, 1);
    expect(diag.balance).toBe('contested');
    expect(diag.supportingCount).toBe(1);
    expect(diag.contradictingCount).toBe(1);

    const codes = new Set(diag.warnings.map((w) => w.code));
    expect(codes.has('supported_with_contradictions')).toBe(true);
    expect(codes.has('contradictions_unaddressed')).toBe(true);
    expect(codes.has('unverified_assumptions')).toBe(true);
    expect(codes.has('open_questions')).toBe(true);
    expect(codes.has('single_hypothesis_bias')).toBe(true);
  });

  it('builds a deterministic ACH comparison matrix prioritizing diagnostic evidence first', () => {
    const h1: HypothesisEvaluationInput = {
      id: 'h1',
      title: 'H1: Deliberate Transshipment',
      description: 'Intentional diversion',
      status: 'under_review',
      epistemicCategory: 'hypothesis',
      assumptions: [],
      unresolvedQuestions: [],
      relatedEntityIds: [],
      relatedEventIds: [],
      investigatorAssessment: 'Evaluating patrol contradiction.',
      evidenceLinks: [
        {
          evidenceId: 'ev-shared',
          title: 'Berth 4 Arrival Log',
          evidenceType: 'text',
          originalFilename: null,
          stance: 'supports',
          notes: 'Confirms vessel docked at Berth 4.',
        },
        {
          evidenceId: 'ev-diagnostic',
          title: 'Zurich Flight Manifest',
          evidenceType: 'document',
          originalFilename: 'flight.pdf',
          stance: 'contradicts',
          notes: 'Places director outside country during dock window.',
        },
      ],
    };

    const h2: HypothesisEvaluationInput = {
      id: 'h2',
      title: 'H2: Clerical Customs Filing Error',
      description: 'Misdated paperwork without physical diversion',
      status: 'under_review',
      epistemicCategory: 'hypothesis',
      assumptions: [],
      unresolvedQuestions: [],
      relatedEntityIds: [],
      relatedEventIds: [],
      investigatorAssessment: 'Consistent with Zurich flight manifest.',
      evidenceLinks: [
        {
          evidenceId: 'ev-shared',
          title: 'Berth 4 Arrival Log',
          evidenceType: 'text',
          originalFilename: null,
          stance: 'supports',
          notes: 'Also consistent with routine docking.',
        },
        {
          evidenceId: 'ev-diagnostic',
          title: 'Zurich Flight Manifest',
          evidenceType: 'document',
          originalFilename: 'flight.pdf',
          stance: 'supports',
          notes: 'Supports clerical filing error rather than physical presence.',
        },
      ],
    };

    const matrix = buildHypothesisComparisonMatrix([h1, h2], [
      { id: 'ev-shared', title: 'Berth 4 Arrival Log', evidenceType: 'text', originalFilename: null },
      { id: 'ev-diagnostic', title: 'Zurich Flight Manifest', evidenceType: 'document', originalFilename: 'flight.pdf' },
      { id: 'ev-unmapped', title: 'Unused Radio Recording', evidenceType: 'audio', originalFilename: 'ch16.wav' },
    ]);

    expect(matrix.columns).toHaveLength(2);
    expect(matrix.rows).toHaveLength(2);
    // Diagnostic evidence must sort ahead of shared_consistent evidence
    expect(matrix.rows[0]?.evidenceId).toBe('ev-diagnostic');
    expect(matrix.rows[0]?.diagnosticity).toBe('diagnostic');
    expect(matrix.rows[1]?.evidenceId).toBe('ev-shared');
    expect(matrix.rows[1]?.diagnosticity).toBe('shared_consistent');
    expect(matrix.summary.diagnosticEvidenceCount).toBe(1);
    expect(matrix.summary.sharedConsistentCount).toBe(1);
    expect(matrix.summary.unmappedCaseEvidenceCount).toBe(1);
  });

  it('builds monotonically versioned revision entries capturing exact changed fields', () => {
    const rev1 = buildHypothesisRevisionEntry({
      previousRevisions: [],
      beforeState: null,
      afterState: { title: 'Initial Title', status: 'proposed' },
      actorId: 'u1',
      actorName: 'Elena Vance',
      snapshot: {
        title: 'Initial Title',
        status: 'proposed',
        epistemicCategory: 'hypothesis',
        assumptionsCount: 0,
        unresolvedQuestionsCount: 0,
        supportingEvidenceCount: 0,
        contradictingEvidenceCount: 0,
        investigatorAssessment: '',
      },
    });
    expect(rev1.version).toBe(1);
    expect(rev1.summary).toBe('Initial hypothesis recorded');

    const rev2 = buildHypothesisRevisionEntry({
      previousRevisions: [rev1],
      beforeState: { title: 'Initial Title', status: 'proposed' },
      afterState: { title: 'Initial Title', status: 'challenged' },
      actorId: 'u1',
      actorName: 'Elena Vance',
      snapshot: {
        title: 'Initial Title',
        status: 'challenged',
        epistemicCategory: 'hypothesis',
        assumptionsCount: 0,
        unresolvedQuestionsCount: 0,
        supportingEvidenceCount: 0,
        contradictingEvidenceCount: 1,
        investigatorAssessment: 'Challenged by new log.',
      },
    });
    expect(rev2.version).toBe(2);
    expect(rev2.changedFields).toContain('status');
    expect(rev2.summary).toContain('status');
  });
});
