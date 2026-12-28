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

/** The time as the source gave it, for showing two records side by side. */
export function whenOf(
  event: ContradictionAnalysisInput['events'][number],
  timestamp = event.startTimestamp,
): string {
  const ms = timestamp ? Date.parse(timestamp) : NaN;
  return Number.isNaN(ms)
    ? (event.rawDateText ?? 'No date')
    : formatTemporalDisplay(ms, event.timezone, event.timestampPrecision);
}

/** Reads as part of a sentence: "WORKED_FOR" becomes "worked for". */
const phrase = (relationshipType: string) => relationshipType.toLowerCase().replace(/_/g, ' ');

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
  name: 'Two places at once',
  category: 'temporal_consistency',
  description:
    'The same person or thing is linked to two events that happened at the same time in different places.',
  inputRequirements: [
    'Two events with a date and a place',
    'The same person or thing linked to both',
  ],
  defaultSeverity: 'high',
  falsePositiveConsiderations:
    'They may have taken part by phone or video, the same place may have two names ("Berth 4" and "Terminal 4"), or one of the times may only be approximate.',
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
          valueA: evA.location ?? 'Not given',
          recordBLabel: evB.title,
          valueB: evB.location ?? 'Not given',
        },
        {
          field: 'time',
          recordALabel: evA.title,
          valueA: whenOf(evA),
          recordBLabel: evB.title,
          valueB: whenOf(evB),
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
  name: 'Times in the wrong order',
  category: 'temporal_consistency',
  description:
    'An event ends before it starts, or a connection says one thing happened before another but the dates say the opposite.',
  inputRequirements: [
    'Events with a start and an end',
    'Connections of the kind "happened before", if there are any',
  ],
  defaultSeverity: 'high',
  falsePositiveConsiderations:
    'Day and month may have been swapped when typing, the clocks may have changed, or the times may only be approximate.',
  evaluate(input) {
    const eventMap = new Map(input.events.map((e) => [e.id, e]));
    const constraints: TemporalConstraint[] = [];
    for (const rel of input.relationships) {
      if (rel.relationshipType !== 'OCCURRED_BEFORE') continue;
      if (eventMap.has(rel.sourceEntityId) && eventMap.has(rel.targetEntityId)) {
        constraints.push({
          beforeEventId: rel.sourceEntityId,
          afterEventId: rel.targetEntityId,
          sourceLabel: rel.description || 'A connection says it happened before',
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
          field: 'start_and_end',
          recordALabel: `${ev.title} (start)`,
          valueA: whenOf(ev),
          recordBLabel: `${ev.title} (end)`,
          valueB: whenOf(ev, ev.endTimestamp),
        });
      } else if (involvedEvents[0] && involvedEvents[1]) {
        differingFields.push({
          field: 'time',
          recordALabel: involvedEvents[0].title,
          valueA: whenOf(involvedEvents[0]),
          recordBLabel: involvedEvents[1].title,
          valueB: whenOf(involvedEvents[1]),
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
  name: 'Two dates for the same event',
  category: 'date_conflict',
  description:
    'Two events look like the same one, with a similar name, place or people, but have different dates.',
  inputRequirements: [
    'Two events with a date, or a date in words',
    'People, a place or a name in common',
  ],
  defaultSeverity: 'medium',
  falsePositiveConsiderations:
    'Things that happen again and again, such as weekly meetings or port calls, often have the same name.',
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
            dateConflictReason = `The times are ${diffLabel} apart, more than their uncertainty allows.`;
          }
        } else if (
          a.rawDateText &&
          b.rawDateText &&
          normalizeAttrComparable(a.rawDateText) !== normalizeAttrComparable(b.rawDateText)
        ) {
          dateConflictReason = `One source says "${a.rawDateText}", the other "${b.rawDateText}".`;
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
          summary: `"${a.title}" and "${b.title}" may be one event with two dates`,
          explanation: `Their names are ${(jw * 100).toFixed(0)}% alike${sameLocation ? ` and both are at "${a.location}"` : ''}. ${dateConflictReason}`,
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
  name: 'Details that do not match',
  category: 'attribute_conflict',
  description:
    'Two records with the same name or other name have different details, such as a passport number, birth date or registration.',
  inputRequirements: [
    'Two records of the same kind that share a name',
    'The same detail filled in on both',
  ],
  defaultSeverity: 'high',
  falsePositiveConsiderations:
    'Different people and companies can have the same name, and details such as a role, flag or phone number change over time.',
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

        const fieldNames = differing.map((d) => d.field.replace(/_/g, ' ')).join(', ');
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
          summary: `"${a.name}" and "${b.name}" do not agree on: ${fieldNames}`,
          explanation: `The two records ${
            sharedAlias
              ? `share the name "${sharedAlias}"`
              : `have almost the same name (${(nameSim * 100).toFixed(0)}% alike)`
          } but different details. Check the sources: are they one and the same, or two?`,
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
  name: 'Perhaps the same one twice',
  category: 'similarity_match',
  description:
    'Two records of the same kind have the same or almost the same name.',
  inputRequirements: ['Two records of the same kind'],
  defaultSeverity: 'medium',
  falsePositiveConsiderations:
    'Relatives share surnames, and related companies often have similar names, such as "Meridian Holdings Ltd" and "Meridian Holdings AG".',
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
          ? `Both records go by "${sharedName}".`
          : editDist <= 2
            ? `The names differ by only ${editDist === 1 ? 'one letter' : `${editDist} letters`}.`
            : `The names are ${(jw * 100).toFixed(0)}% alike.`;

        findings.push({
          fingerprint: buildInconsistencyFingerprint(this.id, [a.id, b.id]),
          ruleId: this.id,
          ruleName: this.name,
          ruleCategory: this.category,
          severity: sharedName ? 'medium' : 'low',
          summary: `"${a.name}" and "${b.name}" may be the same`,
          explanation: `${matchReason} If they are the same, keeping two records splits their connections and can hide other conflicts.`,
          falsePositiveConsiderations: this.falsePositiveConsiderations,
          affectedRecords: [
            { recordType: 'entity', recordId: a.id, label: a.name, sublabel: a.entityType },
            { recordType: 'entity', recordId: b.id, label: b.name, sublabel: b.entityType },
          ],
          differingFields: [
            {
              field: 'name',
              recordALabel: 'First record',
              valueA: a.name,
              recordBLabel: 'Second record',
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
  name: 'The same file added twice',
  category: 'duplicate_record',
  description:
    'Two items of evidence are the same file, byte for byte. Any difference in their source, file name or kind is shown.',
  inputRequirements: ['Two items of evidence with a file'],
  defaultSeverity: 'low',
  falsePositiveConsiderations:
    'The same document often arrives from two people. A match shows that the files are identical, not that they are genuine.',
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
          valueA: first.source || 'Not given',
          recordBLabel: second.title,
          valueB: second.source || 'Not given',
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
        summary: `${sortedGroup.map((g) => `"${g.title}"`).join(' and ')} are the same file`,
        explanation: `Their files are identical, byte for byte.${
          hasMetadataMismatch
            ? ' But the records do not agree on where the file came from, what it was called or what kind it is.'
            : ' Decide whether both copies are needed.'
        } They count as one source, not as two that back each other up.`,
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
                  valueB: hash.slice(0, 20) + '… (the same)',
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
  name: 'Connections that contradict each other',
  category: 'relationship_conflict',
  description:
    'Two connections between the same pair say opposite things: one supports and one contradicts, each happened before the other, or one is confirmed and the other disputed.',
  inputRequirements: ['Two connections between the same pair'],
  defaultSeverity: 'medium',
  falsePositiveConsiderations:
    'Two sources may honestly disagree, or one part of a claim may support while another contradicts. Keep note of who said what.',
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
            ? `"${nameS}" both supports and contradicts "${nameT}"`
            : isReversedTemporal
              ? `"${nameS}" and "${nameT}" each happened before the other`
              : `The connection between "${nameS}" and "${nameT}" is both confirmed and disputed`;

          const explanation = isSupportVsContradict
            ? 'There is one connection of each kind between them. Compare the evidence behind the two.'
            : isReversedTemporal
              ? 'Two connections put them in opposite order. Only one can be right.'
              : 'Two connections of the same kind between them were judged differently.';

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
                label: `${nameS} ${phrase(a.relationshipType)} ${nameT}`,
                sublabel: a.assessmentStatus,
              },
              {
                recordType: 'relationship',
                recordId: b.id,
                label: `${entityMap.get(b.sourceEntityId)?.name ?? b.sourceEntityId.slice(0, 8)} ${phrase(b.relationshipType)} ${entityMap.get(b.targetEntityId)?.name ?? b.targetEntityId.slice(0, 8)}`,
                sublabel: b.assessmentStatus,
              },
            ],
            differingFields: [
              {
                field: isStatusConflict ? 'judged_as' : 'connection',
                recordALabel: 'First connection',
                valueA: isStatusConflict ? a.assessmentStatus : `${nameS} ${phrase(a.relationshipType)} ${nameT}`,
                recordBLabel: 'Second connection',
                valueB: isStatusConflict
                  ? b.assessmentStatus
                  : `${entityMap.get(b.sourceEntityId)?.name ?? ''} ${phrase(b.relationshipType)} ${entityMap.get(b.targetEntityId)?.name ?? ''}`,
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
