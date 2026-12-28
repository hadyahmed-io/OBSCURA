import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Columns3, Lightbulb, Pencil, Trash2, X } from 'lucide-react';
import { evaluateHypothesisStructure } from '@obscura/core';
import type {
  HypothesisEvidenceStance,
  HypothesisRecord,
  InvestigationHypothesesPayload,
} from '@obscura/shared';
import {
  Badge,
  Button,
  ConfirmDialog,
  EmptyState,
  epistemicLabel,
  Field,
  Input,
  Panel,
  SegmentedControl,
  Select,
} from '@obscura/ui';
import { api } from '../../api/client.js';
import { labelOptions, STANCE_LABELS, THEORY_STATUS_LABELS } from '../../lib/labels.js';
import { errorText, notifyDone, notifyFailed } from '../../lib/notify.js';
import { formatRelativeTime } from '../../lib/presenters.js';
import { useParam } from '../../lib/use-param.js';
import { useUndoStore } from '../../stores/undo-store.js';
import { LoadError, LoadingLine } from '../CaseSection.js';
import { RecordRow, SearchBox, SplitView } from '../RecordList.js';
import { HypothesisComparisonMatrixView, StanceMark } from './HypothesisComparisonMatrixView.js';
import { HypothesisFormModal } from './HypothesisFormModal.js';

const FIELD_LABELS: Record<string, string> = {
  title: 'the sentence',
  description: 'how it happened',
  status: 'where it stands',
  epistemicCategory: 'the kind of statement',
  assumptions: 'what it takes for granted',
  unresolvedQuestions: 'the open questions',
  relatedEntityIds: 'who and what it is about',
  relatedEventIds: 'the events',
  investigatorAssessment: 'your view',
  evidenceLinks: 'the evidence',
};

function LinkList({ title, items }: { title: string; items: Array<{ id: string; label: string; to: string }> }) {
  if (items.length === 0) return null;
  return (
    <section>
      <h3 className="text-base font-semibold">{title}</h3>
      <ul className="mt-1.5">
        {items.map((item) => (
          <li key={item.id} className="border-t border-line py-2 text-sm">
            <Link dir="auto" to={item.to} className="font-medium text-accent hover:underline">
              {item.label}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

function TheoryReader({
  theory,
  caseId,
  data,
  onClose,
  onEdit,
  onDelete,
  onChanged,
}: {
  theory: HypothesisRecord;
  caseId: string;
  data: InvestigationHypothesesPayload;
  onClose: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onChanged: () => Promise<void>;
}) {
  const pushUndo = useUndoStore((s) => s.push);
  const [evidenceId, setEvidenceId] = useState('');
  const [stance, setStance] = useState<HypothesisEvidenceStance>('supports');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const active = data.hypotheses.filter((h) => h.status !== 'archived').length;
  const check = evaluateHypothesisStructure(theory, active);
  // The assumptions and questions are listed below, so counting them again says nothing new.
  const warnings = check.warnings.filter((w) => w.severity === 'warning' || active === 1);

  const setLink = (id: string, link: { stance: HypothesisEvidenceStance; notes: string } | null) =>
    link
      ? api.hypotheses.linkEvidence(caseId, theory.id, { evidenceId: id, ...link })
      : api.hypotheses.unlinkEvidence(caseId, theory.id, id);

  const change = async (id: string, next: { stance: HypothesisEvidenceStance; notes: string } | null) => {
    const found = theory.evidenceLinks.find((l) => l.evidenceId === id);
    const before = found ? { stance: found.stance, notes: found.notes } : null;
    setSaving(true);
    try {
      await setLink(id, next);
      pushUndo({
        label: `the evidence on "${theory.title}"`,
        undo: async () => {
          await setLink(id, before);
        },
        redo: async () => {
          await setLink(id, next);
        },
      });
      setEvidenceId('');
      setNotes('');
      await onChanged();
    } catch (err) {
      notifyFailed('The evidence was not changed', err);
    } finally {
      setSaving(false);
    }
  };

  const listOf = (title: string, items: string[]) =>
    items.length > 0 && (
      <section>
        <h3 className="text-base font-semibold">{title}</h3>
        <ul className="mt-1 max-w-[70ch] list-disc space-y-1 pl-5 text-sm">
          {items.map((text, i) => (
            <li key={i} dir="auto">
              {text}
            </li>
          ))}
        </ul>
      </section>
    );

  return (
    <article>
      <Button
        variant="ghost"
        size="xs"
        className="mb-3 -ml-2 xl:hidden"
        leftIcon={<ArrowLeft className="h-4 w-4" />}
        onClick={onClose}
      >
        All theories
      </Button>
      <Panel>
        <header className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <h2 dir="auto" className="text-lg font-bold break-words">
              {theory.title}
            </h2>
            <p className="mt-1 text-xs text-soft">
              {THEORY_STATUS_LABELS[theory.status]}. {check.balanceLabel}. Marked as:{' '}
              {epistemicLabel(theory.epistemicCategory).toLowerCase()}.
            </p>
          </div>
          <div className="-mt-1 -mr-1 flex shrink-0">
            <Button variant="ghost" size="xs" className="w-8 px-0" aria-label="Edit theory" title="Edit theory" onClick={onEdit}>
              <Pencil className="h-4 w-4" />
            </Button>
            <Button variant="ghost" size="xs" className="w-8 px-0" aria-label="Delete theory" title="Delete theory" onClick={onDelete}>
              <Trash2 className="h-4 w-4" />
            </Button>
            <Button variant="ghost" size="xs" className="hidden w-8 px-0 xl:inline-flex" aria-label="Close" title="Close" onClick={onClose}>
              <X className="h-4 w-4" />
            </Button>
          </div>
        </header>

        <div className="mt-4 space-y-6">
          {warnings.length > 0 && (
            <ul className="space-y-1.5 rounded-md bg-warn-wash p-3 text-sm">
              {warnings.map((w) => (
                <li key={w.code}>{w.message}</li>
              ))}
            </ul>
          )}
          {theory.description && (
            <p dir="auto" className="max-w-[70ch] text-sm whitespace-pre-wrap">
              {theory.description}
            </p>
          )}
          {listOf('It takes for granted', theory.assumptions)}
          {listOf('Still open', theory.unresolvedQuestions)}
          {theory.investigatorAssessment && (
            <section>
              <h3 className="text-base font-semibold">What you make of it</h3>
              <p dir="auto" className="mt-1 max-w-[70ch] text-sm whitespace-pre-wrap">
                {theory.investigatorAssessment}
              </p>
            </section>
          )}

          <section>
            <h3 className="text-base font-semibold">Evidence for and against</h3>
            {theory.evidenceLinks.length === 0 && (
              <p className="mt-1 text-sm text-soft">None linked yet.</p>
            )}
            <ul className="mt-1.5">
              {theory.evidenceLinks.map((link) => (
                <li key={link.evidenceId} className="flex items-start gap-3 border-t border-line py-2.5">
                  <span className="w-28 shrink-0">
                    <StanceMark stance={link.stance} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <Link
                      dir="auto"
                      to={`/evidence?investigationId=${caseId}&evidenceId=${link.evidenceId}`}
                      className="text-sm font-medium text-accent hover:underline"
                    >
                      {link.title}
                    </Link>
                    {link.notes && (
                      <p dir="auto" className="text-xs text-soft">
                        {link.notes}
                      </p>
                    )}
                  </div>
                  <Button
                    variant="ghost"
                    size="xs"
                    className="-my-1 w-8 px-0"
                    aria-label={`Unlink ${link.title}`}
                    title="Unlink"
                    disabled={saving}
                    onClick={() => void change(link.evidenceId, null)}
                  >
                    <X className="h-4 w-4" />
                  </Button>
                </li>
              ))}
            </ul>
            <form
              onSubmit={(e: FormEvent) => {
                e.preventDefault();
                if (evidenceId) void change(evidenceId, { stance, notes: notes.trim() });
              }}
              className="mt-3 space-y-3 rounded-md bg-sunk p-4"
            >
              <Select
                aria-label="Evidence to judge"
                searchable
                value={evidenceId}
                placeholder={
                  data.availableEvidence.length > 0 ? 'Choose evidence' : 'This case has no evidence yet'
                }
                options={data.availableEvidence.map((ev) => {
                  const linked = theory.evidenceLinks.find((l) => l.evidenceId === ev.id);
                  return {
                    value: ev.id,
                    label: ev.title,
                    hint: linked ? STANCE_LABELS[linked.stance] : undefined,
                  };
                })}
                onChange={(id) => {
                  setEvidenceId(id);
                  const linked = theory.evidenceLinks.find((l) => l.evidenceId === id);
                  setStance(linked?.stance ?? 'supports');
                  setNotes(linked?.notes ?? '');
                }}
              />
              {evidenceId && (
                <>
                  <SegmentedControl
                    ariaLabel="Does it speak for or against the theory?"
                    value={stance}
                    options={labelOptions(STANCE_LABELS)}
                    onChange={setStance}
                  />
                  <Field label="Why" htmlFor="stance-notes">
                    <Input
                      id="stance-notes"
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                    />
                  </Field>
                  <Button type="submit" size="sm" variant="primary" loading={saving}>
                    Save
                  </Button>
                </>
              )}
            </form>
          </section>

          <LinkList
            title="Who and what it is about"
            items={theory.relatedEntities.map((ent) => ({
              id: ent.id,
              label: ent.name,
              to: `/entities?investigationId=${caseId}&entityId=${ent.id}`,
            }))}
          />
          <LinkList
            title="Events it explains"
            items={theory.relatedEvents.map((evt) => ({
              id: evt.id,
              label: evt.title,
              to: `/timeline?investigationId=${caseId}&eventId=${evt.id}`,
            }))}
          />

          {theory.revisionHistory.length > 0 && (
            <details>
              <summary className="text-base font-semibold">
                Earlier versions ({theory.revisionHistory.length})
              </summary>
              <ol className="mt-1.5">
                {[...theory.revisionHistory].reverse().map((rev) => (
                  <li key={rev.version} className="border-t border-line py-2 text-sm">
                    <p dir="auto">
                      {rev.changedFields.length > 0 && rev.summary.startsWith('Updated ')
                        ? `Changed ${rev.changedFields.map((f) => FIELD_LABELS[f] ?? f).join(', ')}`
                        : rev.summary}
                    </p>
                    <p className="text-xs text-soft">
                      {rev.actorName}, {formatRelativeTime(rev.timestamp)}.{' '}
                      {THEORY_STATUS_LABELS[rev.snapshot.status]},{' '}
                      {rev.snapshot.supportingEvidenceCount} for and{' '}
                      {rev.snapshot.contradictingEvidenceCount} against.
                    </p>
                  </li>
                ))}
              </ol>
            </details>
          )}
        </div>
      </Panel>
    </article>
  );
}

export function HypothesesWorkspaceView({ investigationId }: { investigationId: string }) {
  const [selectedId, select] = useParam('theory');
  const [view, setView] = useParam('view');
  const [data, setData] = useState<InvestigationHypothesesPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('all');
  const [form, setForm] = useState<{ existing: HypothesisRecord | null } | null>(null);
  const [deleting, setDeleting] = useState<HypothesisRecord | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setData(await api.hypotheses.getInvestigation(investigationId));
      setError(null);
    } catch (err) {
      setError(errorText(err));
    }
  }, [investigationId]);

  useEffect(() => {
    void load();
    window.addEventListener('obscura:data-mutated', load);
    return () => window.removeEventListener('obscura:data-mutated', load);
  }, [load]);

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (data?.hypotheses ?? []).filter(
      (h) =>
        (status === 'all' || h.status === status) &&
        (!q ||
          [h.title, h.description, h.investigatorAssessment, ...h.assumptions, ...h.unresolvedQuestions]
            .join(' ')
            .toLowerCase()
            .includes(q)),
    );
  }, [data, search, status]);

  if (!data) {
    return error ? (
      <LoadError message={error} onRetry={() => void load()} />
    ) : (
      <LoadingLine>Loading theories</LoadingLine>
    );
  }

  const remove = async () => {
    if (!deleting) return;
    setBusy(true);
    try {
      await api.hypotheses.remove(investigationId, deleting.id);
      notifyDone('Theory deleted', deleting.title);
      if (selectedId === deleting.id) select(null);
      setDeleting(null);
      await load();
    } catch (err) {
      notifyFailed('The theory was not deleted', err);
    } finally {
      setBusy(false);
    }
  };

  const addButton = (
    <Button
      variant="primary"
      leftIcon={<Lightbulb className="h-4 w-4" />}
      onClick={() => setForm({ existing: null })}
    >
      Add theory
    </Button>
  );
  const dialogs = (
    <>
      <HypothesisFormModal
        open={Boolean(form)}
        onClose={() => setForm(null)}
        investigationId={investigationId}
        availableEntities={data.availableEntities}
        availableEvents={data.availableEvents}
        existing={form?.existing}
        onSaved={(saved) => {
          select(saved.id);
          void load();
        }}
      />
      <ConfirmDialog
        open={Boolean(deleting)}
        onClose={() => setDeleting(null)}
        onConfirm={remove}
        loading={busy}
        title="Delete this theory?"
        description="Its earlier versions and your judgements of the evidence go with it. The evidence itself stays. This cannot be undone."
        confirmLabel="Delete theory"
      />
    </>
  );

  if (data.hypotheses.length === 0) {
    return (
      <Panel>
        <EmptyState
          icon={<Lightbulb className="h-5 w-5" />}
          title="No theories yet"
          description="Write down at least two explanations. Then say which evidence speaks for and against each, and compare them side by side."
          action={addButton}
        />
        {dialogs}
      </Panel>
    );
  }

  const comparing = view === 'compare';
  const selected = data.hypotheses.find((h) => h.id === selectedId);

  return (
    <div className="space-y-4">
      {error && <LoadError message={error} onRetry={() => void load()} />}
      <div className="flex flex-wrap gap-2">
        {comparing ? (
          <Button leftIcon={<ArrowLeft className="h-4 w-4" />} onClick={() => setView(null)}>
            Back to the list
          </Button>
        ) : (
          <>
            <SearchBox
              className="min-w-0 flex-[1_1_16rem]"
              label="Find a theory"
              value={search}
              onChange={setSearch}
            />
            <div className="w-52">
              <Select
                aria-label="Where it stands"
                value={status}
                options={[
                  { value: 'all', label: 'Any state' },
                  ...labelOptions(THEORY_STATUS_LABELS),
                ]}
                onChange={setStatus}
              />
            </div>
            <Button
              leftIcon={<Columns3 className="h-4 w-4" />}
              disabled={data.hypotheses.length < 2}
              title={data.hypotheses.length < 2 ? 'Add a second theory first' : undefined}
              onClick={() => setView('compare')}
            >
              Compare
            </Button>
          </>
        )}
        {addButton}
      </div>

      {comparing ? (
        <HypothesisComparisonMatrixView
          investigationId={investigationId}
          hypotheses={data.hypotheses}
          availableEvidence={data.availableEvidence}
          onSelectHypothesis={(id) => select(id, { view: null })}
        />
      ) : (
        <SplitView
 detailId={selectedId}
          list={
            shown.length === 0 ? (
              <p className="py-8 text-sm text-soft">No theory fits these filters.</p>
            ) : (
              <Panel noPadding>
                <ul>
                  {shown.map((h) => {
                    const count = (s: HypothesisEvidenceStance) =>
                      h.evidenceLinks.filter((l) => l.stance === s).length;
                    return (
                      <RecordRow
                        key={h.id}
                        selected={h.id === selectedId}
                        onSelect={() => select(h.id)}
                        title={h.title}
                        meta={`${count('supports')} for, ${count('contradicts')} against. Changed ${formatRelativeTime(h.updatedAt)}`}
                        badges={
                          <Badge
                            tone={
                              h.status === 'supported'
                                ? 'success'
                                : h.status === 'challenged'
                                  ? 'warning'
                                  : 'neutral'
                            }
                          >
                            {THEORY_STATUS_LABELS[h.status]}
                          </Badge>
                        }
                      />
                    );
                  })}
                </ul>
              </Panel>
            )
          }
          detail={
            selected ? (
              <TheoryReader
                key={selected.id}
                theory={selected}
                caseId={investigationId}
                data={data}
                onClose={() => select(null)}
                onEdit={() => setForm({ existing: selected })}
                onDelete={() => setDeleting(selected)}
                onChanged={load}
              />
            ) : null
          }
        />
      )}
      {dialogs}
    </div>
  );
}
