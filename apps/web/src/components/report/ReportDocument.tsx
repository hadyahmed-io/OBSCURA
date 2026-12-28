import type { ReactNode } from 'react';
import {
  ACTION_LABELS,
  ASSESSMENT_LABELS,
  CONFIDENCE_LABELS,
  DECISION_LABELS,
  ENTITY_LABELS,
  EPISTEMIC_LABELS,
  formatCategoryLabel,
  PRECISION_LABELS,
  PRIORITY_LABELS,
  RELATION_LABELS,
  RELIABILITY_LABELS,
  SEVERITY_LABELS,
  STATEMENT_LABELS,
  STATUS_LABELS,
  THEORY_STATUS_LABELS,
  type InvestigationReportDocument,
  type ReportSectionSelection,
} from '@obscura/shared';
import { NoticeBanner } from '@obscura/ui';
import { formatLocalTimestamp, plural } from '../../lib/presenters.js';

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-10">
      <h3 className="border-b-2 border-accent pb-1.5 text-lg font-bold">{title}</h3>
      {children}
    </section>
  );
}

function Entry({
  id,
  title,
  facts,
  children,
}: {
  id?: string;
  title: ReactNode;
  facts?: Array<ReactNode | false | null | undefined>;
  children?: ReactNode;
}) {
  const shown = (facts ?? []).filter(Boolean);
  return (
    <li id={id} className="scroll-mt-4 border-b border-line py-3 last:border-b-0 target:bg-accent-wash">
      <p dir="auto" className="text-sm font-semibold break-words">
        {title}
      </p>
      {shown.length > 0 && (
        <p className="text-xs text-soft">
          {shown.map((fact, i) => (
            <span key={i}>
              {i > 0 && '. '}
              <span dir="auto">{fact}</span>
            </span>
          ))}
        </p>
      )}
      <div className="mt-1 space-y-1 text-sm">{children}</div>
    </li>
  );
}

const Text = ({ children }: { children: string }) =>
  children ? (
    <p dir="auto" className="break-words whitespace-pre-wrap">
      {children}
    </p>
  ) : null;

function Refs({ codes, linked }: { codes: string[]; linked: boolean }) {
  if (codes.length === 0) return <>No evidence linked</>;
  return (
    <>
      Evidence:{' '}
      {codes.map((code, i) => (
        <span key={code}>
          {i > 0 && ', '}
          {linked ? (
            <a href={`#${code}`} className="text-accent hover:underline">
              {code}
            </a>
          ) : (
            code
          )}
        </span>
      ))}
    </>
  );
}

function Records<T>({
  items,
  none = 'None.',
  render,
}: {
  items: readonly T[];
  none?: string;
  render: (item: T, index: number) => ReactNode;
}) {
  if (items.length === 0) return <p className="mt-3 text-sm text-soft">{none}</p>;
  return <ul>{items.map(render)}</ul>;
}

/** The report as a document: the same order and words as the PDF, and what Print puts on paper. */
export function ReportDocument({
  report,
  sections,
}: {
  report: InvestigationReportDocument;
  sections: ReportSectionSelection;
}) {
  const { summary, sourcedRecords, analyticalFindings, analystInterpretations } = report;
  const { counts } = summary;
  const { events, anomalySummaries, gapSummaries } = sourcedRecords.timeline;
  const toCheck = [...anomalySummaries, ...gapSummaries];
  const refs = (codes: string[]) => (
    <Refs codes={codes} linked={sections.includeEvidenceInventory} />
  );
  const weighed = (label: string, items: Array<{ refCode: string; title: string; notes: string }>) =>
    items.length > 0 && (
      <p>
        <span className="font-semibold">{label}: </span>
        {items.map((e, i) => (
          <span key={e.refCode} dir="auto">
            {i > 0 && '; '}
            {e.refCode} {e.title}
            {e.notes && ` (${e.notes})`}
          </span>
        ))}
      </p>
    );
  const listed = (label: string, items: string[]) =>
    items.length > 0 && (
      <p dir="auto">
        <span className="font-semibold">{label}: </span>
        {items.join('; ')}
      </p>
    );
  const notes = EPISTEMIC_LABELS.flatMap((label) =>
    (analystInterpretations.notesByEpistemicLabel[label] ?? []).map((note) => ({ ...note, label })),
  );

  return (
    <article
      aria-label="Report"
      className="rounded-lg bg-surface px-5 py-8 shadow-sheet sm:px-10 sm:py-12 print:p-0 print:shadow-none"
    >
      <h2 dir="auto" className="text-2xl leading-tight font-bold text-balance">
        {summary.title}
      </h2>
      <p className="mt-2 text-sm text-soft">
        Case report by <span dir="auto">{report.generatedBy.displayName}</span>,{' '}
        {formatLocalTimestamp(report.generatedAt)}
      </p>
      {report.fictionalDemoNotice && (
        <NoticeBanner tone="warning" className="mt-5">
          {report.fictionalDemoNotice}
        </NoticeBanner>
      )}
      <p className="mt-5 max-w-[70ch] text-sm text-soft">{report.epistemicClassificationNotice}</p>

      <Part title="About the case">
        <div className="mt-3 max-w-[70ch] text-sm">
          <Text>{report.scopeAndObjectives.description}</Text>
          <h4 className="mt-4 font-semibold">What it should find out</h4>
          <Text>{report.scopeAndObjectives.objectives}</Text>
        </div>
        <dl className="mt-4 grid grid-cols-[9rem_minmax(0,1fr)] gap-y-1 text-sm">
          {(
            [
              ['Led by', summary.ownerName],
              [
                'State',
                `${STATUS_LABELS[summary.status]}, ${PRIORITY_LABELS[summary.priority].toLowerCase()}`,
              ],
              ['Kind', formatCategoryLabel(summary.category)],
              ['Tags', summary.tags.join(', ')],
              ['Evidence', String(counts.evidence)],
              [
                'People and things',
                `${counts.entities}, with ${plural(counts.relationships, 'connection')}`,
              ],
              ['Events', String(counts.events)],
              [
                'Conflicts',
                `${counts.inconsistencies}, of which ${counts.unresolvedInconsistencies} not settled`,
              ],
              ['Theories', String(counts.hypotheses)],
            ] as const
          )
            .filter(([, value]) => value)
            .map(([label, value]) => (
              <div key={label} className="contents">
                <dt className="text-soft">{label}</dt>
                <dd dir="auto">{value}</dd>
              </div>
            ))}
        </dl>
      </Part>

      {sections.includeEvidenceInventory && (
        <Part title="Evidence">
          <Records
            items={sourcedRecords.evidenceInventory}
            render={(ev) => (
              <Entry
                key={ev.id}
                id={ev.refCode}
                title={`${ev.refCode} ${ev.title}`}
                facts={[
                  formatCategoryLabel(ev.evidenceType),
                  ev.source && `Source: ${ev.source}`,
                  ev.originalFilename ? `File: ${ev.originalFilename}` : 'No file',
                ]}
              >
                <Text>{ev.description}</Text>
                {ev.extractedExcerpt && <Text>{`From the text: ${ev.extractedExcerpt}`}</Text>}
                {ev.sha256Hash && (
                  <p className="font-mono text-2xs break-all text-soft">SHA-256 {ev.sha256Hash}</p>
                )}
              </Entry>
            )}
          />
        </Part>
      )}

      {sections.includeEntities && (
        <Part title="People and things">
          <Records
            items={sourcedRecords.entities}
            render={(ent) => (
              <Entry
                key={ent.id}
                title={ent.name}
                facts={[
                  ENTITY_LABELS[ent.entityType],
                  ent.aliases.length > 0 && `Also called ${ent.aliases.join(', ')}`,
                  plural(ent.degreeCentrality, 'connection'),
                  refs(ent.supportingEvidenceRefs),
                ]}
              >
                <Text>{ent.description}</Text>
                <Text>
                  {Object.entries(ent.attributes)
                    .map(([key, value]) => `${formatCategoryLabel(key)}: ${String(value)}`)
                    .join('; ')}
                </Text>
                <p className="text-xs text-soft">
                  How sure: {CONFIDENCE_LABELS[ent.confidence].toLowerCase()}. Source:{' '}
                  {RELIABILITY_LABELS[ent.sourceReliability].toLowerCase()}.
                </p>
              </Entry>
            )}
          />
        </Part>
      )}

      {sections.includeRelationships && (
        <Part title="Connections">
          {sourcedRecords.relationships.length > 0 && (
            <p className="mt-3 text-sm text-soft">{analyticalFindings.graphSummary.epistemicNote}</p>
          )}
          <Records
            items={sourcedRecords.relationships}
            render={(rel) => (
              <Entry
                key={rel.id}
                title={`${rel.sourceEntityName} ${RELATION_LABELS[rel.relationshipType]} ${rel.targetEntityName}`}
                facts={[
                  ASSESSMENT_LABELS[rel.assessmentStatus],
                  `How sure: ${CONFIDENCE_LABELS[rel.confidence].toLowerCase()}`,
                  refs(rel.supportingEvidenceRefs),
                ]}
              >
                <Text>{rel.description}</Text>
              </Entry>
            )}
          />
        </Part>
      )}

      {sections.includeTimeline && (
        <Part title="Timeline">
          {toCheck.length > 0 && (
            <div className="mt-3 text-sm">
              <h4 className="font-semibold">To check</h4>
              <ul className="mt-1 list-disc space-y-0.5 pl-5">
                {toCheck.map((text, i) => (
                  <li key={i} dir="auto">
                    {text}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <Records
            items={events}
            render={(ev) => (
              <Entry
                key={ev.id}
                title={`${ev.displayTimestamp}: ${ev.title}`}
                facts={[
                  formatCategoryLabel(ev.category),
                  ev.location,
                  `Exact: ${PRECISION_LABELS[ev.timestampPrecision].toLowerCase()}`,
                  ev.orderingStatus === 'estimated' && 'Order not certain',
                  refs(ev.supportingEvidenceRefs),
                ]}
              >
                <Text>{ev.description}</Text>
                {listed('Involved', ev.associatedEntityNames)}
              </Entry>
            )}
          />
        </Part>
      )}

      {sections.includeInconsistencies && (
        <Part title="Conflicts">
          <Records
            items={analyticalFindings.inconsistencies}
            none="None found."
            render={(inc) => (
              <Entry
                key={inc.id}
                title={inc.summary}
                facts={[
                  SEVERITY_LABELS[inc.severity],
                  DECISION_LABELS[inc.status],
                  refs(inc.supportingEvidenceRefs),
                ]}
              >
                <Text>{inc.explanation}</Text>
                {inc.differingFields.map((d, i) => (
                  <p key={i} dir="auto">
                    <span className="font-semibold">{formatCategoryLabel(d.field)}: </span>
                    {d.valueA} ({d.recordALabel}), {d.valueB} ({d.recordBLabel})
                  </p>
                ))}
                {inc.falsePositiveConsiderations && (
                  <p className="text-xs text-soft">
                    It may be harmless. {inc.falsePositiveConsiderations}
                  </p>
                )}
                {inc.reviewNotes && (
                  <p dir="auto">
                    <span className="font-semibold">
                      Decision by {inc.reviewedByName ?? 'someone'}:{' '}
                    </span>
                    {inc.reviewNotes}
                  </p>
                )}
              </Entry>
            )}
          />
        </Part>
      )}

      {sections.includeHypotheses && (
        <Part title="Theories">
          {analystInterpretations.hypotheses.length > 0 && (
            <p className="mt-3 text-sm text-soft">
              {analystInterpretations.competingMatrixSummary.epistemicNotice}
            </p>
          )}
          <Records
            items={analystInterpretations.hypotheses}
            render={(h) => (
              <Entry
                key={h.id}
                title={h.title}
                facts={[
                  THEORY_STATUS_LABELS[h.status],
                  h.balanceLabel,
                  `Marked as: ${STATEMENT_LABELS[h.epistemicCategory].toLowerCase()}`,
                ]}
              >
                <Text>{h.description}</Text>
                {weighed('For', h.supportingEvidence)}
                {weighed('Against', h.contradictingEvidence)}
                {weighed('Background', h.contextualEvidence)}
                {listed('It takes for granted', h.assumptions)}
                {listed('Still open', h.unresolvedQuestions)}
                {h.investigatorAssessment && listed('View', [h.investigatorAssessment])}
              </Entry>
            )}
          />
        </Part>
      )}

      {sections.includeAnalystNotes && (
        <Part title="Notes">
          <Records
            items={notes}
            render={(n) => (
              <Entry
                key={n.id}
                title={n.title}
                facts={[
                  STATEMENT_LABELS[n.label],
                  `${n.authorName}, ${formatLocalTimestamp(n.updatedAt)}`,
                ]}
              >
                <Text>{n.content}</Text>
              </Entry>
            )}
          />
        </Part>
      )}

      <Part title="Still open">
        <Records
          items={report.unresolvedQuestions}
          none="Nothing."
          render={(q, i) => (
            <Entry key={i} title={q.sourceTitle}>
              <Text>{q.question}</Text>
            </Entry>
          )}
        />
      </Part>

      {sections.includeAuditSummary && (
        <Part title="Activity">
          <p className="mt-3 text-sm text-soft">
            The last {report.auditSummary.recentActions.length} of {report.auditSummary.totalEvents}{' '}
            recorded actions in this case.
          </p>
          <ul className="mt-2 space-y-1 text-sm">
            {report.auditSummary.recentActions.map((evt, i) => (
              <li key={i}>
                <span className="text-soft tabular-nums">{formatLocalTimestamp(evt.createdAt)}</span>{' '}
                {ACTION_LABELS[evt.actionType]}, by{' '}
                <span dir="auto">{evt.actorName ?? 'Obscura'}</span>
              </li>
            ))}
          </ul>
        </Part>
      )}

      <Part title="How to read this report">
        <ul className="mt-3 max-w-[70ch] list-disc space-y-2 pl-5 text-sm">
          {report.methodologyAndLimitations.map((line, i) => (
            <li key={i}>{line}</li>
          ))}
        </ul>
      </Part>
    </article>
  );
}
