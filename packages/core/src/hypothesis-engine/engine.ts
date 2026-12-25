import type { HypothesisRevisionRecord } from '@obscura/shared';
import { computeAuditDiff } from '../audit-engine/index.js';
import type {
  BuildRevisionParams,
  CaseEvidenceSummaryInput,
  ComparisonMatrixCell,
  ComparisonMatrixRow,
  EvidenceDiagnosticity,
  EpistemicHygieneWarning,
  HypothesisComparisonColumn,
  HypothesisComparisonMatrix,
  HypothesisEvaluationInput,
  HypothesisEvidenceBalance,
  HypothesisStructuralDiagnostic,
} from './types.js';

const BALANCE_LABELS: Record<HypothesisEvidenceBalance, string> = {
  untested: 'Untested (No Linked Evidence)',
  corroborated_uncontested: 'Supported Without Contradictions',
  contested: 'Contested (Both Supporting & Contradicting Evidence)',
  challenged_only: 'Challenged Only (Contradicting Evidence Present)',
  contextual_only: 'Contextual Evidence Only',
};

const DIAGNOSTICITY_SORT_RANK: Record<EvidenceDiagnosticity, number> = {
  diagnostic: 0,
  partial_coverage: 1,
  shared_contradicting: 2,
  shared_consistent: 3,
  single_hypothesis: 4,
};

/**
 * Evaluates a single hypothesis's structural evidence balance and epistemic hygiene.
 *
 * Strictly avoids fabricating numerical probabilities or statistical certainty scores;
 * all outputs are transparent structural counts and qualitative observations.
 */
export function evaluateHypothesisStructure(
  hypothesis: HypothesisEvaluationInput,
  totalActiveHypothesesInCase = 1,
): HypothesisStructuralDiagnostic {
  const supportingCount = hypothesis.evidenceLinks.filter((e) => e.stance === 'supports').length;
  const contradictingCount = hypothesis.evidenceLinks.filter(
    (e) => e.stance === 'contradicts',
  ).length;
  const contextualCount = hypothesis.evidenceLinks.filter((e) => e.stance === 'contextual').length;
  const totalLinkedEvidence = hypothesis.evidenceLinks.length;

  let balance: HypothesisEvidenceBalance;
  if (totalLinkedEvidence === 0) {
    balance = 'untested';
  } else if (supportingCount > 0 && contradictingCount > 0) {
    balance = 'contested';
  } else if (supportingCount > 0 && contradictingCount === 0) {
    balance = 'corroborated_uncontested';
  } else if (contradictingCount > 0) {
    balance = 'challenged_only';
  } else {
    balance = 'contextual_only';
  }

  const warnings: EpistemicHygieneWarning[] = [];

  if (hypothesis.status === 'supported' && supportingCount === 0) {
    warnings.push({
      code: 'supported_without_evidence',
      severity: 'warning',
      message:
        'Hypothesis status is marked "supported" while zero supporting evidence records are linked.',
    });
  }

  if (hypothesis.status === 'supported' && contradictingCount > 0) {
    warnings.push({
      code: 'supported_with_contradictions',
      severity: 'warning',
      message: `${contradictingCount} contradicting evidence record(s) remain linked while status is "supported". Confirm counter-evidence is explicitly addressed.`,
    });
  }

  if (contradictingCount > 0 && hypothesis.investigatorAssessment.trim().length === 0) {
    warnings.push({
      code: 'contradictions_unaddressed',
      severity: 'warning',
      message:
        'Contradicting evidence is linked, but the Investigator Assessment field is currently empty.',
    });
  }

  if (hypothesis.assumptions.length > 0) {
    warnings.push({
      code: 'unverified_assumptions',
      severity: 'info',
      message: `Relies on ${hypothesis.assumptions.length} explicit assumption(s); invalidating any key assumption weakens this explanation.`,
    });
  }

  if (hypothesis.unresolvedQuestions.length > 0) {
    warnings.push({
      code: 'open_questions',
      severity: 'info',
      message: `${hypothesis.unresolvedQuestions.length} unresolved investigative question(s) remain open.`,
    });
  }

  if (totalActiveHypothesesInCase <= 1 && hypothesis.status !== 'archived') {
    warnings.push({
      code: 'single_hypothesis_bias',
      severity: 'info',
      message:
        'Only one active hypothesis exists in this case. Consider documenting at least one competing alternative explanation to guard against confirmation bias.',
    });
  }

  if (hypothesis.epistemicCategory === 'verified' && hypothesis.status !== 'archived') {
    warnings.push({
      code: 'non_hypothesis_epistemic_label',
      severity: 'warning',
      message:
        'Epistemic category is set to "verified". Confirm this statement is directly corroborated primary fact rather than an unverified inference.',
    });
  }

  return {
    hypothesisId: hypothesis.id,
    supportingCount,
    contradictingCount,
    contextualCount,
    totalLinkedEvidence,
    assumptionCount: hypothesis.assumptions.length,
    unresolvedQuestionCount: hypothesis.unresolvedQuestions.length,
    linkedEntityCount: hypothesis.relatedEntityIds.length,
    linkedEventCount: hypothesis.relatedEventIds.length,
    balance,
    balanceLabel: BALANCE_LABELS[balance],
    warnings,
  };
}

/**
 * Builds an Analysis of Competing Hypotheses (ACH) structural comparison matrix.
 *
 * Rows represent evidence items mapped across the compared hypotheses; columns represent
 * competing hypotheses. Rows are classified by structural diagnosticity (whether the evidence
 * discriminates between competing explanations vs. being equally consistent with all of them)
 * and sorted so the most diagnostic evidence appears at the top.
 *
 * Complexity:
 * - Time: O(H * E_links + R log R) where H is hypotheses and R is distinct mapped evidence items.
 * - Space: O(R * H).
 */
export function buildHypothesisComparisonMatrix(
  hypotheses: readonly HypothesisEvaluationInput[],
  allCaseEvidence: readonly CaseEvidenceSummaryInput[] = [],
): HypothesisComparisonMatrix {
  const activeCount = hypotheses.filter((h) => h.status !== 'archived').length;

  const columns: HypothesisComparisonColumn[] = hypotheses.map((h) => ({
    id: h.id,
    title: h.title,
    status: h.status,
    epistemicCategory: h.epistemicCategory,
    diagnostic: evaluateHypothesisStructure(h, Math.max(activeCount, hypotheses.length)),
  }));

  // Collect all distinct evidence records linked to any compared hypothesis
  const evidenceMeta = new Map<
    string,
    { title: string; evidenceType: CaseEvidenceSummaryInput['evidenceType']; originalFilename: string | null }
  >();
  const linkLookup = new Map<string, Map<string, ComparisonMatrixCell>>();

  for (const h of hypotheses) {
    for (const link of h.evidenceLinks) {
      if (!evidenceMeta.has(link.evidenceId)) {
        evidenceMeta.set(link.evidenceId, {
          title: link.title,
          evidenceType: link.evidenceType,
          originalFilename: link.originalFilename,
        });
      }
      let perHyp = linkLookup.get(link.evidenceId);
      if (!perHyp) {
        perHyp = new Map();
        linkLookup.set(link.evidenceId, perHyp);
      }
      perHyp.set(h.id, { stance: link.stance, notes: link.notes });
    }
  }

  const rows: ComparisonMatrixRow[] = [];

  for (const [evidenceId, meta] of evidenceMeta) {
    const perHyp = linkLookup.get(evidenceId)!;
    const cells: Record<string, ComparisonMatrixCell> = {};
    const supportingHypothesisIds: string[] = [];
    const contradictingHypothesisIds: string[] = [];
    const contextualHypothesisIds: string[] = [];

    for (const h of hypotheses) {
      const cell = perHyp.get(h.id) ?? { stance: null, notes: '' };
      cells[h.id] = cell;
      if (cell.stance === 'supports') supportingHypothesisIds.push(h.id);
      else if (cell.stance === 'contradicts') contradictingHypothesisIds.push(h.id);
      else if (cell.stance === 'contextual') contextualHypothesisIds.push(h.id);
    }

    const linkedCount =
      supportingHypothesisIds.length +
      contradictingHypothesisIds.length +
      contextualHypothesisIds.length;

    let diagnosticity: EvidenceDiagnosticity;
    let diagnosticExplanation: string;

    if (hypotheses.length < 2 || linkedCount <= 1) {
      diagnosticity = 'single_hypothesis';
      diagnosticExplanation =
        hypotheses.length < 2
          ? 'Add another competing hypothesis to evaluate diagnosticity across alternatives.'
          : 'Currently evaluated against only one hypothesis; assess its stance against competing hypotheses.';
    } else if (supportingHypothesisIds.length > 0 && contradictingHypothesisIds.length > 0) {
      diagnosticity = 'diagnostic';
      diagnosticExplanation = `High structural diagnosticity: supports ${supportingHypothesisIds.length} hypothesis(es) while contradicting ${contradictingHypothesisIds.length} competing alternative(s).`;
    } else if (
      supportingHypothesisIds.length === hypotheses.length &&
      contradictingHypothesisIds.length === 0
    ) {
      diagnosticity = 'shared_consistent';
      diagnosticExplanation =
        'Consistent with all compared hypotheses; provides background context but does not differentiate between them.';
    } else if (contradictingHypothesisIds.length === hypotheses.length) {
      diagnosticity = 'shared_contradicting';
      diagnosticExplanation =
        'Contradicts all compared hypotheses; consider formulating a new alternative explanation or re-verifying source reliability.';
    } else {
      diagnosticity = 'partial_coverage';
      diagnosticExplanation = `Evaluated against ${linkedCount} of ${hypotheses.length} compared hypotheses without opposing stances yet.`;
    }

    rows.push({
      evidenceId,
      evidenceTitle: meta.title,
      evidenceType: meta.evidenceType,
      originalFilename: meta.originalFilename,
      diagnosticity,
      diagnosticExplanation,
      supportingHypothesisIds,
      contradictingHypothesisIds,
      contextualHypothesisIds,
      cells,
    });
  }

  rows.sort((a, b) => {
    const rankDiff =
      DIAGNOSTICITY_SORT_RANK[a.diagnosticity] - DIAGNOSTICITY_SORT_RANK[b.diagnosticity];
    if (rankDiff !== 0) return rankDiff;
    const contraDiff = b.contradictingHypothesisIds.length - a.contradictingHypothesisIds.length;
    if (contraDiff !== 0) return contraDiff;
    return a.evidenceTitle.localeCompare(b.evidenceTitle);
  });

  const unmappedCaseEvidenceCount = allCaseEvidence.filter((e) => !evidenceMeta.has(e.id)).length;

  return {
    columns,
    rows,
    summary: {
      comparedHypothesesCount: hypotheses.length,
      mappedEvidenceCount: rows.length,
      diagnosticEvidenceCount: rows.filter((r) => r.diagnosticity === 'diagnostic').length,
      sharedConsistentCount: rows.filter((r) => r.diagnosticity === 'shared_consistent').length,
      unmappedCaseEvidenceCount,
      epistemicNotice:
        'Comparison reflects analyst-recorded evidence stances and structural diagnosticity only. OBSCURA does not compute artificial confidence percentages or declare truth.',
    },
  };
}

/**
 * Appends a structured, diff-backed revision entry to a hypothesis's revision history.
 */
export function buildHypothesisRevisionEntry(
  params: BuildRevisionParams,
): HypothesisRevisionRecord {
  const version = (params.previousRevisions[params.previousRevisions.length - 1]?.version ?? 0) + 1;
  const diffs = computeAuditDiff(params.beforeState, params.afterState);
  const changedFields = diffs.map((d) => d.field);

  const summary =
    params.explicitSummary?.trim() ||
    (params.beforeState === null
      ? 'Initial hypothesis recorded'
      : changedFields.length > 0
        ? `Updated ${changedFields.join(', ')}`
        : 'Hypothesis metadata updated');

  return {
    version,
    timestamp: params.timestamp ?? new Date().toISOString(),
    actorId: params.actorId,
    actorName: params.actorName,
    summary,
    changedFields,
    snapshot: { ...params.snapshot },
  };
}
