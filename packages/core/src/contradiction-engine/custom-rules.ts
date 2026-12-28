import type { AffectedRecordRef, DifferingFieldComparison } from '@obscura/shared';
import { normalizeText } from '../search-engine/index.js';
import { buildInconsistencyFingerprint, whenOf } from './built-in-rules.js';
import type {
  ContradictionAnalysisInput,
  CustomRuleDefinitionInput,
  DetectedInconsistencyCandidate,
} from './types.js';

function getNormalizedAttr(
  attributes: Readonly<Record<string, unknown>>,
  targetKey: string,
): { rawKey: string; value: string } | null {
  const normTarget = normalizeText(targetKey).trim();
  if (!normTarget) return null;
  for (const [k, v] of Object.entries(attributes)) {
    if (normalizeText(k).trim() === normTarget) {
      if (v === null || v === undefined) return null;
      const str = typeof v === 'string' ? v.trim() : String(v);
      return str ? { rawKey: k, value: str } : null;
    }
  }
  return null;
}

/** Plain words with single spaces, so that punctuation around a word does not matter. */
const asWords = (text: string) =>
  normalizeText(text)
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/** Whole words only: a text that says "unsealed" does not say "sealed". */
const says = (text: string, words: string) => ` ${text} `.includes(` ${words} `);

/**
 * Deterministically evaluates a single investigator-defined custom rule without executing
 * arbitrary user code (structured declarative rule templates only).
 */
export function evaluateCustomRule(
  rule: CustomRuleDefinitionInput,
  input: ContradictionAnalysisInput,
): DetectedInconsistencyCandidate[] {
  if (!rule.enabled) return [];

  const ruleId = `custom.${rule.id}`;
  const fpGuidance =
    rule.falsePositiveGuidance.trim() ||
    'You wrote this rule yourself. Read both records before deciding.';
  const findings: DetectedInconsistencyCandidate[] = [];

  switch (rule.ruleKind) {
    case 'entity_attribute_conflict': {
      const entityType = rule.config.entityType ?? 'all';
      const matchKey = rule.config.matchAttribute?.trim() ?? '';
      const compareKey = rule.config.compareAttribute?.trim() ?? '';
      if (!matchKey || !compareKey) return [];

      const scoped = input.entities.filter(
        (e) => entityType === 'all' || e.entityType === entityType,
      );

      const groups = new Map<string, Array<(typeof scoped)[number]>>();
      for (const ent of scoped) {
        const matchVal = getNormalizedAttr(ent.attributes, matchKey);
        if (!matchVal) continue;
        const normVal = normalizeText(matchVal.value);
        const list = groups.get(normVal) ?? [];
        list.push(ent);
        groups.set(normVal, list);
      }

      for (const [sharedVal, group] of groups) {
        if (group.length < 2) continue;
        for (let i = 0; i < group.length; i += 1) {
          const a = group[i]!;
          const cmpA = getNormalizedAttr(a.attributes, compareKey);
          if (!cmpA) continue;
          for (let j = i + 1; j < group.length; j += 1) {
            const b = group[j]!;
            const cmpB = getNormalizedAttr(b.attributes, compareKey);
            if (!cmpB) continue;
            if (normalizeText(cmpA.value) === normalizeText(cmpB.value)) continue;

            findings.push({
              fingerprint: buildInconsistencyFingerprint(ruleId, [a.id, b.id], compareKey),
              ruleId,
              ruleName: rule.name,
              ruleCategory: 'custom',
              severity: rule.severity,
              summary: `${rule.name}: "${a.name}" and "${b.name}" do not agree on ${compareKey}`,
              explanation: `Both have ${matchKey} "${sharedVal}", but ${compareKey} is "${cmpA.value}" in one and "${cmpB.value}" in the other.`,
              falsePositiveConsiderations: fpGuidance,
              affectedRecords: [
                { recordType: 'entity', recordId: a.id, label: a.name, sublabel: a.entityType },
                { recordType: 'entity', recordId: b.id, label: b.name, sublabel: b.entityType },
              ],
              differingFields: [
                {
                  field: compareKey,
                  recordALabel: a.name,
                  valueA: cmpA.value,
                  recordBLabel: b.name,
                  valueB: cmpB.value,
                },
              ],
              supportingEvidenceIds: Array.from(
                new Set([...a.linkedEvidenceIds, ...b.linkedEvidenceIds]),
              ).sort(),
            });
          }
        }
      }
      break;
    }

    case 'entity_missing_attribute': {
      const entityType = rule.config.entityType ?? 'all';
      const requiredKey = rule.config.requiredAttribute?.trim() ?? '';
      if (!requiredKey) return [];

      for (const ent of input.entities) {
        if (entityType !== 'all' && ent.entityType !== entityType) continue;
        const found = getNormalizedAttr(ent.attributes, requiredKey);
        if (found) continue;

        findings.push({
          fingerprint: buildInconsistencyFingerprint(ruleId, [ent.id], requiredKey),
          ruleId,
          ruleName: rule.name,
          ruleCategory: 'custom',
          severity: rule.severity,
          summary: `${rule.name}: "${ent.name}" has no ${requiredKey}`,
          explanation: `Your rule says every record of this kind needs ${requiredKey}.`,
          falsePositiveConsiderations: fpGuidance,
          affectedRecords: [
            { recordType: 'entity', recordId: ent.id, label: ent.name, sublabel: ent.entityType },
          ],
          differingFields: [
            {
              field: requiredKey,
              recordALabel: ent.name,
              valueA: 'Not filled in',
              recordBLabel: 'Your rule',
              valueB: 'Must be filled in',
            },
          ],
          supportingEvidenceIds: [...ent.linkedEvidenceIds].sort(),
        });
      }
      break;
    }

    case 'event_date_window_conflict': {
      const cat = rule.config.eventCategory ?? 'all';
      const minMs = rule.config.minDate ? Date.parse(`${rule.config.minDate}T00:00:00.000Z`) : NaN;
      const maxMs = rule.config.maxDate ? Date.parse(`${rule.config.maxDate}T23:59:59.999Z`) : NaN;
      const reqEv = Boolean(rule.config.requireSupportingEvidence);

      for (const ev of input.events) {
        if (cat !== 'all' && ev.category !== cat) continue;
        const startMs = ev.startTimestamp ? Date.parse(ev.startTimestamp) : NaN;
        const reasons: string[] = [];
        const diffs: DifferingFieldComparison[] = [];

        if (!Number.isNaN(startMs)) {
          if (!Number.isNaN(minMs) && startMs < minMs) {
            reasons.push(`It happened before ${rule.config.minDate}.`);
            diffs.push({
              field: 'time',
              recordALabel: ev.title,
              valueA: whenOf(ev),
              recordBLabel: 'Earliest allowed',
              valueB: rule.config.minDate!,
            });
          }
          if (!Number.isNaN(maxMs) && startMs > maxMs) {
            reasons.push(`It happened after ${rule.config.maxDate}.`);
            diffs.push({
              field: 'time',
              recordALabel: ev.title,
              valueA: whenOf(ev),
              recordBLabel: 'Latest allowed',
              valueB: rule.config.maxDate!,
            });
          }
        }

        if (reqEv && ev.supportingEvidenceIds.length === 0) {
          reasons.push('No evidence is linked to it.');
          diffs.push({
            field: 'supporting_evidence',
            recordALabel: ev.title,
            valueA: 'None',
            recordBLabel: 'Your rule',
            valueB: '>= 1 evidence citation',
          });
        }

        if (reasons.length === 0) continue;

        findings.push({
          fingerprint: buildInconsistencyFingerprint(ruleId, [ev.id], reasons.join(';')),
          ruleId,
          ruleName: rule.name,
          ruleCategory: 'custom',
          severity: rule.severity,
          summary: `${rule.name}: "${ev.title}"`,
          explanation: reasons.join(' '),
          falsePositiveConsiderations: fpGuidance,
          affectedRecords: [
            { recordType: 'event', recordId: ev.id, label: ev.title, sublabel: ev.category },
          ],
          differingFields: diffs,
          supportingEvidenceIds: [...ev.supportingEvidenceIds].sort(),
        });
      }
      break;
    }

    case 'keyword_cooccurrence_conflict': {
      const termA = asWords(rule.config.termA ?? '');
      const termB = asWords(rule.config.termB ?? '');
      const subject = asWords(rule.config.subjectKeyword ?? '');
      if (!termA || !termB) return [];

      interface TextCorpusDoc {
        recordType: AffectedRecordRef['recordType'];
        recordId: string;
        label: string;
        sublabel?: string;
        text: string;
        evidenceIds: string[];
      }

      const corpus: TextCorpusDoc[] = [
        ...input.evidence.map((ev) => ({
          recordType: 'evidence' as const,
          recordId: ev.id,
          label: ev.title,
          sublabel: ev.evidenceType,
          text: asWords([ev.title, ev.description, ev.notes, ...ev.extractedTexts].join(' ')),
          evidenceIds: [ev.id],
        })),
        ...input.events.map((ev) => ({
          recordType: 'event' as const,
          recordId: ev.id,
          label: ev.title,
          sublabel: ev.category,
          text: asWords([ev.title, ev.description, ev.notes, ev.location ?? ''].join(' ')),
          evidenceIds: [...ev.supportingEvidenceIds],
        })),
        ...input.notes.map((n) => ({
          recordType: 'note' as const,
          recordId: n.id,
          label: n.title,
          sublabel: n.epistemicLabel,
          text: asWords(`${n.title} ${n.content}`),
          evidenceIds: [],
        })),
      ];

      const matchesA = corpus.filter(
        (doc) => says(doc.text, termA) && (!subject || says(doc.text, subject)),
      );
      const matchesB = corpus.filter(
        (doc) => says(doc.text, termB) && (!subject || says(doc.text, subject)),
      );

      const seenPairs = new Set<string>();
      for (const a of matchesA) {
        for (const b of matchesB) {
          if (a.recordId === b.recordId && a.recordType === b.recordType) continue;
          const pairKey = buildInconsistencyFingerprint(
            ruleId,
            [`${a.recordType}:${a.recordId}`, `${b.recordType}:${b.recordId}`],
            `${termA}|${termB}`,
          );
          if (seenPairs.has(pairKey)) continue;
          seenPairs.add(pairKey);

          findings.push({
            fingerprint: pairKey,
            ruleId,
            ruleName: rule.name,
            ruleCategory: 'custom',
            severity: rule.severity,
            summary: `${rule.name}: "${a.label}" says "${rule.config.termA}", "${b.label}" says "${rule.config.termB}"`,
            explanation: `${
              subject ? `Both mention "${rule.config.subjectKeyword}". ` : ''
            }Read the words around "${rule.config.termA}" and "${rule.config.termB}" in the two texts.`,
            falsePositiveConsiderations: fpGuidance,
            affectedRecords: [
              { recordType: a.recordType, recordId: a.recordId, label: a.label, sublabel: a.sublabel },
              { recordType: b.recordType, recordId: b.recordId, label: b.label, sublabel: b.sublabel },
            ],
            differingFields: [
              {
                field: 'wording',
                recordALabel: a.label,
                valueA: `Says "${rule.config.termA}"`,
                recordBLabel: b.label,
                valueB: `Says "${rule.config.termB}"`,
              },
            ],
            supportingEvidenceIds: Array.from(new Set([...a.evidenceIds, ...b.evidenceIds])).sort(),
          });
        }
      }
      break;
    }
  }

  return findings;
}
