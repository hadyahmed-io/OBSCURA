import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  Copy,
  Edit3,
  FilePlus2,
  FileText,
  History,
  Layers,
  Trash2,
} from 'lucide-react';
import {
  createNoteSchema,
  EPISTEMIC_LABELS,
  formatCategoryLabel,
  type EpistemicLabel,
  type InvestigationDetail,
  type InvestigationNoteRecord,
} from '@obscura/shared';
import {
  Badge,
  Button,
  ConfirmDialog,
  EmptyState,
  EpistemicBadge,
  Field,
  Input,
  NoticeBanner,
  Panel,
  ProgressBar,
  Select,
  Textarea,
  type SelectOption,
} from '@obscura/ui';
import { api, ApiClientError } from '../api/client.js';
import { AuditEventRow } from '../components/AuditEventRow.js';
import { AnalysisWorkspaceView } from '../components/analysis/AnalysisWorkspaceView.js';
import { EvidenceRepositoryView } from '../components/evidence/EvidenceRepositoryView.js';
import { EntityExplorerView } from '../components/graph/EntityExplorerView.js';
import { GraphExplorerView } from '../components/graph/GraphExplorerView.js';
import { HypothesesWorkspaceView } from '../components/hypotheses/HypothesesWorkspaceView.js';
import { InvestigationFormModal } from '../components/InvestigationFormModal.js';
import { TimelineExplorerView } from '../components/timeline/TimelineExplorerView.js';
import {
  formatRelativeTime,
  formatUtcTimestamp,
  priorityTone,
  statusTone,
} from '../lib/presenters.js';
import { extractZodFieldErrors, type FieldErrorMap } from '../lib/validation.js';
import { useToastStore, useUiStore } from '../stores/ui-store.js';
import { useUndoStore } from '../stores/undo-store.js';

type WorkspaceTab =
  | 'overview'
  | 'notes'
  | 'evidence'
  | 'entities'
  | 'graph'
  | 'timeline'
  | 'inconsistencies'
  | 'hypotheses'
  | 'audit';

const WORKSPACE_TABS: Array<{ id: WorkspaceTab; label: string; phase?: string }> = [
  { id: 'overview', label: 'Overview' },
  { id: 'notes', label: 'Analyst Notes' },
  { id: 'evidence', label: 'Evidence' },
  { id: 'entities', label: 'Entities' },
  { id: 'graph', label: 'Graph' },
  { id: 'timeline', label: 'Timeline' },
  { id: 'inconsistencies', label: 'Inconsistencies' },
  { id: 'hypotheses', label: 'Hypotheses' },
  { id: 'audit', label: 'Audit History' },
];

export function InvestigationWorkspacePage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const pushToast = useToastStore((s) => s.push);
  const pushUndo = useUndoStore((s) => s.push);
  const setActiveContext = useUiStore((s) => s.setActiveInvestigationContext);

  const [detail, setDetail] = useState<InvestigationDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('overview');
  const [graphFocusEntityId, setGraphFocusEntityId] = useState<string | null>(null);

  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  // Note composer state
  const [editingNote, setEditingNote] = useState<InvestigationNoteRecord | null>(null);
  const [noteTitle, setNoteTitle] = useState('');
  const [noteContent, setNoteContent] = useState('');
  const [noteLabel, setNoteLabel] = useState<EpistemicLabel>('observation');
  const [noteErrors, setNoteErrors] = useState<FieldErrorMap>({});
  const [savingNote, setSavingNote] = useState(false);

  const epistemicOptions = useMemo<SelectOption[]>(
    () =>
      EPISTEMIC_LABELS.map((label) => ({
        value: label,
        label: formatCategoryLabel(label),
      })),
    [],
  );

  const load = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setError(null);
    try {
      const res = await api.investigations.get(id);
      setDetail(res);
      setActiveContext({ id: res.id, title: res.title });
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to load investigation.');
      setActiveContext(null);
    } finally {
      setLoading(false);
    }
  }, [id, setActiveContext]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const onMutated = () => void load();
    window.addEventListener('obscura:data-mutated', onMutated);
    return () => window.removeEventListener('obscura:data-mutated', onMutated);
  }, [load]);

  const clearNoteError = (field: string) => {
    if (noteErrors[field]) {
      setNoteErrors((prev) => {
        const next = { ...prev };
        delete next[field];
        return next;
      });
    }
  };

  const handleSaveNote = async (e: FormEvent) => {
    e.preventDefault();
    if (!detail) return;

    const parsed = createNoteSchema.safeParse({
      title: noteTitle,
      content: noteContent,
      epistemicLabel: noteLabel,
    });
    if (!parsed.success) {
      const nextErrors = extractZodFieldErrors(parsed);
      setNoteErrors(nextErrors);
      const firstKey = Object.keys(nextErrors)[0];
      if (firstKey === 'title') document.getElementById('note-title')?.focus();
      else if (firstKey === 'content') document.getElementById('note-content')?.focus();
      return;
    }

    setNoteErrors({});
    setSavingNote(true);
    try {
      if (editingNote) {
        const prevNote = {
          title: editingNote.title,
          content: editingNote.content,
          epistemicLabel: editingNote.epistemicLabel,
        };
        const nextNote = parsed.data;
        const noteId = editingNote.id;
        await api.investigations.updateNote(detail.id, noteId, nextNote);
        pushUndo({
          label: `Edit note "${nextNote.title}"`,
          undo: async () => {
            await api.investigations.updateNote(detail.id, noteId, prevNote);
          },
          redo: async () => {
            await api.investigations.updateNote(detail.id, noteId, nextNote);
          },
        });
        pushToast({ tone: 'success', title: 'Note updated' });
      } else {
        await api.investigations.createNote(detail.id, parsed.data);
        pushToast({ tone: 'success', title: 'Analyst note recorded' });
      }
      setEditingNote(null);
      setNoteTitle('');
      setNoteContent('');
      setNoteLabel('observation');
      await load();
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'Failed to save note',
        description: err instanceof ApiClientError ? err.message : 'Validation failed.',
      });
    } finally {
      setSavingNote(false);
    }
  };

  const handleDeleteNote = async (note: InvestigationNoteRecord) => {
    if (!detail) return;
    try {
      await api.investigations.deleteNote(detail.id, note.id);
      pushToast({ tone: 'info', title: 'Note deleted', description: note.title });
      await load();
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'Unable to delete note',
        description: err instanceof ApiClientError ? err.message : 'Request failed.',
      });
    }
  };

  const handleArchiveToggle = async () => {
    if (!detail) return;
    setBusy(true);
    try {
      if (detail.status === 'archived') {
        await api.investigations.reopen(detail.id);
        pushToast({ tone: 'success', title: 'Investigation reopened' });
      } else {
        await api.investigations.archive(detail.id);
        pushToast({ tone: 'info', title: 'Investigation archived' });
      }
      await load();
    } finally {
      setBusy(false);
    }
  };

  const handleDuplicate = async () => {
    if (!detail) return;
    setBusy(true);
    try {
      const cloned = await api.investigations.duplicate(detail.id, { includeNotes: true });
      pushToast({
        tone: 'success',
        title: 'Investigation duplicated',
        description: `Opening "${cloned.title}"`,
      });
      navigate(`/investigations/${cloned.id}`);
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteConfirm = async (typed?: string) => {
    if (!detail || !typed) return;
    setBusy(true);
    try {
      await api.investigations.remove(detail.id, typed);
      setActiveContext(null);
      pushToast({ tone: 'warning', title: 'Investigation deleted' });
      navigate('/investigations');
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'Deletion blocked',
        description: err instanceof ApiClientError ? err.message : 'Title mismatch.',
      });
    } finally {
      setBusy(false);
    }
  };

  if (loading && !detail) {
    return <div className="p-6 text-xs text-[#738096]">Loading investigation workspace…</div>;
  }

  if (error || !detail) {
    return (
      <div className="max-w-lg mx-auto py-12">
        <EmptyState
          title="Investigation unavailable"
          description={error ?? 'This investigation record could not be found.'}
          action={
            <Button variant="secondary" size="sm" onClick={() => navigate('/investigations')}>
              Back to Investigations
            </Button>
          }
        />
      </div>
    );
  }

  return (
    <div className="space-y-4 max-w-[1440px] mx-auto">
      {/* Classified Dossier Masthead */}
      <div className="relative overflow-hidden rounded-[10px] border border-[#252A36] bg-[#10131B] px-5 py-4 shadow-[0_8px_28px_rgba(0,0,0,0.45)]">
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute inset-y-0 left-0 w-[3px] ${
            detail.isDemo ? 'bg-[#9874D9]' : 'bg-[#C6283D]'
          }`}
        />
        <div className="flex flex-wrap items-start justify-between gap-4 pl-1">
          <div className="min-w-0 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#848C9C]">
              <Link
                to="/investigations"
                className="inline-flex items-center gap-1 hover:text-[#E8EAF0] transition-colors"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Investigations</span>
              </Link>
              <span>/</span>
              <span className="font-mono text-[11px] uppercase tracking-wider text-[#C6283D]">
                CASE #{detail.id.slice(0, 8).toUpperCase()}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <h1
                dir="auto"
                className="text-[22px] font-semibold tracking-[-0.02em] text-[#E8EAF0] leading-tight"
              >
                {detail.title}
              </h1>
              {detail.isDemo && (
                <Badge tone="violet" dot>
                  FICTIONAL DEMO
                </Badge>
              )}
              <Badge tone={statusTone(detail.status)} dot>
                {detail.status.replace('_', ' ')}
              </Badge>
              <Badge tone={priorityTone(detail.priority)} mono>
                {detail.priority}
              </Badge>
              <Badge tone="neutral">{formatCategoryLabel(detail.category)}</Badge>
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#9299A8]">
              <span>Lead: {detail.ownerName}</span>
              <span className="font-mono text-[11px]">
                Created {formatUtcTimestamp(detail.createdAt)}
              </span>
              <span>Updated {formatRelativeTime(detail.updatedAt)}</span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              leftIcon={<FileText className="h-3.5 w-3.5" />}
              onClick={() => navigate(`/reports?investigationId=${detail.id}`)}
            >
              Report
            </Button>
            <Button
              variant="secondary"
              size="sm"
              leftIcon={<Edit3 className="h-3.5 w-3.5" />}
              onClick={() => setEditOpen(true)}
            >
              Edit Metadata
            </Button>
            <Button
              variant="secondary"
              size="sm"
              leftIcon={<Copy className="h-3.5 w-3.5" />}
              loading={busy}
              onClick={() => void handleDuplicate()}
            >
              Duplicate
            </Button>
            <Button
              variant="secondary"
              size="sm"
              leftIcon={
                detail.status === 'archived' ? (
                  <ArchiveRestore className="h-3.5 w-3.5" />
                ) : (
                  <Archive className="h-3.5 w-3.5" />
                )
              }
              loading={busy}
              onClick={() => void handleArchiveToggle()}
            >
              {detail.status === 'archived' ? 'Reopen' : 'Archive'}
            </Button>
            <Button
              variant="danger"
              size="sm"
              leftIcon={<Trash2 className="h-3.5 w-3.5" />}
              onClick={() => setDeleteOpen(true)}
            >
              Delete
            </Button>
          </div>
        </div>
      </div>

      {/* Persistent Dossier Section Tabs */}
      <div
        role="tablist"
        aria-label="Investigation sections"
        className="flex flex-wrap items-center gap-1 border-b border-[#202532] pb-2.5"
      >
        {WORKSPACE_TABS.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveTab(tab.id)}
              className={`relative inline-flex items-center gap-1.5 rounded-[6px] px-3 py-1.5 text-[12.5px] font-medium leading-none whitespace-nowrap transition-colors cursor-pointer ${
                active
                  ? 'bg-[#1D1218] text-[#E8EAF0] border border-[#5B2331]'
                  : 'text-[#9299A8] hover:text-[#E8EAF0] hover:bg-[#151923] border border-transparent'
              }`}
            >
              <span>{tab.label}</span>
              {tab.id === 'notes' && (
                <span className="font-mono text-[10.5px] text-[#8E96A6]">{detail.notes.length}</span>
              )}
              {tab.id === 'evidence' && (
                <span className="font-mono text-[10.5px] text-[#8E96A6]">{detail.evidenceCount}</span>
              )}
              {tab.id === 'entities' && (
                <span className="font-mono text-[10.5px] text-[#8E96A6]">{detail.entityCount}</span>
              )}
              {tab.id === 'timeline' && (
                <span className="font-mono text-[10.5px] text-[#8E96A6]">{detail.eventCount}</span>
              )}
              {tab.id === 'inconsistencies' && (
                <span
                  className={`font-mono text-[10.5px] ${
                    detail.unresolvedInconsistencyCount > 0 ? 'text-[#F2939F]' : 'text-[#8E96A6]'
                  }`}
                >
                  {detail.unresolvedInconsistencyCount}
                </span>
              )}
              {tab.id === 'hypotheses' && (
                <span className="font-mono text-[10.5px] text-[#8E96A6]">{detail.hypothesisCount}</span>
              )}
              {tab.id === 'audit' && (
                <span className="font-mono text-[10.5px] text-[#8E96A6]">
                  {detail.recentActivity.length}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Tab Content */}
      {activeTab === 'overview' && (
        <div className="space-y-5">
          {detail.isDemo && (
            <NoticeBanner tone="epistemic" title="DEMO ENVIRONMENT — Isolated Fictional Case">
              All people, vessels, organizations, financial accounts, and evidence records in this
              workspace are entirely fictional and isolated from your real investigations.
            </NoticeBanner>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-8 space-y-5">
              <Panel title="Case Scope & Background">
                <p
                  dir="auto"
                  className="text-[13px] leading-relaxed text-[#CBD4E2] whitespace-pre-wrap"
                >
                  {detail.description ||
                    'No case description recorded yet. Edit case metadata to document initial scope and context.'}
                </p>
              </Panel>

              <Panel title="Investigative Objectives">
                <p
                  dir="auto"
                  className="text-[13px] leading-relaxed text-[#CBD4E2] whitespace-pre-wrap"
                >
                  {detail.objectives || 'No explicit investigative objectives specified yet.'}
                </p>
              </Panel>

              <Panel
                title={`Recent Analyst Notes (${detail.notes.length})`}
                subtitle="Explicitly classified by epistemic standing — always separated from raw evidence."
                actions={
                  <Button variant="secondary" size="xs" onClick={() => setActiveTab('notes')}>
                    Manage Notes
                  </Button>
                }
              >
                {detail.notes.length === 0 ? (
                  <p className="text-xs text-[#8693A8]">
                    No analyst notes recorded yet. Notes preserve the distinction between documented
                    facts, reported claims, observations, assumptions, inferences, and hypotheses.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {detail.notes.slice(0, 4).map((note) => (
                      <div
                        key={note.id}
                        className="rounded-[7px] border border-[#222B3B] bg-[#0F141D] p-3.5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p dir="auto" className="text-[13px] font-semibold text-[#F1F3F6]">
                            {note.title}
                          </p>
                          <EpistemicBadge category={note.epistemicLabel} />
                        </div>
                        <p
                          dir="auto"
                          className="mt-2 text-xs text-[#A7B4C7] leading-relaxed line-clamp-3 whitespace-pre-wrap"
                        >
                          {note.content}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </Panel>
            </div>

            <div className="lg:col-span-4 space-y-5">
              <Panel
                title="Case Workspace Coverage"
                subtitle="Select any subsystem to open its records directly."
              >
                <div className="space-y-4">
                  <div>
                    <div className="flex items-center justify-between text-xs text-[#95A2B7] mb-1.5">
                      <span>Completion Progress</span>
                    </div>
                    <ProgressBar value={detail.progress} />
                  </div>

                  <div className="grid grid-cols-2 gap-2 pt-2 border-t border-[#1E2634]">
                    {(
                      [
                        { label: 'Evidence', val: detail.evidenceCount, tab: 'evidence' as const },
                        { label: 'Entities', val: detail.entityCount, tab: 'entities' as const },
                        { label: 'Events', val: detail.eventCount, tab: 'timeline' as const },
                        { label: 'Notes', val: detail.noteCount, tab: 'notes' as const },
                        { label: 'Hypotheses', val: detail.hypothesisCount, tab: 'hypotheses' as const },
                        {
                          label: 'Open Flags',
                          val: detail.unresolvedInconsistencyCount,
                          tab: 'inconsistencies' as const,
                          alert: detail.unresolvedInconsistencyCount > 0,
                        },
                      ] as const
                    ).map((item) => (
                      <button
                        key={item.label}
                        type="button"
                        onClick={() => setActiveTab(item.tab)}
                        className="rounded-[6px] border border-[#222B3B] bg-[#0F141D] px-3 py-2.5 text-left hover:border-[#374866] hover:bg-[#151D2B] transition-colors cursor-pointer"
                      >
                        <p className="text-[11px] font-medium text-[#8B98AE]">{item.label}</p>
                        <p
                          className={`mt-1 font-mono text-lg font-semibold tabular-nums ${
                            'alert' in item && item.alert ? 'text-[#F3969E]' : 'text-[#EDF1F7]'
                          }`}
                        >
                          {item.val}
                        </p>
                      </button>
                    ))}
                  </div>
                </div>
              </Panel>

              <Panel title="Case Tags">
                {detail.tags.length === 0 ? (
                  <p className="text-xs text-[#7E8BA0]">No tags assigned.</p>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {detail.tags.map((tag) => (
                      <Badge key={tag.id} tone="info" mono>
                        #{tag.name}
                      </Badge>
                    ))}
                  </div>
                )}
              </Panel>
            </div>
          </div>
        </div>
      )}

      {activeTab === 'notes' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <Panel
            title={editingNote ? 'Edit Analyst Note' : 'Record Analyst Note'}
            subtitle="Classify epistemic standing explicitly; notes remain separate from raw evidence."
          >
            <form noValidate onSubmit={handleSaveNote} className="space-y-3.5">
              <Field label="Note Title" htmlFor="note-title" required error={noteErrors.title}>
                <Input
                  id="note-title"
                  value={noteTitle}
                  invalid={Boolean(noteErrors.title)}
                  aria-required="true"
                  onChange={(e) => {
                    setNoteTitle(e.target.value);
                    clearNoteError('title');
                  }}
                  placeholder="e.g., Manifest discrepancy at berth 4"
                />
              </Field>

              <Field label="Epistemic Classification" htmlFor="note-epistemic">
                <Select
                  id="note-epistemic"
                  aria-label="Epistemic Classification"
                  value={noteLabel}
                  options={epistemicOptions}
                  onChange={(val) => setNoteLabel(val as EpistemicLabel)}
                />
              </Field>

              <Field label="Note Content" htmlFor="note-content" required error={noteErrors.content}>
                <Textarea
                  id="note-content"
                  value={noteContent}
                  invalid={Boolean(noteErrors.content)}
                  aria-required="true"
                  onChange={(e) => {
                    setNoteContent(e.target.value);
                    clearNoteError('content');
                  }}
                  placeholder="Document observations, source citations, or open questions…"
                  rows={6}
                />
              </Field>

              <div className="flex items-center gap-2">
                <Button
                  type="submit"
                  variant="primary"
                  size="sm"
                  loading={savingNote}
                  leftIcon={<FilePlus2 className="h-3.5 w-3.5" />}
                >
                  {editingNote ? 'Update Note' : 'Save Note'}
                </Button>
                {editingNote && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setEditingNote(null);
                      setNoteTitle('');
                      setNoteContent('');
                      setNoteLabel('observation');
                      setNoteErrors({});
                    }}
                  >
                    Cancel Edit
                  </Button>
                )}
              </div>
            </form>
          </Panel>

          <div className="lg:col-span-2 space-y-3">
            {detail.notes.length === 0 ? (
              <EmptyState
                title="No analyst notes recorded"
                description="Use the form on the left to attach structured observations, assumptions, or source-reported notes to this investigation."
              />
            ) : (
              detail.notes.map((note) => (
                <Panel key={note.id}>
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 dir="auto" className="text-sm font-semibold text-[#F1F3F6]">
                          {note.title}
                        </h3>
                        <EpistemicBadge category={note.epistemicLabel} />
                      </div>
                      <p className="mt-0.5 text-xs text-[#808DA3]">
                        {note.authorName} · Updated {formatRelativeTime(note.updatedAt)}
                      </p>
                    </div>
                    <div className="flex items-center gap-1">
                      <Button
                        variant="ghost"
                        size="xs"
                        aria-label={`Edit note ${note.title}`}
                        onClick={() => {
                          setEditingNote(note);
                          setNoteTitle(note.title);
                          setNoteContent(note.content);
                          setNoteLabel(note.epistemicLabel);
                          setNoteErrors({});
                        }}
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="xs"
                        aria-label={`Delete note ${note.title}`}
                        onClick={() => void handleDeleteNote(note)}
                      >
                        <Trash2 className="h-3.5 w-3.5 text-[#F3969E]" />
                      </Button>
                    </div>
                  </div>
                  <p
                    dir="auto"
                    className="mt-3 text-[13px] leading-relaxed text-[#CBD4E2] whitespace-pre-wrap"
                  >
                    {note.content}
                  </p>
                </Panel>
              ))
            )}
          </div>
        </div>
      )}

      {activeTab === 'evidence' && (
        <EvidenceRepositoryView
          investigationId={detail.id}
          onEvidenceMutated={() => void load()}
        />
      )}

      {activeTab === 'entities' && (
        <EntityExplorerView
          investigationId={detail.id}
          onEntityMutated={() => void load()}
          onInspectInGraph={(entityId) => {
            setGraphFocusEntityId(entityId);
            setActiveTab('graph');
          }}
        />
      )}

      {activeTab === 'graph' && (
        <GraphExplorerView
          investigationId={detail.id}
          initialFocusEntityId={graphFocusEntityId}
          onGraphMutated={() => void load()}
        />
      )}

      {activeTab === 'timeline' && (
        <TimelineExplorerView
          investigationId={detail.id}
          onTimelineMutated={() => void load()}
        />
      )}

      {activeTab === 'inconsistencies' && (
        <AnalysisWorkspaceView
          investigationId={detail.id}
          onAnalysisMutated={() => void load()}
        />
      )}

      {activeTab === 'hypotheses' && (
        <HypothesesWorkspaceView
          investigationId={detail.id}
          onHypothesesMutated={() => void load()}
        />
      )}

      {activeTab === 'audit' && (
        <Panel
          title="Investigation Audit History"
          subtitle="Immutable sequence of recorded actions; expand rows to inspect redacted before/after diffs."
          noPadding
        >
          {detail.recentActivity.length === 0 ? (
            <div className="p-6">
              <EmptyState
                icon={<History className="h-5 w-5" />}
                title="No audit events"
                description="Mutations to this investigation will be logged here automatically."
              />
            </div>
          ) : (
            detail.recentActivity.map((evt) => <AuditEventRow key={evt.id} event={evt} />)
          )}
        </Panel>
      )}

      {activeTab !== 'overview' &&
        activeTab !== 'notes' &&
        activeTab !== 'evidence' &&
        activeTab !== 'entities' &&
        activeTab !== 'graph' &&
        activeTab !== 'timeline' &&
        activeTab !== 'inconsistencies' &&
        activeTab !== 'hypotheses' &&
        activeTab !== 'audit' && (
        <Panel>
          <EmptyState
            icon={<Layers className="h-5 w-5" />}
            title={`Module Scheduled for Upcoming Phase (${WORKSPACE_TABS.find((t) => t.id === activeTab)?.phase ?? ''})`}
            description="The normalized PostgreSQL tables and domain types for this subsystem are already provisioned in Phase 1. Core algorithms and interactive tooling for this tab will be delivered in its designated build phase without simulated placeholder data."
            action={
              <Button variant="secondary" size="sm" onClick={() => setActiveTab('overview')}>
                Return to Overview
              </Button>
            }
          />
        </Panel>
      )}

      <InvestigationFormModal
        open={editOpen}
        onClose={() => setEditOpen(false)}
        existing={detail}
        onSaved={() => void load()}
      />

      <ConfirmDialog
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        onConfirm={handleDeleteConfirm}
        loading={busy}
        title="Delete Investigation Permanently"
        description="This permanently removes this investigation and its notes. An immutable deletion record will remain in your global Activity Log."
        confirmLabel="Delete Permanently"
        requireTypedMatch={detail.title}
      />
    </div>
  );
}
