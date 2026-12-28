import { describe, expect, it } from 'vitest';
import { runContradictionAnalysis, type ContradictionAnalysisInput } from './index.js';

describe('@obscura/core contradiction-engine', () => {
  it('detects impossible concurrent locations, event date conflicts, attribute conflicts, duplicate hashes, and opposing relationships', () => {
    const input: ContradictionAnalysisInput = {
      entities: [
        {
          id: 'ent-viktor-1',
          entityType: 'person',
          name: 'Viktor Kroll',
          aliases: ['V. Kroll'],
          description: 'Director',
          attributes: { passport: 'CH-449102', nationality: 'Swiss' },
          linkedEvidenceIds: ['ev-1'],
        },
        {
          id: 'ent-viktor-2',
          entityType: 'person',
          name: 'Viktor Krol',
          aliases: ['V. Kroll'],
          description: 'Customs filing signatory',
          attributes: { passport: 'CY-992104', nationality: 'Swiss' },
          linkedEvidenceIds: ['ev-2'],
        },
        {
          id: 'ent-berth-4',
          entityType: 'location',
          name: 'Berth 4',
          aliases: [],
          description: 'Port berth 4',
          attributes: {},
          linkedEvidenceIds: [],
        },
        {
          id: 'ent-berth-5',
          entityType: 'location',
          name: 'Berth 5',
          aliases: [],
          description: 'Port berth 5',
          attributes: {},
          linkedEvidenceIds: [],
        },
      ],
      events: [
        {
          id: 'evt-port',
          title: 'Port Inspection Attendance',
          description: 'Present on pier',
          category: 'movement',
          startTimestamp: '2026-12-18T08:00:00.000Z',
          endTimestamp: '2026-12-18T11:00:00.000Z',
          rawDateText: null,
          timezone: 'Europe/London',
          timestampPrecision: 'exact',
          location: 'Berth 4 Terminal',
          associatedEntityIds: ['ent-viktor-1'],
          supportingEvidenceIds: ['ev-1'],
          notes: '',
        },
        {
          id: 'evt-zurich',
          title: 'Zurich Bank Meeting Sighting',
          description: 'Observed in bank lobby',
          category: 'sighting',
          startTimestamp: '2026-12-18T09:15:00.000Z',
          endTimestamp: '2026-12-18T10:15:00.000Z',
          rawDateText: null,
          timezone: 'Europe/Berlin',
          timestampPrecision: 'minute',
          location: 'Zurich Financial District',
          associatedEntityIds: ['ent-viktor-1'],
          supportingEvidenceIds: ['ev-2'],
          notes: '',
        },
        {
          id: 'evt-dock-a',
          title: 'MV Meridian Arrival at Berth 4',
          description: 'Harbor ledger entry',
          category: 'movement',
          startTimestamp: '2026-12-15T06:00:00.000Z',
          endTimestamp: null,
          rawDateText: null,
          timezone: 'UTC',
          timestampPrecision: 'hour',
          location: 'Berth 4 Terminal',
          associatedEntityIds: ['ent-berth-4'],
          supportingEvidenceIds: ['ev-1'],
          notes: '',
        },
        {
          id: 'evt-dock-b',
          title: 'MV Meridian Arrival at Berth 4',
          description: 'Witness statement',
          category: 'movement',
          startTimestamp: '2026-12-17T06:00:00.000Z',
          endTimestamp: null,
          rawDateText: null,
          timezone: 'UTC',
          timestampPrecision: 'hour',
          location: 'Berth 4 Terminal',
          associatedEntityIds: ['ent-berth-4'],
          supportingEvidenceIds: ['ev-2'],
          notes: '',
        },
        {
          id: 'evt-inverted',
          title: 'Broken Telemetry Log Window',
          description: 'End before start',
          category: 'system_log',
          startTimestamp: '2026-12-19T12:00:00.000Z',
          endTimestamp: '2026-12-19T10:00:00.000Z',
          rawDateText: null,
          timezone: 'UTC',
          timestampPrecision: 'exact',
          location: null,
          associatedEntityIds: [],
          supportingEvidenceIds: [],
          notes: '',
        },
      ],
      evidence: [
        {
          id: 'ev-1',
          title: 'Port Manifest (Custodian A)',
          evidenceType: 'dataset',
          source: 'Harbor Authority',
          originalFilename: 'port-manifest.csv',
          sha256Hash: 'a'.repeat(64),
          description: 'Manifest stating cargo cleared customs.',
          notes: '',
          extractedTexts: ['MV Meridian cleared customs with sealed manifest'],
        },
        {
          id: 'ev-2',
          title: 'Leaked Manifest Copy',
          evidenceType: 'document',
          source: 'Anonymous Tip',
          originalFilename: 'leaked.csv',
          sha256Hash: 'a'.repeat(64),
          description: 'Identical file payload with different source claim.',
          notes: '',
          extractedTexts: ['MV Meridian held at customs due to unsigned manifest'],
        },
      ],
      relationships: [
        {
          id: 'rel-1',
          sourceEntityId: 'ent-viktor-1',
          targetEntityId: 'ent-berth-4',
          relationshipType: 'SUPPORTS',
          directionality: 'directed',
          assessmentStatus: 'corroborated',
          description: 'Claim supports attendance',
          supportingEvidenceIds: ['ev-1'],
        },
        {
          id: 'rel-2',
          sourceEntityId: 'ent-viktor-1',
          targetEntityId: 'ent-berth-4',
          relationshipType: 'CONTRADICTS',
          directionality: 'directed',
          assessmentStatus: 'disputed',
          description: 'Claim contradicts attendance',
          supportingEvidenceIds: ['ev-2'],
        },
      ],
      notes: [],
    };

    const result = runContradictionAnalysis(input);
    const ruleIds = new Set(result.findings.map((f) => f.ruleId));

    expect(ruleIds.has('rule.temporal.impossible_location')).toBe(true);
    expect(ruleIds.has('rule.temporal.chronology_constraint')).toBe(true);
    expect(ruleIds.has('rule.date.event_conflict')).toBe(true);
    expect(ruleIds.has('rule.entity.attribute_conflict')).toBe(true);
    expect(ruleIds.has('rule.entity.identity_similarity')).toBe(true);
    expect(ruleIds.has('rule.evidence.duplicate_hash')).toBe(true);
    expect(ruleIds.has('rule.relationship.semantic_conflict')).toBe(true);

    // Ensure Berth 4 vs Berth 5 numeric suffix did NOT trigger identity similarity false positive
    const berthFalsePositive = result.findings.find(
      (f) =>
        f.ruleId === 'rule.entity.identity_similarity' &&
        f.affectedRecords.some((r) => r.recordId === 'ent-berth-4') &&
        f.affectedRecords.some((r) => r.recordId === 'ent-berth-5'),
    );
    expect(berthFalsePositive).toBeUndefined();

    // Every finding must be explainable with differingFields and FP considerations
    for (const f of result.findings) {
      expect(f.explanation.length).toBeGreaterThan(20);
      expect(f.falsePositiveConsiderations.length).toBeGreaterThan(10);
      expect(f.affectedRecords.length).toBeGreaterThan(0);
      expect(f.differingFields.length).toBeGreaterThan(0);
    }

    // Re-running must produce identical deterministic fingerprints
    const rerun = runContradictionAnalysis(input);
    expect(rerun.findings.map((f) => f.fingerprint)).toEqual(
      result.findings.map((f) => f.fingerprint),
    );
  });

  it('evaluates all four investigator-defined custom rule kinds deterministically', () => {
    const input: ContradictionAnalysisInput = {
      entities: [
        {
          id: 'v1',
          entityType: 'vehicle',
          name: 'MV Meridian',
          aliases: [],
          description: '',
          attributes: { imo: '9482711', flag: 'Panama' },
          linkedEvidenceIds: ['e1'],
        },
        {
          id: 'v2',
          entityType: 'vehicle',
          name: 'Meridian Carrier',
          aliases: [],
          description: '',
          attributes: { imo: '9482711', flag: 'Cyprus' },
          linkedEvidenceIds: ['e2'],
        },
        {
          id: 'v3',
          entityType: 'vehicle',
          name: 'Unregistered Barge',
          aliases: [],
          description: '',
          attributes: {},
          linkedEvidenceIds: [],
        },
      ],
      events: [
        {
          id: 'ev-out',
          title: 'Legacy Audit Entry',
          description: '',
          category: 'document_event',
          startTimestamp: '2024-01-10T00:00:00.000Z',
          endTimestamp: null,
          rawDateText: null,
          timezone: 'UTC',
          timestampPrecision: 'day',
          location: null,
          associatedEntityIds: [],
          supportingEvidenceIds: [],
          notes: '',
        },
      ],
      evidence: [
        {
          id: 'e1',
          title: 'Statement A',
          evidenceType: 'text',
          source: 'Witness 1',
          originalFilename: null,
          sha256Hash: null,
          description: 'MV Meridian cargo was sealed before departure.',
          notes: '',
          extractedTexts: [],
        },
        {
          id: 'e2',
          title: 'Statement B',
          evidenceType: 'text',
          source: 'Witness 2',
          originalFilename: null,
          sha256Hash: null,
          description: 'MV Meridian cargo arrived unsealed at port.',
          notes: '',
          extractedTexts: [],
        },
      ],
      relationships: [],
      notes: [],
      disabledRuleIds: new Set([
        'rule.temporal.impossible_location',
        'rule.temporal.chronology_constraint',
        'rule.date.event_conflict',
        'rule.entity.attribute_conflict',
        'rule.entity.identity_similarity',
        'rule.evidence.duplicate_hash',
        'rule.relationship.semantic_conflict',
      ]),
      customRules: [
        {
          id: 'r1',
          name: 'IMO Flag Mismatch',
          description: 'Vessels sharing IMO must not report conflicting flag states.',
          ruleKind: 'entity_attribute_conflict',
          severity: 'critical',
          enabled: true,
          config: { entityType: 'vehicle', matchAttribute: 'imo', compareAttribute: 'flag' },
          falsePositiveGuidance: 'Vessel may have re-flagged between records.',
        },
        {
          id: 'r2',
          name: 'Vessel IMO Required',
          description: 'All vessels require an IMO identifier.',
          ruleKind: 'entity_missing_attribute',
          severity: 'low',
          enabled: true,
          config: { entityType: 'vehicle', requiredAttribute: 'imo' },
          falsePositiveGuidance: 'Small harbor barges may lack an IMO number.',
        },
        {
          id: 'r3',
          name: '2026 Scope & Evidence Gate',
          description: 'Document events must be within 2026 and cite evidence.',
          ruleKind: 'event_date_window_conflict',
          severity: 'medium',
          enabled: true,
          config: {
            eventCategory: 'document_event',
            minDate: '2026-01-01',
            requireSupportingEvidence: true,
          },
          falsePositiveGuidance: 'Background historical events may predate the primary incident.',
        },
        {
          id: 'r4',
          name: 'Sealed vs Unsealed Cargo',
          description: 'Detect contradictory seal-status claims about Meridian.',
          ruleKind: 'keyword_cooccurrence_conflict',
          severity: 'high',
          enabled: true,
          config: { subjectKeyword: 'meridian', termA: 'sealed', termB: 'unsealed' },
          falsePositiveGuidance: 'Seal may have been broken legally during customs inspection.',
        },
      ],
    };

    const res = runContradictionAnalysis(input);
    expect(res.customRulesEvaluated).toBe(4);
    expect(res.findings.length).toBe(4);
    expect(res.findings[0]?.ruleId).toBe('custom.r1');
    expect(res.findings[0]?.severity).toBe('critical');
    expect(res.findings.map((f) => f.ruleId).sort()).toEqual([
      'custom.r1',
      'custom.r2',
      'custom.r3',
      'custom.r4',
    ]);
  });

  it('compares whole words, so two texts that both say "unsealed" do not contradict each other', () => {
    const note = (id: string, content: string) => ({
      id,
      title: `Note ${id}`,
      content,
      epistemicLabel: 'observation' as const,
    });
    const run = (first: string, second: string) =>
      runContradictionAnalysis({
        entities: [],
        relationships: [],
        events: [],
        evidence: [],
        notes: [note('a', first), note('b', second)],
        customRules: [
          {
            id: 'seal',
            name: 'Seal',
            description: 'Seal state',
            ruleKind: 'keyword_cooccurrence_conflict',
            severity: 'high',
            enabled: true,
            config: { termA: 'sealed', termB: 'unsealed' },
            falsePositiveGuidance: '',
          },
        ],
      } as ContradictionAnalysisInput).findings.length;

    expect(run('The box was unsealed.', 'It arrived unsealed!')).toBe(0);
    expect(run('The box was sealed.', 'It arrived "unsealed".')).toBe(1);
  });
});
