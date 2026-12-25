import { useMemo, useState } from 'react';
import {
  buildHypothesisComparisonMatrix,
  type EvidenceDiagnosticity,
} from '@obscura/core';
import {
  formatCategoryLabel,
  type HypothesisEvidenceStance,
  type HypothesisRecord,
  type SupportingEvidenceRef,
} from '@obscura/shared';
import { Badge, EmptyState, EpistemicBadge, NoticeBanner, Panel } from '@obscura/ui';
import { Info, Scale } from 'lucide-react';

interface HypothesisComparisonMatrixViewProps {
  hypotheses: HypothesisRecord[];
  availableEvidence: SupportingEvidenceRef[];
  onSelectHypothesis: (hypothesisId: string) => void;
}

function diagnosticityMeta(kind: EvidenceDiagnosticity): {
  label: string;
  tone: 'warning' | 'violet' | 'danger' | 'neutral' | 'info';
} {
  switch (kind) {
    case 'diagnostic':
      return { label: 'DIAGNOSTIC', tone: 'warning' };
    case 'partial_coverage':
      return { label: 'PARTIAL', tone: 'info' };
    case 'shared_contradicting':
      return { label: 'CHALLENGES ALL', tone: 'danger' };
    case 'shared_consistent':
      return { label: 'SHARED CONSISTENT', tone: 'neutral' };
    case 'single_hypothesis':
      return { label: 'SINGLE HYPOTHESIS', tone: 'neutral' };
  }
}

function stanceBadgeStyle(stance: HypothesisEvidenceStance | null): {
  label: string;
  cls: string;
} {
  switch (stance) {
    case 'supports':
      return {
        label: 'Supports',
        cls: 'border-[#38B58B]/45 bg-[#38B58B]/14 text-[#7ADBB7]',
      };
    case 'contradicts':
      return {
        label: 'Contradicts',
        cls: 'border-[#E46B76]/50 bg-[#E46B76]/14 text-[#F59DA5]',
      };
    case 'contextual':
      return {
        label: 'Contextual',
        cls: 'border-[#6C9BF2]/45 bg-[#6C9BF2]/14 text-[#9DC1FA]',
      };
    default:
      return {
        label: 'Not evaluated',
        cls: 'border-[#232C3D] bg-[#10151E] text-[#6F7D94]',
      };
  }
}

export function HypothesisComparisonMatrixView({
  hypotheses,
  availableEvidence,
  onSelectHypothesis,
}: HypothesisComparisonMatrixViewProps) {
  const [excludedIds, setExcludedIds] = useState<Set<string>>(new Set());

  const compared = useMemo(
    () => hypotheses.filter((h) => !excludedIds.has(h.id)),
    [hypotheses, excludedIds],
  );

  const matrix = useMemo(
    () => buildHypothesisComparisonMatrix(compared, availableEvidence),
    [compared, availableEvidence],
  );

  const toggleInclude = (id: string) => {
    setExcludedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  if (hypotheses.length === 0) {
    return (
      <EmptyState
        compact
        icon={<Scale className="h-5 w-5" />}
        title="No hypotheses to compare"
        description="Formulate at least two competing hypotheses and evaluate supporting or contradicting evidence to populate the Analysis of Competing Hypotheses (ACH) matrix."
      />
    );
  }

  return (
    <div className="space-y-4">
      <NoticeBanner
        tone="epistemic"
        title="Analysis of Competing Hypotheses (ACH) — No Fabricated Confidence Scores"
        icon={<Info className="h-4 w-4" />}
      >
        {matrix.summary.epistemicNotice} Evidence is highlighted as <strong>DIAGNOSTIC</strong> when
        it differentiates competing explanations (supporting one while contradicting another).
      </NoticeBanner>

      {/* Column Selection + Unified Summary Strip */}
      <Panel
        title="Compared Hypotheses"
        subtitle="Toggle columns to isolate specific competing explanations side by side."
      >
        <div className="space-y-3.5">
          <div className="flex flex-wrap gap-2">
            {hypotheses.map((h) => {
              const included = !excludedIds.has(h.id);
              return (
                <button
                  key={h.id}
                  type="button"
                  onClick={() => toggleInclude(h.id)}
                  className={`inline-flex items-center gap-2 rounded-[6px] border px-3 py-1.5 text-xs transition-colors cursor-pointer ${
                    included
                      ? 'border-[#6C9BF2]/70 bg-[#19253B] text-[#F1F3F6]'
                      : 'border-[#252E3F] bg-[#0F141C] text-[#7D8BA1] hover:border-[#394760]'
                  }`}
                >
                  <span
                    className={`h-2 w-2 rounded-full ${included ? 'bg-[#6C9BF2]' : 'bg-[#46536A]'}`}
                  />
                  <span dir="auto" className="font-medium truncate max-w-[260px]">
                    {h.title}
                  </span>
                  <span className="font-mono text-[10.5px] text-[#98A6BC]">
                    +{h.evidenceLinks.filter((e) => e.stance === 'supports').length} / -
                    {h.evidenceLinks.filter((e) => e.stance === 'contradicts').length}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 pt-3 border-t border-[#1F2736] text-xs">
            <span>
              <strong className="font-mono text-[#F1F3F6] tabular-nums">
                {matrix.summary.comparedHypothesesCount}
              </strong>{' '}
              <span className="text-[#8B98AE]">compared</span>
            </span>
            <span>
              <strong className="font-mono text-[#98BDF8] tabular-nums">
                {matrix.summary.mappedEvidenceCount}
              </strong>{' '}
              <span className="text-[#8B98AE]">mapped evidence</span>
            </span>
            <span>
              <strong className="font-mono text-[#F0C479] tabular-nums">
                {matrix.summary.diagnosticEvidenceCount}
              </strong>{' '}
              <span className="text-[#8B98AE]">diagnostic items</span>
            </span>
            <span>
              <strong className="font-mono text-[#B4C0D2] tabular-nums">
                {matrix.summary.sharedConsistentCount}
              </strong>{' '}
              <span className="text-[#8B98AE]">shared consistent</span>
            </span>
            <span>
              <strong className="font-mono text-[#C3B8FC] tabular-nums">
                {matrix.summary.unmappedCaseEvidenceCount}
              </strong>{' '}
              <span className="text-[#8B98AE]">unmapped case evidence</span>
            </span>
          </div>
        </div>
      </Panel>

      {/* ACH Evidence-vs-Hypotheses Grid with Sticky Evidence Column */}
      <Panel
        title="Evidence-to-Hypothesis Diagnosticity Matrix"
        subtitle="Rows sorted by structural diagnosticity: discriminating evidence appears first."
        noPadding
      >
        {compared.length === 0 ? (
          <p className="p-5 text-xs text-[#808DA3]">
            Select at least one hypothesis above to render the comparison matrix.
          </p>
        ) : matrix.rows.length === 0 ? (
          <div className="p-4">
            <EmptyState
              compact
              icon={<Scale className="h-5 w-5" />}
              title="No evidence linked to selected hypotheses yet"
              description="Open a hypothesis in the Board view and link supporting, contradicting, or contextual evidence items to populate this comparison grid."
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[780px]">
              <thead>
                <tr className="border-b border-[#222B3B] bg-[#10151E]">
                  <th className="sticky left-0 z-10 bg-[#10151E] py-3.5 px-4 w-80 align-top border-r border-[#1F2736]">
                    <span className="text-xs font-semibold text-[#A9B4C4]">
                      Evidence Item &amp; Diagnosticity
                    </span>
                  </th>
                  {matrix.columns.map((col) => (
                    <th key={col.id} className="py-3.5 px-4 align-top border-l border-[#1E2634] min-w-[210px]">
                      <button
                        type="button"
                        onClick={() => onSelectHypothesis(col.id)}
                        className="text-left group cursor-pointer"
                      >
                        <p
                          dir="auto"
                          className="text-[13px] font-semibold text-[#F1F3F6] group-hover:text-[#98BDF8] transition-colors"
                        >
                          {col.title}
                        </p>
                        <div className="mt-2 flex flex-wrap items-center gap-1.5">
                          <EpistemicBadge category={col.epistemicCategory} compact />
                          <Badge tone="neutral">{col.status.replace('_', ' ')}</Badge>
                        </div>
                        <p className="mt-2 font-mono text-[11px] text-[#8B98AE]">
                          <span className="text-[#6FD6B2]">+{col.diagnostic.supportingCount}</span> ·{' '}
                          <span className="text-[#F3969E]">-{col.diagnostic.contradictingCount}</span> ·{' '}
                          <span>{col.diagnostic.contextualCount} contextual</span>
                        </p>
                      </button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1E2634]">
                {matrix.rows.map((row) => {
                  const diag = diagnosticityMeta(row.diagnosticity);
                  const isDiag = row.diagnosticity === 'diagnostic';
                  return (
                    <tr
                      key={row.evidenceId}
                      className={
                        isDiag
                          ? 'bg-[#191610] hover:bg-[#1F1B13]'
                          : 'bg-[#121720] hover:bg-[#171E2B]'
                      }
                    >
                      <td
                        className={`sticky left-0 z-10 py-3.5 px-4 align-top border-r border-[#1F2736] ${
                          isDiag ? 'bg-[#191610]' : 'bg-[#121720]'
                        }`}
                      >
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge tone={diag.tone} dot={isDiag} mono>
                            {diag.label}
                          </Badge>
                          <Badge tone="neutral">{formatCategoryLabel(row.evidenceType)}</Badge>
                        </div>
                        <p dir="auto" className="mt-2 text-[13px] font-medium text-[#F1F3F6]">
                          {row.evidenceTitle}
                        </p>
                        <p className="mt-1 text-[11.5px] leading-snug text-[#8D9AB0]">
                          {row.diagnosticExplanation}
                        </p>
                      </td>

                      {matrix.columns.map((col) => {
                        const cell = row.cells[col.id] ?? { stance: null, notes: '' };
                        const st = stanceBadgeStyle(cell.stance);
                        return (
                          <td
                            key={col.id}
                            className="py-3.5 px-4 align-top border-l border-[#1E2634]"
                          >
                            <span
                              className={`inline-block rounded-[5px] border px-2 py-0.5 text-[11.5px] font-medium ${st.cls}`}
                            >
                              {st.label}
                            </span>
                            {cell.notes && (
                              <p
                                dir="auto"
                                className="mt-2 text-xs leading-relaxed text-[#B2BED0]"
                              >
                                {cell.notes}
                              </p>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
}
