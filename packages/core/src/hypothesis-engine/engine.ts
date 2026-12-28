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
  untested: 'No evidence yet',
  corroborated_uncontested: 'Evidence for, none against',
  contested: 'Evidence for and against',
  challenged_only: 'Only evidence against',
  contextual_only: 'Only background evidence',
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
        'You marked this theory as backed, but no evidence for it is linked.',
    });
  }

  if (hypothesis.status === 'supported' && contradictingCount > 0) {
    warnings.push({
      code: 'supported_with_contradictions',
      severity: 'warning',
      message: `You marked this theory as backed, but ${contradictingCount === 1 ? 'one item of evidence speaks' : `${contradictingCount} items of evidence speak`} against it. Say why in your view.`,
    });
  }

  if (contradictingCount > 0 && hypothesis.investigatorAssessment.trim().length === 0) {
    warnings.push({
      code: 'contradictions_unaddressed',
      severity: 'warning',
      message:
        'There is evidence against this theory, but you have not written what you make of it.',
    });
  }

  if (hypothesis.assumptions.length > 0) {
    warnings.push({
      code: 'unverified_assumptions',
      severity: 'info',
      message: `It takes ${hypothesis.assumptions.length === 1 ? 'one thing' : `${hypothesis.assumptions.length} things`} for granted. If one turns out wrong, the theory weakens.`,
    });
  }

  if (hypothesis.unresolvedQuestions.length > 0) {
    warnings.push({
      code: 'open_questions',
      severity: 'info',
      message: `${hypothesis.unresolvedQuestions.length === 1 ? 'One question is' : `${hypothesis.unresolvedQuestions.length} questions are`} still open.`,
    });
  }

  if (totalActiveHypothesesInCase <= 1 && hypothesis.status !== 'archived') {
    warnings.push({
      code: 'single_hypothesis_bias',
      severity: 'info',
      message:
        'This is the only theory in the case. Add another explanation, so that you test it against something.',
    });
  }

  if (hypothesis.epistemicCategory === 'verified' && hypothesis.status !== 'archived') {
    warnings.push({
      code: 'non_hypothesis_epistemic_label',
      severity: 'warning',
      message:
        'It is marked as a verified fact. Make sure the evidence shows it directly.',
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
          ? 'Add another theory to see whether this tells them apart.'
          : 'Judged for one theory only. What does it say about the others?';
    } else if (supportingHypothesisIds.length > 0 && contradictingHypothesisIds.length > 0) {
      diagnosticity = 'diagnostic';
      diagnosticExplanation = 'Speaks for one theory and against another, so it helps you choose.';
    } else if (
      supportingHypothesisIds.length === hypotheses.length &&
      contradictingHypothesisIds.length === 0
    ) {
      diagnosticity = 'shared_consistent';
      diagnosticExplanation =
        'Fits every theory, so it does not help you choose.';
    } else if (contradictingHypothesisIds.length === hypotheses.length) {
      diagnosticity = 'shared_contradicting';
      diagnosticExplanation =
        'Speaks against every theory. Check the source, or look for another explanation.';
    } else {
      diagnosticity = 'partial_coverage';
      diagnosticExplanation = `Judged for ${linkedCount} of ${hypotheses.length} theories so far.`;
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
        'This shows how you judged the evidence. Obscura does not work out how likely a theory is.',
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
      ? 'First version'
      : changedFields.length > 0
        ? `Updated ${changedFields.join(', ')}`
        : 'Saved again without changes');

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
