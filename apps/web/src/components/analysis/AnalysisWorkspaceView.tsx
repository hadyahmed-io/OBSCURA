import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Pencil, Plus, ScanSearch, Trash2, X } from 'lucide-react';
import {
  formatCategoryLabel,
  type CustomAnalysisRuleRecord,
  type InconsistencyRecord,
  type InconsistencySeverity,
  type InvestigationAnalysisPayload,
} from '@obscura/shared';
import {
  Badge,
  Button,
  Checkbox,
  ConfirmDialog,
  EmptyState,
  Field,
  NoticeBanner,
  Panel,
  SegmentedControl,
  Select,
  Textarea,
} from '@obscura/ui';
import { api } from '../../api/client.js';
import { DECISION_LABELS, labelOptions } from '../../lib/labels.js';
import { errorText, notifyDone, notifyFailed } from '../../lib/notify.js';
import {
  formatRelativeTime,
  plural,
  SEVERITY_LABELS,
  severityTone,
} from '../../lib/presenters.js';
import { recordLink } from '../../lib/record-link.js';
import { useParam } from '../../lib/use-param.js';
import { useUndoStore } from '../../stores/undo-store.js';
import { LoadError, LoadingLine } from '../CaseSection.js';
import { EvidencePicker } from '../EvidencePicker.js';
import { RecordRow, SearchBox, SplitView, Tabs } from '../RecordList.js';
import { CustomRuleModal, describeRule } from './CustomRuleModal.js';

type Tab = 'open' | 'settled' | 'rules';

const DECISIONS = labelOptions(DECISION_LABELS);
const SEVERITY_ORDER: InconsistencySeverity[] = ['critical', 'high', 'medium', 'low'];

function ConflictReader({
  conflict,
  caseId,
  data,
  onClose,
  onSaved,
}: {
  conflict: InconsistencyRecord;
  caseId: string;
  data: InvestigationAnalysisPayload;
  onClose: () => void;
  onSaved: (next: InconsistencyRecord) => void;
}) {
  const pushUndo = useUndoStore((s) => s.push);
  const [status, setStatus] = useState(conflict.status);
  const [notes, setNotes] = useState(conflict.reviewNotes);
  const [evidenceIds, setEvidenceIds] = useState(conflict.supportingEvidenceIds);
  const [saving, setSaving] = useState(false);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    const before = {
      status: conflict.status,
      reviewNotes: conflict.reviewNotes,
      supportingEvidenceIds: conflict.supportingEvidenceIds,
    };
    const after = { status, reviewNotes: notes, supportingEvidenceIds: evidenceIds };
    setSaving(true);
    try {
      const saved = await api.analysis.reviewInconsistency(caseId, conflict.id, after);
      pushUndo({
        label: 'the decision on a conflict',
        undo: async () => {
          await api.analysis.reviewInconsistency(caseId, conflict.id, before);
        },
        redo: async () => {
          await api.analysis.reviewInconsistency(caseId, conflict.id, after);
        },
      });
      notifyDone('Decision saved');
      onSaved(saved);
    } catch (err) {
      notifyFailed('The decision was not saved', err);
    } finally {
      setSaving(false);
    }
  };

  return (
    <article>
      <Button
        variant="ghost"
        size="xs"
        className="mb-3 -ml-2 xl:hidden"
        leftIcon={<ArrowLeft className="h-4 w-4" />}
        onClick={onClose}
      >
        All conflicts
      </Button>
      <Panel>
        <header className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <h2 dir="auto" className="text-lg font-bold break-words">
              {conflict.summary}
            </h2>
            <p className="mt-1 text-xs text-soft">
              {conflict.ruleName}, found {formatRelativeTime(conflict.detectedAt)}
            </p>
          </div>
          <Button
            variant="ghost"
            size="xs"
            className="-mt-1 -mr-1 hidden w-8 px-0 xl:inline-flex"
            aria-label="Close"
            title="Close"
            onClick={onClose}
          >
            <X className="h-4 w-4" />
          </Button>
        </header>

        <div className="mt-4 space-y-6">
          <p dir="auto" className="max-w-[70ch] text-sm">
            {conflict.explanation}
          </p>

          {conflict.differingFields.map((diff, i) => (
            <section key={i} aria-label={formatCategoryLabel(diff.field)}>
              <h3 className="mb-1.5 text-sm font-semibold">{formatCategoryLabel(diff.field)}</h3>
              <div className="grid overflow-hidden rounded-md border border-line sm:grid-cols-2">
                {[
                  [diff.recordALabel, diff.valueA],
                  [diff.recordBLabel, diff.valueB],
                ].map(([label, value], side) => (
                  <div
                    key={side}
                    className={
                      side === 1 ? 'border-t border-line p-3 sm:border-t-0 sm:border-l' : 'p-3'
                    }
                  >
                    <p dir="auto" className="text-xs text-soft">
                      {label}
                    </p>
                    <p dir="auto" className="mt-0.5 text-sm font-semibold break-words tabular-nums">
                      {value}
                    </p>
                  </div>
                ))}
              </div>
            </section>
          ))}

          <section>
            <h3 className="text-base font-semibold">Look at the records</h3>
            <ul className="mt-1.5">
              {conflict.affectedRecords.map((rec) => (
                <li
                  key={`${rec.recordType}-${rec.recordId}`}
                  className="border-t border-line py-2 text-sm"
                >
                  <Link
                    dir="auto"
                    to={recordLink(rec.recordType, caseId, rec.recordId)}
                    className="font-medium text-accent hover:underline"
                  >
                    {rec.label}
                  </Link>
                  {rec.sublabel && (
                    <span className="ml-2 text-xs text-soft">
                      {/^[a-z_]+$/.test(rec.sublabel)
                        ? formatCategoryLabel(rec.sublabel)
                        : rec.sublabel}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </section>

          {conflict.falsePositiveConsiderations && (
            <section>
              <h3 className="text-base font-semibold">It may be harmless</h3>
              <p className="mt-1 max-w-[70ch] text-sm text-soft">
                {conflict.falsePositiveConsiderations}
              </p>
            </section>
          )}

          <form onSubmit={(e) => void save(e)} className="space-y-4 rounded-md bg-sunk p-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="text-base font-semibold">Your decision</h3>
              {conflict.reviewedAt && (
                <p className="text-xs text-soft">
                  Last changed by {conflict.reviewedByName ?? 'someone'}{' '}
                  {formatRelativeTime(conflict.reviewedAt)}
                </p>
              )}
            </div>
            <SegmentedControl
              ariaLabel="Your decision"
              value={status}
              options={DECISIONS}
              onChange={setStatus}
            />
            <Field label="Why" htmlFor="conflict-notes">
              <Textarea
                id="conflict-notes"
                rows={3}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            </Field>
            <details>
              <summary className="text-sm font-medium">
                {plural(evidenceIds.length, 'item')} of evidence linked
              </summary>
              <div className="mt-2">
                <EvidencePicker
                  evidence={data.availableEvidence}
                  selected={evidenceIds}
                  onChange={setEvidenceIds}
                />
              </div>
            </details>
            <Button type="submit" variant="primary" size="sm" loading={saving}>
              Save decision
            </Button>
          </form>
        </div>
      </Panel>
    </article>
  );
}

function RulesTab({
  data,
  caseId,
  onChanged,
}: {
  data: InvestigationAnalysisPayload;
  caseId: string;
  onChanged: () => Promise<void>;
}) {
  const [form, setForm] = useState<{ existing: CustomAnalysisRuleRecord | null } | null>(null);
  const [deleting, setDeleting] = useState<CustomAnalysisRuleRecord | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const toggle = async (rule: CustomAnalysisRuleRecord, enabled: boolean) => {
    setBusy(rule.id);
    try {
      await api.analysis.updateRule(caseId, rule.id, { enabled });
      await onChanged();
    } catch (err) {
      notifyFailed('The rule was not changed', err);
    } finally {
      setBusy(null);
    }
  };
  const remove = async () => {
    if (!deleting) return;
    setBusy(deleting.id);
    try {
      await api.analysis.deleteRule(caseId, deleting.id);
      notifyDone('Rule deleted', deleting.name);
      setDeleting(null);
      await onChanged();
    } catch (err) {
      notifyFailed('The rule was not deleted', err);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-8">
      <section>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-semibold">Your rules for this case</h2>
          <Button
            size="sm"
            leftIcon={<Plus className="h-4 w-4" />}
            onClick={() => setForm({ existing: null })}
          >
            Add a rule
          </Button>
        </div>
        {data.customRules.length === 0 ? (
          <p className="max-w-[65ch] text-sm text-soft">
            None yet. Add one for something particular to this case, such as two reports that say
            "sealed" and "unsealed" about the same container.
          </p>
        ) : (
          <Panel noPadding>
            <ul>
              {data.customRules.map((rule) => (
                <li
                  key={rule.id}
                  className="flex flex-wrap items-start gap-x-4 gap-y-2 border-t border-line px-4 py-3 first:border-t-0 sm:px-5"
                >
                  <div className="min-w-0 flex-[1_1_18rem]">
                    <p dir="auto" className="text-sm font-medium">
                      {rule.name}
                    </p>
                    <p dir="auto" className="text-xs text-soft">
                      {describeRule(rule.ruleKind, rule.config)}
                    </p>
                    {rule.description !== describeRule(rule.ruleKind, rule.config) && (
                      <p dir="auto" className="text-xs text-soft">
                        {rule.description}
                      </p>
                    )}
                  </div>
                  <Badge tone={severityTone(rule.severity)}>{SEVERITY_LABELS[rule.severity]}</Badge>
                  <Checkbox
                    checked={rule.enabled}
                    disabled={busy === rule.id}
                    onChange={(on) => void toggle(rule, on)}
                    label="In use"
                  />
                  <div className="-my-1 flex">
                    <Button
                      variant="ghost"
                      size="xs"
                      className="w-8 px-0"
                      aria-label={`Edit rule ${rule.name}`}
                      onClick={() => setForm({ existing: rule })}
                    >
                      <Pencil className="h-4 w-4" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="xs"
                      className="w-8 px-0"
                      aria-label={`Delete rule ${rule.name}`}
                      onClick={() => setDeleting(rule)}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          </Panel>
        )}
      </section>

      <section>
        <h2 className="text-base font-semibold">Always checked</h2>
        <Panel noPadding className="mt-2">
          <ul>
            {data.builtInRules.map((rule) => (
              <li key={rule.id} className="border-t border-line px-4 py-3 first:border-t-0 sm:px-5">
                <details>
                  <summary className="text-sm font-medium">{rule.name}</summary>
                  <div className="mt-1.5 max-w-[70ch] space-y-1.5 text-sm text-soft">
                    <p>{rule.description}</p>
                    <p>Needs: {rule.inputRequirements.join('. ')}.</p>
                    <p>{rule.falsePositiveConsiderations}</p>
                  </div>
                </details>
              </li>
            ))}
          </ul>
        </Panel>
      </section>

      <CustomRuleModal
        open={Boolean(form)}
        onClose={() => setForm(null)}
        investigationId={caseId}
        existing={form?.existing}
        onSaved={() => void onChanged()}
      />
      <ConfirmDialog
        open={Boolean(deleting)}
        onClose={() => setDeleting(null)}
        onConfirm={remove}
        loading={busy === deleting?.id}
        title={`Delete the rule "${deleting?.name ?? ''}"?`}
        description="Conflicts you have already decided on stay. This cannot be undone."
        confirmLabel="Delete rule"
      />
    </div>
  );
}

export function AnalysisWorkspaceView({ investigationId }: { investigationId: string }) {
  const [selectedId, select] = useParam('conflict');
  const [data, setData] = useState<InvestigationAnalysisPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('open');
  const [search, setSearch] = useState('');
  const [severity, setSeverity] = useState('all');
  const [rule, setRule] = useState('all');
  const [running, setRunning] = useState(false);
  const [outcome, setOutcome] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await api.analysis.getInvestigation(investigationId));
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
    return (data?.inconsistencies ?? [])
      .filter(
        (c) =>
          (tab === 'open') === (c.status === 'unresolved') &&
          (severity === 'all' || c.severity === severity) &&
          (rule === 'all' || c.ruleId === rule) &&
          (!q ||
            [c.summary, c.explanation, c.reviewNotes, ...c.affectedRecords.map((r) => r.label)]
              .join(' ')
              .toLowerCase()
              .includes(q)),
      )
      .sort((a, b) => SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity));
  }, [data, rule, search, severity, tab]);

  if (!data) {
    return error ? (
      <LoadError message={error} onRetry={() => void load()} />
    ) : (
      <LoadingLine>Loading conflicts</LoadingLine>
    );
  }

  const run = async () => {
    setRunning(true);
    setOutcome(null);
    try {
      const res = await api.analysis.run(investigationId);
      await load();
      setOutcome(
        res.newlyCreated > 0
          ? `${plural(res.newlyCreated, 'new conflict')} found.`
          : 'Checked. Nothing new was found.',
      );
      setTab('open');
    } catch (err) {
      notifyFailed('The check did not finish', err);
    } finally {
      setRunning(false);
    }
  };

  const open = data.inconsistencies.filter((c) => c.status === 'unresolved').length;
  const settled = data.inconsistencies.length - open;
  const selected = data.inconsistencies.find((c) => c.id === selectedId);
  const runButton = (
    <Button
      variant="primary"
      leftIcon={<ScanSearch className="h-4 w-4" />}
      loading={running}
      onClick={() => void run()}
    >
      Check for conflicts
    </Button>
  );

  const list = (
    <div className="space-y-4">
      {shown.length > 0 ? (
        <Panel noPadding>
          <ul>
            {shown.map((c) => (
              <RecordRow
                key={c.id}
                selected={c.id === selectedId}
                onSelect={() => select(c.id)}
                title={c.summary}
                meta={c.ruleName}
                badges={
                  <>
                    <Badge tone={severityTone(c.severity)}>{SEVERITY_LABELS[c.severity]}</Badge>
                    {c.status !== 'unresolved' && (
                      <Badge>{DECISION_LABELS[c.status]}</Badge>
                    )}
                  </>
                }
              />
            ))}
          </ul>
        </Panel>
      ) : (
        <p className="py-8 text-sm text-soft">
          {search || severity !== 'all' || rule !== 'all'
            ? 'No conflict fits these filters.'
            : tab === 'open'
              ? 'Everything found so far is settled.'
              : 'Nothing has been settled yet.'}
        </p>
      )}
    </div>
  );

  return (
    <div className="space-y-4">
      {error && <LoadError message={error} onRetry={() => void load()} />}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-72 flex-1">
          <Tabs
            label="Conflicts"
            panelId="conflicts-panel"
            value={tab}
            onChange={(next) => {
              setTab(next);
              if (selectedId) select(null);
            }}
            tabs={[
              ['open', `To settle (${open})`],
              ['settled', `Settled (${settled})`],
              ['rules', 'Rules'],
            ]}
          />
        </div>
        {runButton}
      </div>
      {outcome && (
        <NoticeBanner tone="info" role="status">
          {outcome}
        </NoticeBanner>
      )}

      <div id="conflicts-panel" role="tabpanel" aria-labelledby={`conflicts-panel-${tab}`}>
        {tab === 'rules' ? (
          <RulesTab data={data} caseId={investigationId} onChanged={load} />
        ) : data.inconsistencies.length === 0 ? (
          <Panel>
            <EmptyState
              icon={<ScanSearch className="h-5 w-5" />}
              title="No conflicts found"
              description="Obscura compares dates, places, names, details and files across the whole case. Check again after adding more."
            />
          </Panel>
        ) : (
          <div className="space-y-4">
            <div className="grid gap-2 sm:grid-cols-3">
              <SearchBox label="Find a conflict" value={search} onChange={setSearch} />
              <Select
                aria-label="How serious"
                value={severity}
                options={[
                  { value: 'all', label: 'Serious or not' },
                  ...labelOptions(SEVERITY_LABELS),
                ]}
                onChange={setSeverity}
              />
              <Select
                aria-label="Rule"
                value={rule}
                options={[
                  { value: 'all', label: 'Any rule' },
                  ...data.builtInRules.map((r) => ({ value: r.id, label: r.name })),
                  ...data.customRules.map((r) => ({ value: `custom.${r.id}`, label: r.name })),
                ]}
                onChange={setRule}
              />
            </div>
            <SplitView
 detailId={selectedId}
              list={list}
              detail={
                selected ? (
                  <ConflictReader
                    // A saved or undone decision starts the form afresh.
                    key={`${selected.id}|${selected.status}|${selected.reviewNotes}`}
                    conflict={selected}
                    caseId={investigationId}
                    data={data}
                    onClose={() => select(null)}
                    onSaved={(next) =>
                      setData((prev) =>
                        prev
                          ? {
                              ...prev,
                              inconsistencies: prev.inconsistencies.map((c) =>
                                c.id === next.id ? next : c,
                              ),
                            }
                          : prev,
                      )
                    }
                  />
                ) : null
              }
            />
          </div>
        )}
      </div>
    </div>
  );
}
