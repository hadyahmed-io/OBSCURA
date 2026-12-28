import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, Minus, X } from 'lucide-react';
import { buildHypothesisComparisonMatrix } from '@obscura/core';
import type {
  HypothesisEvidenceStance,
  HypothesisRecord,
  SupportingEvidenceRef,
} from '@obscura/shared';
import { Checkbox, cn, Panel } from '@obscura/ui';
import { STANCE_LABELS, THEORY_STATUS_LABELS } from '../../lib/labels.js';
import { plural } from '../../lib/presenters.js';

export function StanceMark({ stance }: { stance: HypothesisEvidenceStance }) {
  const Icon = stance === 'supports' ? Check : stance === 'contradicts' ? X : Minus;
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center gap-1.5 text-sm font-semibold',
        stance === 'supports' ? 'text-ok' : stance === 'contradicts' ? 'text-bad' : 'text-soft',
      )}
    >
      <Icon aria-hidden="true" className="h-4 w-4" />
      {STANCE_LABELS[stance]}
    </span>
  );
}

/** Every item of judged evidence against every theory. What tells them apart comes first. */
export function HypothesisComparisonMatrixView({
  investigationId,
  hypotheses,
  availableEvidence,
  onSelectHypothesis,
}: {
  investigationId: string;
  hypotheses: HypothesisRecord[];
  availableEvidence: SupportingEvidenceRef[];
  onSelectHypothesis: (hypothesisId: string) => void;
}) {
  const [left, setLeft] = useState<ReadonlySet<string>>(
    () => new Set(hypotheses.filter((h) => h.status === 'archived').map((h) => h.id)),
  );
  const compared = useMemo(() => hypotheses.filter((h) => !left.has(h.id)), [hypotheses, left]);
  const matrix = useMemo(
    () => buildHypothesisComparisonMatrix(compared, availableEvidence),
    [availableEvidence, compared],
  );
  const telling = matrix.summary.diagnosticEvidenceCount;

  return (
    <div className="space-y-4">
      <fieldset>
        <legend className="mb-1.5 text-sm font-semibold">Compare</legend>
        <div className="flex flex-wrap gap-x-6 gap-y-2">
          {hypotheses.map((h) => (
            <Checkbox
              key={h.id}
              checked={!left.has(h.id)}
              onChange={(on) =>
                setLeft((prev) => {
                  const next = new Set(prev);
                  if (on) next.delete(h.id);
                  else next.add(h.id);
                  return next;
                })
              }
              label={<span dir="auto">{h.title}</span>}
            />
          ))}
        </div>
      </fieldset>

      {compared.length === 0 ? (
        <p className="py-6 text-sm text-soft">Choose at least one theory.</p>
      ) : matrix.rows.length === 0 ? (
        <p className="max-w-[65ch] py-6 text-sm text-soft">
          No evidence is linked to these theories yet. Open one and say which evidence speaks for or
          against it.
        </p>
      ) : (
        <>
          <p className="max-w-[70ch] text-sm text-soft">
            {telling === 0
              ? 'No evidence speaks for one of these theories and against another yet.'
              : `${plural(telling, 'item')} of evidence can tell these theories apart, listed first.`}
            {matrix.summary.unmappedCaseEvidenceCount > 0 &&
              ` ${plural(matrix.summary.unmappedCaseEvidenceCount, 'item is', 'items are')} not linked to any of them.`}{' '}
            {matrix.summary.epistemicNotice}
          </p>
          <Panel noPadding>
            <div
              tabIndex={0}
              role="region"
              aria-label="Evidence for and against each theory"
              className="overflow-x-auto focus-visible:-outline-offset-2"
            >
              <table
                className="w-full border-collapse text-left"
                style={{ minWidth: 260 + matrix.columns.length * 220 }}
              >
                <thead>
                  <tr className="align-bottom">
                    <th scope="col" className="w-72 px-4 py-3 text-sm font-semibold sm:px-5">
                      Evidence
                    </th>
                    {matrix.columns.map((col) => (
                      <th key={col.id} scope="col" className="border-l border-line px-4 py-3">
                        <button
                          type="button"
                          dir="auto"
                          onClick={() => onSelectHypothesis(col.id)}
                          className="text-left text-sm font-semibold text-accent hover:underline"
                        >
                          {col.title}
                        </button>
                        <p className="mt-1 text-xs font-normal text-soft">
                          {THEORY_STATUS_LABELS[col.status]}. {col.diagnostic.supportingCount} for,{' '}
                          {col.diagnostic.contradictingCount} against
                        </p>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {matrix.rows.map((row) => (
                    <tr
                      key={row.evidenceId}
                      className={cn(
                        'border-t border-line align-top',
                        row.diagnosticity === 'diagnostic' && 'bg-accent-wash',
                      )}
                    >
                      <th scope="row" className="px-4 py-3 font-normal sm:px-5">
                        <Link
                          dir="auto"
                          to={`/evidence?investigationId=${investigationId}&evidenceId=${row.evidenceId}`}
                          className="text-sm font-medium text-accent hover:underline"
                        >
                          {row.evidenceTitle}
                        </Link>
                        <p className="mt-0.5 text-xs text-soft">{row.diagnosticExplanation}</p>
                      </th>
                      {matrix.columns.map((col) => {
                        const cell = row.cells[col.id];
                        return (
                          <td key={col.id} className="border-l border-line px-4 py-3">
                            {cell?.stance ? (
                              <StanceMark stance={cell.stance} />
                            ) : (
                              <span className="text-sm text-soft">Not judged</span>
                            )}
                            {cell?.notes && (
                              <p dir="auto" className="mt-1 text-xs text-soft">
                                {cell.notes}
                              </p>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>
        </>
      )}
    </div>
  );
}
