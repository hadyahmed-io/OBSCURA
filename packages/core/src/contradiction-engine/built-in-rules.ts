import type { AffectedRecordRef, DifferingFieldComparison } from '@obscura/shared';
import {
  damerauLevenshteinBounded,
  jaccardTokenSimilarity,
  jaroWinklerSimilarity,
  normalizeText,
  tokenizeSimple,
} from '../search-engine/index.js';
import {
  formatTemporalDisplay,
  reconstructTimeline,
  type TemporalConstraint,
} from '../timeline-engine/index.js';
import type {
  ContradictionAnalysisInput,
  ContradictionRuleDefinition,
  DetectedInconsistencyCandidate,
} from './types.js';

export function buildInconsistencyFingerprint(
  ruleId: string,
  recordIds: readonly string[],
  discriminator = '',
): string {
  const sorted = [...new Set(recordIds)].sort();
  return `${ruleId}::${sorted.join('|')}${discriminator ? `::${normalizeText(discriminator)}` : ''}`;
}

function dedupeIds(lists: Array<readonly string[] | undefined>): string[] {
  const out = new Set<string>();
  for (const list of lists) {
    if (!list) continue;
    for (const id of list) {
      if (id) out.add(id);
    }
  }
  return Array.from(out).sort();
}

function stringifyAttributeValue(val: unknown): string {
  if (val === null || val === undefined) return '';
  if (typeof val === 'string') return val.trim();
  if (typeof val === 'number' || typeof val === 'boolean') return String(val);
  return JSON.stringify(val);
}

function normalizeAttrComparable(val: string): string {
  return normalizeText(val).replace(/\s+/g, ' ').trim();
}

function namesAndAliasesNormalized(name: string, aliases: readonly string[]): string[] {
  const out = new Set<string>();
  const n = normalizeText(name).replace(/\s+/g, ' ').trim();
  if (n) out.add(n);
  for (const alias of aliases) {
    const a = normalizeText(alias).replace(/\s+/g, ' ').trim();
    if (a) out.add(a);
  }
  return Array.from(out);
}

// ─── Rule 1: Temporal Impossible Location Overlap ────────────────────────────

const impossibleLocationOverlapRule: ContradictionRuleDefinition = {
  id: 'rule.temporal.impossible_location',
  name: 'Impossible Concurrent Location Overlap',
  category: 'temporal_consistency',
  description:
    'Flags when the same entity is linked to two temporally overlapping events assigned to distinct physical locations.',
  inputRequirements: [
    'At least two anchored timeline events with non-empty locations',
    'At least one shared associated entity linked to both events',
  ],
  defaultSeverity: 'high',
  falsePositiveConsiderations:
    'Could arise from virtual/remote attendance recorded with a venue address, different naming conventions for the same site (e.g., "Berth 4" vs "Terminal 4"), or approximate timezone windows.',
  evaluate(input) {
    const entityNames: Record<string, string> = {};
    const entityMap = new Map(input.entities.map((e) => [e.id, e]));
    for (const ent of input.entities) entityNames[ent.id] = ent.name;

    const eventMap = new Map(input.events.map((e) => [e.id, e]));
    const recon = reconstructTimeline(input.events, { entityNames });
    const findings: DetectedInconsistencyCandidate[] = [];

    for (const anom of recon.anomalies) {
      if (anom.kind !== 'impossible_location_overlap') continue;
      const evA = anom.eventIds[0] ? eventMap.get(anom.eventIds[0]) : undefined;
      const evB = anom.eventIds[1] ? eventMap.get(anom.eventIds[1]) : undefined;
      if (!evA || !evB) continue;

      const sharedEntities = evA.associatedEntityIds
        .filter((id) => evB.associatedEntityIds.includes(id))
        .map((id) => entityMap.get(id))
        .filter((e): e is NonNullable<typeof e> => Boolean(e));

      const affectedRecords: AffectedRecordRef[] = [
        { recordType: 'event', recordId: evA.id, label: evA.title, sublabel: evA.location ?? undefined },
        { recordType: 'event', recordId: evB.id, label: evB.title, sublabel: evB.location ?? undefined },
        ...sharedEntities.map((ent) => ({
          recordType: 'entity' as const,
          recordId: ent.id,
          label: ent.name,
          sublabel: ent.entityType,
        })),
      ];

      const differingFields: DifferingFieldComparison[] = [
        {
          field: 'location',
          recordALabel: evA.title,
          valueA: evA.location ?? 'Unspecified',
          recordBLabel: evB.title,
          valueB: evB.location ?? 'Unspecified',
        },
        {
          field: 'time_window',
          recordALabel: evA.title,
          valueA: `${evA.startTimestamp ?? evA.rawDateText ?? 'N/A'} (${evA.timezone})`,
          recordBLabel: evB.title,
          valueB: `${evB.startTimestamp ?? evB.rawDateText ?? 'N/A'} (${evB.timezone})`,
        },
      ];

      findings.push({
        fingerprint: buildInconsistencyFingerprint(
          this.id,
          [evA.id, evB.id, ...sharedEntities.map((e) => e.id)],
        ),
        ruleId: this.id,
        ruleName: this.name,
        ruleCategory: this.category,
        severity: this.defaultSeverity,
        summary: anom.summary,
        explanation: anom.explanation,
        falsePositiveConsiderations: this.falsePositiveConsiderations,
        affectedRecords,
        differingFields,
        supportingEvidenceIds: dedupeIds([
          evA.supportingEvidenceIds,
          evB.supportingEvidenceIds,
          ...sharedEntities.map((e) => e.linkedEvidenceIds),
        ]),
      });
    }

    return findings;
  },
};

// ─── Rule 2: Chronological Bounds & Ordering Constraint Violation ────────────

const chronologyConstraintRule: ContradictionRuleDefinition = {
  id: 'rule.temporal.chronology_constraint',
  name: 'Chronological Bounds & Ordering Conflict',
  category: 'temporal_consistency',
  description:
    'Detects events whose end timestamp precedes their start timestamp, as well as explicit OCCURRED_BEFORE constraints contradicted by anchored event dates.',
  inputRequirements: [
    'Timeline events with start/end timestamps',
    'Optional OCCURRED_BEFORE entity/event relationships',
  ],
  defaultSeverity: 'high',
  falsePositiveConsiderations:
    'Data entry transposition (MM/DD vs DD/MM), daylight saving time transitions, or coarse precision intervals can trigger apparent ordering reversals.',
  evaluate(input) {
    const eventMap = new Map(input.events.map((e) => [e.id, e]));
    const constraints: TemporalConstraint[] = [];
    for (const rel of input.relationships) {
      if (rel.relationshipType !== 'OCCURRED_BEFORE') continue;
      if (eventMap.has(rel.sourceEntityId) && eventMap.has(rel.targetEntityId)) {
        constraints.push({
          beforeEventId: rel.sourceEntityId,
          afterEventId: rel.targetEntityId,
          sourceLabel: rel.description || 'Explicit OCCURRED_BEFORE relationship',
        });
      }
    }

    const recon = reconstructTimeline(input.events, { constraints });
    const findings: DetectedInconsistencyCandidate[] = [];

    for (const anom of recon.anomalies) {
      if (anom.kind !== 'end_before_start' && anom.kind !== 'constraint_violation') continue;
      const involvedEvents = anom.eventIds
        .map((id) => eventMap.get(id))
        .filter((e): e is NonNullable<typeof e> => Boolean(e));
      if (involvedEvents.length === 0) continue;

      const differingFields: DifferingFieldComparison[] = [];
      if (anom.kind === 'end_before_start' && involvedEvents[0]) {
        const ev = involvedEvents[0];
        differingFields.push({
          field: 'start_vs_end_timestamp',
          recordALabel: `${ev.title} (start)`,
          valueA: ev.startTimestamp ?? 'N/A',
          recordBLabel: `${ev.title} (end)`,
          valueB: ev.endTimestamp ?? 'N/A',
        });
      } else if (involvedEvents[0] && involvedEvents[1]) {
        differingFields.push({
          field: 'chronological_order',
          recordALabel: involvedEvents[0].title,
          valueA: involvedEvents[0].startTimestamp ?? involvedEvents[0].rawDateText ?? 'N/A',
          recordBLabel: involvedEvents[1].title,
          valueB: involvedEvents[1].startTimestamp ?? involvedEvents[1].rawDateText ?? 'N/A',
        });
      }

      findings.push({
        fingerprint: buildInconsistencyFingerprint(this.id, anom.eventIds, anom.kind),
        ruleId: this.id,
        ruleName: this.name,
        ruleCategory: this.category,
        severity: this.defaultSeverity,
        summary: anom.summary,
        explanation: anom.explanation,
        falsePositiveConsiderations: this.falsePositiveConsiderations,
        affectedRecords: involvedEvents.map((ev) => ({
          recordType: 'event',
          recordId: ev.id,
          label: ev.title,
          sublabel: ev.category,
        })),
        differingFields,
        supportingEvidenceIds: dedupeIds(involvedEvents.map((e) => e.supportingEvidenceIds)),
      });
    }

    return findings;
  },
};

// ─── Rule 3: Conflicting Event Dates Across Sources ──────────────────────────

const eventDateConflictRule: ContradictionRuleDefinition = {
  id: 'rule.date.event_conflict',
  name: 'Conflicting Event Date References',
  category: 'date_conflict',
  description:
    'Identifies pairs of timeline records that appear to describe the same occurrence (high title/entity/location overlap) yet assign conflicting dates or timestamps.',
  inputRequirements: [
    'At least two timeline events with timestamps or raw date references',
    'Shared entities, location, or high title similarity',
  ],
  defaultSeverity: 'medium',
  falsePositiveConsiderations:
    'Recurring events with similar names (e.g., weekly meetings or repeated vessel port calls) can resemble duplicate reports of a single incident. Verify whether records describe separate occurrences.',
  evaluate(input) {
    const findings: DetectedInconsistencyCandidate[] = [];
    const recon = reconstructTimeline(input.events);
    const boundsById = new Map(
      [...recon.anchored, ...recon.unanchored].map((r) => [r.event.id, r.bounds]),
    );

    const tokenCache = new Map(
      input.events.map((e) => [e.id, tokenizeSimple(e.title, true)]),
    );
    const formattedAnchorCache = new Map<string, string>();
    for (const ev of input.events) {
      const b = boundsById.get(ev.id);
      if (b && b.anchorStartMs !== null) {
        formattedAnchorCache.set(
          ev.id,
          formatTemporalDisplay(b.anchorStartMs, ev.timezone, ev.timestampPrecision),
        );
      }
    }

    for (let i = 0; i < input.events.length; i += 1) {
      const a = input.events[i]!;
      for (let j = i + 1; j < input.events.length; j += 1) {
        const b = input.events[j]!;
        if (a.category !== b.category) continue;

        const jw = jaroWinklerSimilarity(a.title, b.title);
        const jac = jaccardTokenSimilarity(tokenCache.get(a.id) ?? [], tokenCache.get(b.id) ?? []);
        const sharedEntities = a.associatedEntityIds.filter((id) =>
          b.associatedEntityIds.includes(id),
        );
        const sameLocation =
          Boolean(a.location && b.location) &&
          normalizeAttrComparable(a.location!) === normalizeAttrComparable(b.location!);

        const looksLikeSameIncident =
          jw >= 0.84 ||
          jac >= 0.65 ||
          (sharedEntities.length >= 1 && sameLocation && (jw >= 0.68 || jac >= 0.4));

        if (!looksLikeSameIncident) continue;

        const boundsA = boundsById.get(a.id);
        const boundsB = boundsById.get(b.id);
        if (!boundsA || !boundsB) continue;

        let dateConflictReason: string | null = null;
        let valA = a.rawDateText ?? a.startTimestamp ?? 'Unknown';
        let valB = b.rawDateText ?? b.startTimestamp ?? 'Unknown';

        if (boundsA.anchorStartMs !== null && boundsB.anchorStartMs !== null) {
          const diffMs = Math.abs(boundsA.anchorStartMs - boundsB.anchorStartMs);
          // Disjoint uncertainty windows AND separated by >= 12 hours -> date discrepancy
          const disjoint =
            (boundsA.latestEndMs ?? boundsA.anchorStartMs) <
              (boundsB.earliestStartMs ?? boundsB.anchorStartMs) ||
            (boundsB.latestEndMs ?? boundsB.anchorStartMs) <
              (boundsA.earliestStartMs ?? boundsA.anchorStartMs);

          if (disjoint && diffMs >= 12 * 3600 * 1000) {
            const diffHours = Math.round(diffMs / (3600 * 1000));
            const diffLabel =
              diffHours >= 48 ? `${(diffHours / 24).toFixed(1)} days` : `${diffHours} hours`;
            valA = formattedAnchorCache.get(a.id) ?? valA;
            valB = formattedAnchorCache.get(b.id) ?? valB;
            dateConflictReason = `Reported timestamps differ by ${diffLabel} with non-overlapping uncertainty windows.`;
          }
        } else if (
          a.rawDateText &&
          b.rawDateText &&
          normalizeAttrComparable(a.rawDateText) !== normalizeAttrComparable(b.rawDateText)
        ) {
          dateConflictReason = `Unanchored raw date descriptions conflict ("${a.rawDateText}" vs "${b.rawDateText}").`;
        }

        if (!dateConflictReason) continue;

        const differentEvidence =
          a.supportingEvidenceIds.length > 0 &&
          b.supportingEvidenceIds.length > 0 &&
          !a.supportingEvidenceIds.some((id) => b.supportingEvidenceIds.includes(id));

        findings.push({
          fingerprint: buildInconsistencyFingerprint(this.id, [a.id, b.id]),
          ruleId: this.id,
          ruleName: this.name,
          ruleCategory: this.category,
          severity: differentEvidence ? 'high' : 'medium',
          summary: `Possible date conflict between "${a.title}" and "${b.title}"`,
          explanation: `Both ${a.category} events exhibit high contextual similarity (title similarity ${(jw * 100).toFixed(0)}%${
            sameLocation ? `, same location "${a.location}"` : ''
          }${sharedEntities.length > 0 ? `, ${sharedEntities.length} shared entity reference(s)` : ''}). ${dateConflictReason} Confirm whether these describe separate occurrences or conflicting source dates.`,
          falsePositiveConsiderations: this.falsePositiveConsiderations,
          affectedRecords: [
            { recordType: 'event', recordId: a.id, label: a.title, sublabel: valA },
            { recordType: 'event', recordId: b.id, label: b.title, sublabel: valB },
          ],
          differingFields: [
            {
              field: 'event_timestamp',
              recordALabel: a.title,
              valueA: valA,
              recordBLabel: b.title,
              valueB: valB,
            },
          ],
          supportingEvidenceIds: dedupeIds([a.supportingEvidenceIds, b.supportingEvidenceIds]),
        });
      }
    }

    return findings;
  },
};

// ─── Rule 4: Entity Attribute Conflict Across Matching Identities ────────────

const entityAttributeConflictRule: ContradictionRuleDefinition = {
  id: 'rule.entity.attribute_conflict',
  name: 'Conflicting Entity Attributes',
  category: 'attribute_conflict',
  description:
    'Detects incompatible attribute values (e.g., passport, DOB, IMO, registration, nationality, email, role) across entities sharing the same name or alias.',
  inputRequirements: [
    'At least two entities of the same type with overlapping names or aliases',
    'Structured key/value attributes populated on both entities',
  ],
  defaultSeverity: 'high',
  falsePositiveConsiderations:
    'Two distinct people or companies can share a common name (homonyms), or an entity may legitimately change an attribute over time (e.g., vessel flag state, corporate role, phone number).',
  evaluate(input) {
    const findings: DetectedInconsistencyCandidate[] = [];

    for (let i = 0; i < input.entities.length; i += 1) {
      const a = input.entities[i]!;
      const keysA = Object.keys(a.attributes);
      if (keysA.length === 0) continue;
      const namesA = namesAndAliasesNormalized(a.name, a.aliases);

      for (let j = i + 1; j < input.entities.length; j += 1) {
        const b = input.entities[j]!;
        if (a.entityType !== b.entityType) continue;
        const keysB = Object.keys(b.attributes);
        if (keysB.length === 0) continue;

        const namesB = namesAndAliasesNormalized(b.name, b.aliases);
        const sharedAlias = namesA.find((na) => namesB.includes(na));
        const nameSim = jaroWinklerSimilarity(a.name, b.name);

        if (!sharedAlias && nameSim < 0.88) continue;

        // Compare normalized attribute keys
        const mapA = new Map<string, { rawKey: string; val: string }>();
        for (const k of keysA) {
          const val = stringifyAttributeValue(a.attributes[k]);
          if (val) mapA.set(normalizeAttrComparable(k), { rawKey: k, val });
        }

        const differing: DifferingFieldComparison[] = [];
        for (const k of keysB) {
          const valB = stringifyAttributeValue(b.attributes[k]);
          if (!valB) continue;
          const normKey = normalizeAttrComparable(k);
          const entryA = mapA.get(normKey);
          if (!entryA) continue;

          if (normalizeAttrComparable(entryA.val) !== normalizeAttrComparable(valB)) {
            differing.push({
              field: entryA.rawKey,
              recordALabel: a.name,
              valueA: entryA.val,
              recordBLabel: b.name,
              valueB: valB,
            });
          }
        }

        if (differing.length === 0) continue;

        const fieldNames = differing.map((d) => d.field).join(', ');
        findings.push({
          fingerprint: buildInconsistencyFingerprint(
            this.id,
            [a.id, b.id],
            differing.map((d) => d.field).sort().join(','),
          ),
          ruleId: this.id,
          ruleName: this.name,
          ruleCategory: this.category,
          severity: this.defaultSeverity,
          summary: `Conflicting attribute value(s) (${fieldNames}) for "${a.name}" / "${b.name}"`,
          explanation: `Two ${a.entityType} records ${
            sharedAlias
              ? `share the identifier "${sharedAlias}"`
              : `have highly similar names (${(nameSim * 100).toFixed(0)}% similarity)`
          } yet assign incompatible values to ${differing.length} attribute(s): ${fieldNames}. Review primary sources to verify whether these refer to the same real-world entity or distinct subjects.`,
          falsePositiveConsiderations: this.falsePositiveConsiderations,
          affectedRecords: [
            { recordType: 'entity', recordId: a.id, label: a.name, sublabel: a.entityType },
            { recordType: 'entity', recordId: b.id, label: b.name, sublabel: b.entityType },
          ],
          differingFields: differing,
          supportingEvidenceIds: dedupeIds([a.linkedEvidenceIds, b.linkedEvidenceIds]),
        });
      }
    }

    return findings;
  },
};

// ─── Rule 5: Potential Duplicate / Conflicting Identity Entities ─────────────

const entityIdentitySimilarityRule: ContradictionRuleDefinition = {
  id: 'rule.entity.identity_similarity',
  name: 'Potential Duplicate or Conflicting Identity',
  category: 'similarity_match',
  description:
    'Uses Jaro-Winkler similarity, bounded Damerau-Levenshtein distance, and alias intersection to identify separate entity records that may represent the same underlying identity.',
  inputRequirements: ['At least two entities of the same entity type within the investigation'],
  defaultSeverity: 'medium',
  falsePositiveConsiderations:
    'Family members with shared surnames, corporate subsidiaries with similar legal names (e.g., "Meridian Holdings Ltd" vs "Meridian Holdings AG"), or numbered sites ("Berth 4" vs "Berth 5") can exhibit high string similarity.',
  evaluate(input) {
    const findings: DetectedInconsistencyCandidate[] = [];

    for (let i = 0; i < input.entities.length; i += 1) {
      const a = input.entities[i]!;
      const namesA = namesAndAliasesNormalized(a.name, a.aliases);

      for (let j = i + 1; j < input.entities.length; j += 1) {
        const b = input.entities[j]!;
        if (a.entityType !== b.entityType) continue;

        const namesB = namesAndAliasesNormalized(b.name, b.aliases);
        const sharedName = namesA.find((na) => namesB.includes(na));
        const jw = jaroWinklerSimilarity(a.name, b.name);
        const normA = normalizeAttrComparable(a.name);
        const normB = normalizeAttrComparable(b.name);
        const editDist =
          normA.length >= 6 && normB.length >= 6 ? damerauLevenshteinBounded(normA, normB, 2) : 99;

        // Avoid pure numeric suffix false positives like "Berth 4" vs "Berth 5"
        const digitsA = normA.replace(/\D+/g, '');
        const digitsB = normB.replace(/\D+/g, '');
        const onlyNumericSuffixDiffers =
          !sharedName &&
          digitsA.length > 0 &&
          digitsB.length > 0 &&
          digitsA !== digitsB &&
          normA.replace(/\d+/g, '') === normB.replace(/\d+/g, '');
        if (onlyNumericSuffixDiffers) continue;

        const isCandidate = Boolean(sharedName) || jw >= 0.87 || editDist <= 2;
        if (!isCandidate) continue;

        const matchReason = sharedName
          ? `Both records share the normalized name or alias "${sharedName}".`
          : editDist <= 2
            ? `Normalized names differ by only ${editDist} edit(s) (Jaro-Winkler ${(jw * 100).toFixed(0)}%).`
            : `Entity names have ${(jw * 100).toFixed(0)}% Jaro-Winkler similarity.`;

        findings.push({
          fingerprint: buildInconsistencyFingerprint(this.id, [a.id, b.id]),
          ruleId: this.id,
          ruleName: this.name,
          ruleCategory: this.category,
          severity: sharedName ? 'medium' : 'low',
          summary: `Potential duplicate or split identity: "${a.name}" and "${b.name}"`,
          explanation: `${matchReason} Separate entity records for the same subject can fragment graph centrality and mask temporal conflicts. Confirm whether these are distinct ${a.entityType} records or duplicates to consolidate.`,
          falsePositiveConsiderations: this.falsePositiveConsiderations,
          affectedRecords: [
            { recordType: 'entity', recordId: a.id, label: a.name, sublabel: a.entityType },
            { recordType: 'entity', recordId: b.id, label: b.name, sublabel: b.entityType },
          ],
          differingFields: [
            {
              field: 'name',
              recordALabel: `Entity (${a.id.slice(0, 8)})`,
              valueA: a.name,
              recordBLabel: `Entity (${b.id.slice(0, 8)})`,
              valueB: b.name,
            },
            ...(a.aliases.length > 0 || b.aliases.length > 0
              ? [
                  {
                    field: 'aliases',
                    recordALabel: a.name,
                    valueA: a.aliases.join(', ') || 'None',
                    recordBLabel: b.name,
                    valueB: b.aliases.join(', ') || 'None',
                  },
                ]
              : []),
          ],
          supportingEvidenceIds: dedupeIds([a.linkedEvidenceIds, b.linkedEvidenceIds]),
        });
      }
    }

    return findings;
  },
};

// ─── Rule 6: Duplicate Cryptographic Hash / Metadata Discrepancy ─────────────

const duplicateEvidenceHashRule: ContradictionRuleDefinition = {
  id: 'rule.evidence.duplicate_hash',
  name: 'Duplicate Evidence SHA-256 Digest',
  category: 'duplicate_record',
  description:
    'Flags multiple evidence items within an investigation that share an identical SHA-256 content hash, highlighting any differing claimed sources, filenames, or categories.',
  inputRequirements: ['At least two file-backed evidence items with calculated SHA-256 hashes'],
  defaultSeverity: 'low',
  falsePositiveConsiderations:
    'The same document may legitimately be collected from multiple custodians or attachments. A matching SHA-256 digest establishes byte-for-byte identical contents, not origin or authenticity.',
  evaluate(input) {
    const byHash = new Map<string, Array<(typeof input.evidence)[number]>>();
    for (const item of input.evidence) {
      if (!item.sha256Hash) continue;
      const hash = item.sha256Hash.toLowerCase();
      const bucket = byHash.get(hash) ?? [];
      bucket.push(item);
      byHash.set(hash, bucket);
    }

    const findings: DetectedInconsistencyCandidate[] = [];
    for (const [hash, group] of byHash) {
      if (group.length < 2) continue;

      const sortedGroup = [...group].sort((a, b) => a.id.localeCompare(b.id));
      const first = sortedGroup[0]!;
      const second = sortedGroup[1]!;

      const differingFields: DifferingFieldComparison[] = [];
      const distinctSources = new Set(
        sortedGroup.map((g) => normalizeAttrComparable(g.source)).filter(Boolean),
      );
      const distinctFilenames = new Set(
        sortedGroup
          .map((g) => normalizeAttrComparable(g.originalFilename ?? ''))
          .filter(Boolean),
      );
      const distinctTypes = new Set(sortedGroup.map((g) => g.evidenceType));

      if (distinctSources.size > 1) {
        differingFields.push({
          field: 'source',
          recordALabel: first.title,
          valueA: first.source || 'Unspecified',
          recordBLabel: second.title,
          valueB: second.source || 'Unspecified',
        });
      }
      if (distinctFilenames.size > 1) {
        differingFields.push({
          field: 'original_filename',
          recordALabel: first.title,
          valueA: first.originalFilename ?? 'None',
          recordBLabel: second.title,
          valueB: second.originalFilename ?? 'None',
        });
      }
      if (distinctTypes.size > 1) {
        differingFields.push({
          field: 'evidence_type',
          recordALabel: first.title,
          valueA: first.evidenceType,
          recordBLabel: second.title,
          valueB: second.evidenceType,
        });
      }

      const hasMetadataMismatch = differingFields.length > 0;

      findings.push({
        fingerprint: buildInconsistencyFingerprint(
          this.id,
          sortedGroup.map((g) => g.id),
          hash.slice(0, 16),
        ),
        ruleId: this.id,
        ruleName: this.name,
        ruleCategory: this.category,
        severity: hasMetadataMismatch ? 'medium' : 'low',
        summary: `${sortedGroup.length} evidence records share identical SHA-256 digest (${hash.slice(0, 12)}…)`,
        explanation: `Evidence items ${sortedGroup.map((g) => `"${g.title}"`).join(', ')} contain byte-identical file payloads (SHA-256 ${hash}).${
          hasMetadataMismatch
            ? ' Notably, their recorded provenance metadata (source, filename, or category) differs across imports.'
            : ' Review whether duplicate imports are intentional multi-custodian copies or redundant records.'
        } Note: identical digests prove identical bytes, not independent authenticity.`,
        falsePositiveConsiderations: this.falsePositiveConsiderations,
        affectedRecords: sortedGroup.map((g) => ({
          recordType: 'evidence',
          recordId: g.id,
          label: g.title,
          sublabel: g.originalFilename ?? g.evidenceType,
        })),
        differingFields:
          differingFields.length > 0
            ? differingFields
            : [
                {
                  field: 'sha256_hash',
                  recordALabel: first.title,
                  valueA: hash.slice(0, 20) + '…',
                  recordBLabel: second.title,
                  valueB: hash.slice(0, 20) + '… (identical)',
                },
              ],
        supportingEvidenceIds: sortedGroup.map((g) => g.id),
      });
    }

    return findings;
  },
};

// ─── Rule 7: Contradictory Relationships Between Same Entity Pair ────────────

const relationshipSemanticConflictRule: ContradictionRuleDefinition = {
  id: 'rule.relationship.semantic_conflict',
  name: 'Contradictory Relationship Assertions',
  category: 'relationship_conflict',
  description:
    'Flags opposing relationship claims between the same pair of entities (e.g., simultaneous SUPPORTS and CONTRADICTS edges, reversed OCCURRED_BEFORE loops, or conflicting assessment statuses on parallel edges).',
  inputRequirements: ['At least two relationships linking the same pair of entities'],
  defaultSeverity: 'medium',
  falsePositiveConsiderations:
    'Two sources may legitimately offer conflicting assessments of the same relationship, or one aspect of a claim may support while another contradicts. Preserve source attribution when resolving.',
  evaluate(input) {
    const entityMap = new Map(input.entities.map((e) => [e.id, e]));
    const byPair = new Map<string, Array<(typeof input.relationships)[number]>>();

    for (const rel of input.relationships) {
      const pairKey = [rel.sourceEntityId, rel.targetEntityId].sort().join('::');
      const list = byPair.get(pairKey) ?? [];
      list.push(rel);
      byPair.set(pairKey, list);
    }

    const findings: DetectedInconsistencyCandidate[] = [];

    for (const rels of byPair.values()) {
      if (rels.length < 2) continue;

      for (let i = 0; i < rels.length; i += 1) {
        const a = rels[i]!;
        for (let j = i + 1; j < rels.length; j += 1) {
          const b = rels[j]!;

          const isSupportVsContradict =
            (a.relationshipType === 'SUPPORTS' && b.relationshipType === 'CONTRADICTS') ||
            (a.relationshipType === 'CONTRADICTS' && b.relationshipType === 'SUPPORTS');

          const isReversedTemporal =
            a.relationshipType === 'OCCURRED_BEFORE' &&
            b.relationshipType === 'OCCURRED_BEFORE' &&
            a.sourceEntityId === b.targetEntityId &&
            a.targetEntityId === b.sourceEntityId;

          const isStatusConflict =
            a.relationshipType === b.relationshipType &&
            a.sourceEntityId === b.sourceEntityId &&
            ((a.assessmentStatus === 'confirmed' && b.assessmentStatus === 'disputed') ||
              (a.assessmentStatus === 'disputed' && b.assessmentStatus === 'confirmed'));

          if (!isSupportVsContradict && !isReversedTemporal && !isStatusConflict) continue;

          const nameS = entityMap.get(a.sourceEntityId)?.name ?? a.sourceEntityId.slice(0, 8);
          const nameT = entityMap.get(a.targetEntityId)?.name ?? a.targetEntityId.slice(0, 8);

          const conflictKind = isSupportVsContradict
            ? 'opposing_stance'
            : isReversedTemporal
              ? 'reversed_temporal_order'
              : 'assessment_status_conflict';

          const summary = isSupportVsContradict
            ? `Opposing SUPPORTS / CONTRADICTS edges between "${nameS}" and "${nameT}"`
            : isReversedTemporal
              ? `Mutually contradictory OCCURRED_BEFORE edges between "${nameS}" and "${nameT}"`
              : `Conflicting assessment status on ${a.relationshipType} between "${nameS}" and "${nameT}"`;

          const explanation = isSupportVsContradict
            ? `The relationship graph records both a SUPPORTS and a CONTRADICTS link connecting "${nameS}" and "${nameT}". Review the supporting evidence cited on each edge to clarify which source claims conflict.`
            : isReversedTemporal
              ? `One edge asserts "${nameS}" OCCURRED_BEFORE "${nameT}" while another asserts the reverse ordering. Two distinct records cannot both precede each other.`
              : `Two parallel ${a.relationshipType} edges between "${nameS}" and "${nameT}" carry incompatible assessment statuses ("${a.assessmentStatus}" vs "${b.assessmentStatus}").`;

          findings.push({
            fingerprint: buildInconsistencyFingerprint(this.id, [a.id, b.id], conflictKind),
            ruleId: this.id,
            ruleName: this.name,
            ruleCategory: this.category,
            severity: isReversedTemporal ? 'high' : 'medium',
            summary,
            explanation,
            falsePositiveConsiderations: this.falsePositiveConsiderations,
            affectedRecords: [
              {
                recordType: 'relationship',
                recordId: a.id,
                label: `${nameS} —[${a.relationshipType}]→ ${nameT}`,
                sublabel: a.assessmentStatus,
              },
              {
                recordType: 'relationship',
                recordId: b.id,
                label: `${entityMap.get(b.sourceEntityId)?.name ?? b.sourceEntityId.slice(0, 8)} —[${b.relationshipType}]→ ${entityMap.get(b.targetEntityId)?.name ?? b.targetEntityId.slice(0, 8)}`,
                sublabel: b.assessmentStatus,
              },
            ],
            differingFields: [
              {
                field: isStatusConflict ? 'assessment_status' : 'relationship_assertion',
                recordALabel: `Edge ${a.id.slice(0, 8)}`,
                valueA: isStatusConflict ? a.assessmentStatus : `${a.relationshipType} (${nameS} → ${nameT})`,
                recordBLabel: `Edge ${b.id.slice(0, 8)}`,
                valueB: isStatusConflict
                  ? b.assessmentStatus
                  : `${b.relationshipType} (${entityMap.get(b.sourceEntityId)?.name ?? ''} → ${entityMap.get(b.targetEntityId)?.name ?? ''})`,
              },
            ],
            supportingEvidenceIds: dedupeIds([a.supportingEvidenceIds, b.supportingEvidenceIds]),
          });
        }
      }
    }

    return findings;
  },
};

export const BUILT_IN_CONTRADICTION_RULES: readonly ContradictionRuleDefinition[] = [
  impossibleLocationOverlapRule,
  chronologyConstraintRule,
  eventDateConflictRule,
  entityAttributeConflictRule,
  entityIdentitySimilarityRule,
  duplicateEvidenceHashRule,
  relationshipSemanticConflictRule,
];
