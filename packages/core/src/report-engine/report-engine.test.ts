import { describe, expect, it } from 'vitest';
import {
  buildInvestigationReport,
  renderReportToPdf,
  type ReportAssemblyInput,
} from './index.js';

function createSampleReportInput(): ReportAssemblyInput {
  return {
    reportId: '11111111-2222-4333-8444-555555555555',
    generatedAt: '2026-12-24T12:00:00.000Z',
    generatedBy: {
      id: 'user-1',
      displayName: 'Elena Vance',
      email: 'elena@obscura.local',
    },
    investigation: {
      id: 'inv-1',
      ownerId: 'user-1',
      ownerName: 'Elena Vance',
      title: 'Operation Glass Harbor (Fictional Demo)',
      description: 'Investigating missing cold-chain cargo on MV Albatross.',
      objectives: 'Trace vessel movements, verify customs filings, and compare competing hypotheses.',
      category: 'osint_research',
      status: 'active',
      priority: 'high',
      progress: 65,
      isDemo: true,
      tags: [{ id: 't1', name: 'fictional-demo', color: '#5B8DEF' }],
      evidenceCount: 2,
      entityCount: 2,
      eventCount: 2,
      noteCount: 1,
      unresolvedInconsistencyCount: 1,
      hypothesisCount: 2,
      archivedAt: null,
      createdAt: '2026-12-20T08:00:00.000Z',
      updatedAt: '2026-12-24T11:00:00.000Z',
      notes: [
        {
          id: 'n1',
          investigationId: 'inv-1',
          authorId: 'user-1',
          authorName: 'Elena Vance',
          title: 'Initial Observation',
          content: 'AIS signal stopped 35 minutes prior to Berth 7 arrival.',
          epistemicLabel: 'observation',
          createdAt: '2026-12-21T09:00:00.000Z',
          updatedAt: '2026-12-21T09:00:00.000Z',
        },
      ],
      recentActivity: [],
    },
    evidence: [
      {
        id: 'ev-1',
        title: 'Port Manifest Export',
        evidenceType: 'dataset',
        source: 'Port Authority',
        originalFilename: 'manifest.csv',
        fileSize: 2048,
        mimeType: 'text/csv',
        sha256Hash: 'a'.repeat(64),
        processingStatus: 'completed',
        importedAt: '2026-12-20T09:00:00.000Z',
        description: 'Official manifest showing 12 cold-chain containers.',
        extractedExcerpt: 'MV Albatross | Berth 7 | 12 containers',
      },
      {
        id: 'ev-2',
        title: 'Geneva Lobby Sign-In Sheet',
        evidenceType: 'document',
        source: 'Building Security',
        originalFilename: 'signin.pdf',
        fileSize: 4096,
        mimeType: 'application/pdf',
        sha256Hash: 'b'.repeat(64),
        processingStatus: 'completed',
        importedAt: '2026-12-20T10:00:00.000Z',
        description: 'Sign-in log showing Henrik Lindholm in Geneva.',
        extractedExcerpt: '09:30 CET - Henrik Lindholm',
      },
    ],
    entities: [
      {
        id: 'ent-1',
        investigationId: 'inv-1',
        investigationTitle: 'Operation Glass Harbor (Fictional Demo)',
        entityType: 'person',
        name: 'Henrik Lindholm',
        aliases: ['H. Lindholm'],
        description: 'Logistics Director',
        attributes: { role: 'Director' },
        confidence: 'high',
        sourceReliability: 'usually_reliable',
        pinned: false,
        graphX: 0,
        graphY: 0,
        tags: [],
        degree: 1,
        linkedEvidenceCount: 2,
        linkedEvidenceIds: ['ev-1', 'ev-2'],
        createdBy: 'user-1',
        createdAt: '2026-12-20T09:00:00.000Z',
        updatedAt: '2026-12-20T09:00:00.000Z',
      },
      {
        id: 'ent-2',
        investigationId: 'inv-1',
        investigationTitle: 'Operation Glass Harbor (Fictional Demo)',
        entityType: 'vehicle',
        name: 'MV Albatross',
        aliases: [],
        description: 'Cargo vessel',
        attributes: { imo: '9841205' },
        confidence: 'high',
        sourceReliability: 'reliable',
        pinned: false,
        graphX: 100,
        graphY: 0,
        tags: [],
        degree: 1,
        linkedEvidenceCount: 1,
        linkedEvidenceIds: ['ev-1'],
        createdBy: 'user-1',
        createdAt: '2026-12-20T09:00:00.000Z',
        updatedAt: '2026-12-20T09:00:00.000Z',
      },
    ],
    relationships: [
      {
        id: 'rel-1',
        investigationId: 'inv-1',
        sourceEntityId: 'ent-1',
        sourceEntityName: 'Henrik Lindholm',
        sourceEntityType: 'person',
        targetEntityId: 'ent-2',
        targetEntityName: 'MV Albatross',
        targetEntityType: 'vehicle',
        relationshipType: 'CONNECTED_TO',
        description: 'Authorized loading manifest',
        directionality: 'directed',
        confidence: 'medium',
        assessmentStatus: 'corroborated',
        provenance: {},
        notes: '',
        supportingEvidenceIds: ['ev-1'],
        supportingEvidence: [],
        createdBy: 'user-1',
        createdAt: '2026-12-20T09:30:00.000Z',
        updatedAt: '2026-12-20T09:30:00.000Z',
      },
    ],
    events: [
      {
        id: 'evt-1',
        investigationId: 'inv-1',
        investigationTitle: 'Operation Glass Harbor (Fictional Demo)',
        title: 'Berth 7 Inspection',
        description: 'Cargo unloaded under manual tally.',
        category: 'movement',
        startTimestamp: '2026-12-18T08:00:00.000Z',
        endTimestamp: '2026-12-18T11:00:00.000Z',
        rawDateText: null,
        timezone: 'Europe/Lisbon',
        timestampPrecision: 'exact',
        location: 'Port of Corvina — Berth 7',
        associatedEntityIds: ['ent-1'],
        associatedEntities: [{ id: 'ent-1', entityType: 'person', name: 'Henrik Lindholm', description: '' }],
        supportingEvidenceIds: ['ev-1'],
        supportingEvidence: [],
        sourceReliability: 'usually_reliable',
        confidence: 'high',
        notes: '',
        createdBy: 'user-1',
        createdAt: '2026-12-20T10:00:00.000Z',
        updatedAt: '2026-12-20T10:00:00.000Z',
      },
      {
        id: 'evt-2',
        investigationId: 'inv-1',
        investigationTitle: 'Operation Glass Harbor (Fictional Demo)',
        title: 'Unverified Shell Filing',
        description: 'Undated memorandum.',
        category: 'document_event',
        startTimestamp: null,
        endTimestamp: null,
        rawDateText: 'Undated shell memorandum',
        timezone: 'UNSPECIFIED',
        timestampPrecision: 'unknown',
        location: null,
        associatedEntityIds: [],
        associatedEntities: [],
        supportingEvidenceIds: [],
        supportingEvidence: [],
        sourceReliability: 'unassessed',
        confidence: 'low',
        notes: '',
        createdBy: 'user-1',
        createdAt: '2026-12-20T10:05:00.000Z',
        updatedAt: '2026-12-20T10:05:00.000Z',
      },
    ],
    inconsistencies: [
      {
        id: 'inc-1',
        investigationId: 'inv-1',
        investigationTitle: 'Operation Glass Harbor (Fictional Demo)',
        fingerprint: 'fp-1',
        ruleId: 'rule.temporal.impossible_location',
        ruleName: 'Impossible Concurrent Location Overlap',
        severity: 'high',
        status: 'unresolved',
        summary: 'Concurrent distinct locations for Henrik Lindholm',
        explanation: 'Linked to overlapping events in Corvina and Geneva.',
        falsePositiveConsiderations: 'Check remote attendance.',
        affectedRecords: [],
        differingFields: [
          {
            field: 'location',
            recordALabel: 'Berth 7',
            valueA: 'Corvina',
            recordBLabel: 'Geneva Meeting',
            valueB: 'Geneva',
          },
        ],
        supportingEvidenceIds: ['ev-1', 'ev-2'],
        supportingEvidence: [],
        reviewNotes: '',
        reviewedBy: null,
        reviewedByName: null,
        reviewedAt: null,
        detectedAt: '2026-12-21T10:00:00.000Z',
      },
    ],
    hypotheses: [
      {
        id: 'h1',
        investigationId: 'inv-1',
        investigationTitle: 'Operation Glass Harbor (Fictional Demo)',
        title: 'H1: Coordinated Transshipment',
        description: 'Containers moved off-manifest at Berth 7.',
        status: 'under_review',
        epistemicCategory: 'hypothesis',
        assumptions: ['AIS unit disabled manually'],
        unresolvedQuestions: ['Which crane crew worked the night shift?'],
        relatedEntityIds: ['ent-1'],
        relatedEntities: [],
        relatedEventIds: ['evt-1'],
        relatedEvents: [],
        evidenceLinks: [
          {
            evidenceId: 'ev-1',
            title: 'Port Manifest Export',
            evidenceType: 'dataset',
            originalFilename: 'manifest.csv',
            stance: 'supports',
            notes: 'Matches container count drop.',
            createdBy: 'user-1',
            createdByName: 'Elena Vance',
            createdAt: '2026-12-21T10:00:00.000Z',
          },
          {
            evidenceId: 'ev-2',
            title: 'Geneva Lobby Sign-In Sheet',
            evidenceType: 'document',
            originalFilename: 'signin.pdf',
            stance: 'contradicts',
            notes: 'Places director in Geneva.',
            createdBy: 'user-1',
            createdByName: 'Elena Vance',
            createdAt: '2026-12-21T10:05:00.000Z',
          },
        ],
        investigatorAssessment: 'Evaluating Geneva sign-in authenticity.',
        revisionHistory: [],
        createdBy: 'user-1',
        createdByName: 'Elena Vance',
        createdAt: '2026-12-21T10:00:00.000Z',
        updatedAt: '2026-12-21T10:10:00.000Z',
      },
      {
        id: 'h2',
        investigationId: 'inv-1',
        investigationTitle: 'Operation Glass Harbor (Fictional Demo)',
        title: 'H2: Authorized Cold-Chain Rerouting',
        description: 'Emergency refrigeration diversion.',
        status: 'proposed',
        epistemicCategory: 'hypothesis',
        assumptions: [],
        unresolvedQuestions: [],
        relatedEntityIds: [],
        relatedEntities: [],
        relatedEventIds: [],
        relatedEvents: [],
        evidenceLinks: [
          {
            evidenceId: 'ev-2',
            title: 'Geneva Lobby Sign-In Sheet',
            evidenceType: 'document',
            originalFilename: 'signin.pdf',
            stance: 'supports',
            notes: 'Consistent with director being at headquarters.',
            createdBy: 'user-1',
            createdByName: 'Elena Vance',
            createdAt: '2026-12-21T10:15:00.000Z',
          },
        ],
        investigatorAssessment: '',
        revisionHistory: [],
        createdBy: 'user-1',
        createdByName: 'Elena Vance',
        createdAt: '2026-12-21T10:15:00.000Z',
        updatedAt: '2026-12-21T10:15:00.000Z',
      },
    ],
    auditEvents: [],
    totalAuditCount: 14,
  };
}

describe('@obscura/core report-engine', () => {
  it('assembles a structured investigation report with traceable EV-### codes, epistemic separation, and demo notice', () => {
    const report = buildInvestigationReport(createSampleReportInput());

    expect(report.schemaVersion).toBe('1.0.0');
    expect(report.fictionalDemoNotice).toContain('made-up example');
    expect(report.sourcedRecords.evidenceInventory.map((e) => e.refCode)).toEqual([
      'EV-001',
      'EV-002',
    ]);
    expect(report.sourcedRecords.relationships[0]?.supportingEvidenceRefs).toEqual(['EV-001']);
    expect(report.analyticalFindings.inconsistencies[0]?.supportingEvidenceRefs).toEqual([
      'EV-001',
      'EV-002',
    ]);
    expect(report.analystInterpretations.competingMatrixSummary.diagnosticEvidenceCount).toBe(1);
    expect(report.analystInterpretations.notesByEpistemicLabel.observation).toHaveLength(1);
    // Unresolved questions aggregate hypothesis question + unresolved inconsistency + unanchored timeline event
    expect(report.unresolvedQuestions).toHaveLength(3);
    expect(report.methodologyAndLimitations.length).toBeGreaterThanOrEqual(4);
  });

  it('renders a valid PDF 1.4 binary document with xref table, citations, and demo watermark', () => {
    const report = buildInvestigationReport(createSampleReportInput());
    const pdfBytes = renderReportToPdf(report);
    const rawPdf = new TextDecoder('latin1').decode(pdfBytes);

    expect(pdfBytes.byteLength).toBeGreaterThan(2000);
    expect(rawPdf.startsWith('%PDF-1.4')).toBe(true);
    expect(rawPdf).toContain('xref');
    expect(rawPdf).toContain('trailer');
    expect(rawPdf.trim().endsWith('%%EOF')).toBe(true);
    expect(rawPdf).toContain('Operation Glass Harbor');
    expect(rawPdf).toContain('[EV-001]');
    expect(rawPdf).toContain('Made-up example');
    expect(rawPdf).toContain('three things apart');
  });

  it('keeps accented letters in the PDF and says so when a script cannot be drawn', () => {
    const latin = createSampleReportInput();
    const accented = buildInvestigationReport({
      ...latin,
      investigation: { ...latin.investigation, description: 'Café Müller — 40 € (paid)' },
    });
    const pdf = new TextDecoder('latin1').decode(renderReportToPdf(accented));
    expect(pdf).toContain('Caf\\351 M\\374ller \\227 40 \\200 \\(paid\\)');
    expect(pdf).not.toContain('Some text is missing');

    const arabic = buildInvestigationReport({
      ...latin,
      investigation: { ...latin.investigation, description: 'تقرير الميناء' },
    });
    expect(new TextDecoder('latin1').decode(renderReportToPdf(arabic))).toContain(
      'Some text is missing',
    );
  });

  it('prints a long title and every detail of a person in full', () => {
    const input = createSampleReportInput();
    const longTitle = `Inspection ${'of the cold store '.repeat(8)}ends here`;
    const attributes = Object.fromEntries(
      Array.from({ length: 9 }, (_, i) => [`detail_${i}`, `value-${i}`]),
    );
    const report = buildInvestigationReport({
      ...input,
      evidence: input.evidence.map((ev, i) => (i === 0 ? { ...ev, title: longTitle } : ev)),
      entities: input.entities.map((ent, i) => (i === 0 ? { ...ent, attributes } : ent)),
    });
    const pdf = new TextDecoder('latin1').decode(renderReportToPdf(report));
    expect(pdf).toContain('ends here');
    expect(pdf).toContain('value-8');
  });
});
