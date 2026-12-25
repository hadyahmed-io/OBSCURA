import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  Download,
  FileCode2,
  Link2,
  Plus,
  RefreshCw,
  Save,
  ShieldCheck,
  Trash2,
  Unlink,
  X,
} from 'lucide-react';
import {
  ENTITY_TYPES,
  EVIDENCE_TYPES,
  formatCategoryLabel,
  formatFileSize,
  updateEvidenceSchema,
  type EntityType,
  type EvidenceDetail,
  type EvidenceIntegrityCheckResult,
  type EvidenceType,
  type LinkedEntityRef,
  type LinkedEventRef,
} from '@obscura/shared';
import {
  Badge,
  Button,
  ConfirmDialog,
  CopyableHash,
  Field,
  Input,
  NoticeBanner,
  Panel,
  Select,
  Textarea,
  type SelectOption,
} from '@obscura/ui';
import { api, ApiClientError } from '../../api/client.js';
import { formatRelativeTime, formatUtcTimestamp } from '../../lib/presenters.js';
import { extractZodFieldErrors, type FieldErrorMap } from '../../lib/validation.js';
import { useToastStore } from '../../stores/ui-store.js';
import { AuditEventRow } from '../AuditEventRow.js';

type InspectorTab = 'overview' | 'extracted' | 'integrity' | 'relationships' | 'audit';

const INLINE_IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);

interface EvidenceInspectorProps {
  investigationId: string;
  evidenceId: string;
  onClose?: () => void;
  onChanged: () => void;
  onDeleted: () => void;
  onSelectEvidence?: (evidenceId: string) => void;
}

export function EvidenceInspector({
  investigationId,
  evidenceId,
  onClose,
  onChanged,
  onDeleted,
  onSelectEvidence,
}: EvidenceInspectorProps) {
  const pushToast = useToastStore((s) => s.push);
  const [detail, setDetail] = useState<EvidenceDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<InspectorTab>('overview');

  // Metadata editing state
  const [editMode, setEditMode] = useState(false);
  const [editTitle, setEditTitle] = useState('');
  const [editType, setEditType] = useState<EvidenceType>('document');
  const [editSource, setEditSource] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [editTags, setEditTags] = useState('');
  const [editErrors, setEditErrors] = useState<FieldErrorMap>({});
  const [savingMeta, setSavingMeta] = useState(false);

  // Integrity / Reprocess / Delete state
  const [verifying, setVerifying] = useState(false);
  const [verifyResult, setVerifyResult] = useState<EvidenceIntegrityCheckResult | null>(null);
  const [reprocessing, setReprocessing] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // Relationships state
  const [linkTargets, setLinkTargets] = useState<{
    entities: LinkedEntityRef[];
    events: LinkedEventRef[];
  }>({ entities: [], events: [] });
  const [existingEntityId, setExistingEntityId] = useState('');
  const [newEntityName, setNewEntityName] = useState('');
  const [newEntityType, setNewEntityType] = useState<EntityType>('person');
  const [existingEventId, setExistingEventId] = useState('');
  const [newEventTitle, setNewEventTitle] = useState('');
  const [newEventDateText, setNewEventDateText] = useState('');
  const [linkError, setLinkError] = useState<string | null>(null);
  const [linking, setLinking] = useState(false);

  const evidenceTypeOptions = useMemo<SelectOption[]>(
    () => EVIDENCE_TYPES.map((t) => ({ value: t, label: formatCategoryLabel(t) })),
    [],
  );

  const entityTypeOptions = useMemo<SelectOption[]>(
    () => ENTITY_TYPES.map((t) => ({ value: t, label: formatCategoryLabel(t) })),
    [],
  );

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [ev, targets] = await Promise.all([
        api.evidence.get(investigationId, evidenceId),
        api.evidence.listLinkTargets(investigationId),
      ]);
      setDetail(ev);
      setLinkTargets(targets);
      setEditTitle(ev.title);
      setEditType(ev.evidenceType);
      setEditSource(ev.source);
      setEditDescription(ev.description);
      setEditNotes(ev.notes);
      setEditTags(ev.tags.map((t) => t.name).join(', '));
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to load evidence details.');
    } finally {
      setLoading(false);
    }
  }, [investigationId, evidenceId]);

  useEffect(() => {
    setVerifyResult(null);
    setEditMode(false);
    setLinkError(null);
    void load();
  }, [load]);

  const handleSaveMetadata = async (e: FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    const tags = editTags
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);

    const parsed = updateEvidenceSchema.safeParse({
      title: editTitle,
      evidenceType: editType,
      source: editSource,
      description: editDescription,
      notes: editNotes,
      tags,
    });
    if (!parsed.success) {
      setEditErrors(extractZodFieldErrors(parsed));
      return;
    }

    setEditErrors({});
    setSavingMeta(true);
    try {
      const updated = await api.evidence.update(investigationId, detail.id, parsed.data);
      setDetail(updated);
      setEditMode(false);
      onChanged();
      pushToast({
        tone: 'success',
        title: 'Evidence metadata updated',
        description: 'Original file bytes untouched; change logged in audit trail.',
      });
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'Update failed',
        description: err instanceof ApiClientError ? err.message : 'Unable to save metadata.',
      });
    } finally {
      setSavingMeta(false);
    }
  };

  const handleVerifyIntegrity = async () => {
    if (!detail) return;
    setVerifying(true);
    try {
      const result = await api.evidence.verify(investigationId, detail.id);
      setVerifyResult(result);
      await load();
      pushToast({
        tone: result.verified ? 'success' : 'danger',
        title: result.verified ? 'SHA-256 integrity verified' : 'Integrity verification failed',
        description: result.verified
          ? 'Stored file matches recorded import digest byte-for-byte.'
          : result.note,
      });
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'Verification error',
        description: err instanceof ApiClientError ? err.message : 'Unable to verify file.',
      });
    } finally {
      setVerifying(false);
    }
  };

  const handleReprocess = async () => {
    if (!detail) return;
    setReprocessing(true);
    try {
      const updated = await api.evidence.reprocess(investigationId, detail.id);
      setDetail(updated);
      onChanged();
      pushToast({
        tone: 'success',
        title: 'Processors re-executed',
        description: `${updated.extractedContents.length} processor output(s) refreshed.`,
      });
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'Reprocessing failed',
        description: err instanceof ApiClientError ? err.message : 'Unable to reprocess evidence.',
      });
    } finally {
      setReprocessing(false);
    }
  };

  const handleDelete = async () => {
    if (!detail) return;
    setDeleting(true);
    try {
      await api.evidence.remove(investigationId, detail.id);
      setDeleteOpen(false);
      pushToast({
        tone: 'warning',
        title: 'Evidence removed',
        description: `"${detail.title}" deleted and recorded in audit trail.`,
      });
      onDeleted();
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'Deletion blocked',
        description: err instanceof ApiClientError ? err.message : 'Unable to delete evidence.',
      });
    } finally {
      setDeleting(false);
    }
  };

  const handleLinkEntity = async (e: FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    setLinkError(null);
    if (!existingEntityId && !newEntityName.trim()) {
      setLinkError('Choose an existing entity or enter a new entity name to link.');
      return;
    }
    setLinking(true);
    try {
      const updated = existingEntityId
        ? await api.evidence.linkEntity(investigationId, detail.id, { entityId: existingEntityId })
        : await api.evidence.linkEntity(investigationId, detail.id, {
            createEntity: {
              name: newEntityName.trim(),
              entityType: newEntityType,
              description: '',
            },
          });
      setDetail(updated);
      setExistingEntityId('');
      setNewEntityName('');
      const refreshedTargets = await api.evidence.listLinkTargets(investigationId);
      setLinkTargets(refreshedTargets);
      onChanged();
      pushToast({ tone: 'success', title: 'Entity linked to evidence' });
    } catch (err) {
      setLinkError(err instanceof ApiClientError ? err.message : 'Unable to link entity.');
    } finally {
      setLinking(false);
    }
  };

  const handleLinkEvent = async (e: FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    setLinkError(null);
    if (!existingEventId && !newEventTitle.trim()) {
      setLinkError('Choose an existing event or enter a new event title to link.');
      return;
    }
    setLinking(true);
    try {
      const updated = existingEventId
        ? await api.evidence.linkEvent(investigationId, detail.id, { eventId: existingEventId })
        : await api.evidence.linkEvent(investigationId, detail.id, {
            createEvent: {
              title: newEventTitle.trim(),
              category: 'general',
              rawDateText: newEventDateText.trim() || undefined,
              description: '',
            },
          });
      setDetail(updated);
      setExistingEventId('');
      setNewEventTitle('');
      setNewEventDateText('');
      const refreshedTargets = await api.evidence.listLinkTargets(investigationId);
      setLinkTargets(refreshedTargets);
      onChanged();
      pushToast({ tone: 'success', title: 'Event linked to evidence' });
    } catch (err) {
      setLinkError(err instanceof ApiClientError ? err.message : 'Unable to link event.');
    } finally {
      setLinking(false);
    }
  };

  const copySha256 = async () => {
    if (!detail?.sha256Hash) return;
    try {
      await navigator.clipboard.writeText(detail.sha256Hash);
      pushToast({ tone: 'info', title: 'SHA-256 copied to clipboard' });
    } catch {
      pushToast({ tone: 'warning', title: 'Clipboard unavailable' });
    }
  };

  if (loading && !detail) {
    return (
      <Panel title="Evidence Inspector">
        <p className="text-xs text-[#738096]">Loading evidence record…</p>
      </Panel>
    );
  }

  if (error || !detail) {
    return (
      <Panel title="Evidence Inspector">
        <p className="text-xs text-[#F39AA2]">{error ?? 'Evidence item unavailable.'}</p>
      </Panel>
    );
  }

  const csvExtract = detail.extractedContents.find(
    (c) => c.processorName === 'structured-data' && c.metadata?.format === 'csv',
  );
  const textExtract = detail.extractedContents.find((c) => Boolean(c.extractedText));
  const isPreviewableImage = detail.hasFile && detail.mimeType && INLINE_IMAGE_MIMES.has(detail.mimeType);

  const availableEntities = linkTargets.entities.filter(
    (ent) => !detail.relatedEntities.some((linked) => linked.id === ent.id),
  );
  const availableEvents = linkTargets.events.filter(
    (evt) => !detail.relatedEvents.some((linked) => linked.id === evt.id),
  );

  const tabs: Array<{ id: InspectorTab; label: string; count?: number }> = [
    { id: 'overview', label: 'Overview' },
    { id: 'extracted', label: 'Extracted', count: detail.extractedContents.length },
    { id: 'integrity', label: 'Integrity', count: detail.versions.length },
    {
      id: 'relationships',
      label: 'Links',
      count: detail.relatedEntities.length + detail.relatedEvents.length,
    },
    { id: 'audit', label: 'History', count: detail.auditHistory.length },
  ];

  return (
    <div className="rounded-[8px] border border-[#283347] bg-[#141A24] shadow-[0_8px_24px_rgba(0,0,0,0.35),inset_0_1px_0_rgba(255,255,255,0.04)] overflow-hidden flex flex-col">
      {/* Inspector Header */}
      <div className="border-b border-[#212A3A] bg-[#101620] px-4 py-3.5 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge tone="info">{formatCategoryLabel(detail.evidenceType)}</Badge>
            <Badge
              tone={
                detail.processingStatus === 'completed'
                  ? 'success'
                  : detail.processingStatus === 'failed'
                    ? 'danger'
                    : 'warning'
              }
              dot
            >
              {detail.processingStatus}
            </Badge>
            {Boolean(detail.provenance?.mimeMismatch) && (
              <Badge tone="warning" dot>
                MIME Mismatch
              </Badge>
            )}
            {detail.duplicateMatches.length > 0 && (
              <Badge tone="warning" dot>
                {detail.duplicateMatches.length} Duplicate Hash
              </Badge>
            )}
          </div>
          <h2 dir="auto" className="mt-2 text-[15px] font-semibold text-[#F1F3F6] break-words">
            {detail.title}
          </h2>
          <p dir="auto" className="mt-0.5 font-mono text-[11px] text-[#8391A7] truncate">
            {detail.originalFilename ?? 'Manual Record'} · {formatFileSize(detail.fileSize)} ·{' '}
            {detail.mimeType ?? 'no binary'}
          </p>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {detail.hasFile && (
            <a
              href={api.evidence.fileUrl(investigationId, detail.id, false)}
              download
              className="inline-flex h-7 items-center gap-1 rounded-[5px] border border-[#263042] bg-[#141922] px-2 text-xs text-[#D6DCE6] hover:bg-[#1B2230]"
              aria-label="Download original file"
            >
              <Download className="h-3.5 w-3.5" />
            </a>
          )}
          <Button
            variant="ghost"
            size="xs"
            aria-label="Delete evidence"
            onClick={() => setDeleteOpen(true)}
          >
            <Trash2 className="h-3.5 w-3.5 text-[#EF8B94]" />
          </Button>
          {onClose && (
            <Button variant="ghost" size="xs" aria-label="Close inspector" onClick={onClose}>
              <X className="h-3.5 w-3.5" />
            </Button>
          )}
        </div>
      </div>

      {/* Inspector Tabs */}
      <div className="flex flex-wrap items-center gap-1 border-b border-[#1B2230] bg-[#0B0E13] px-3 py-1.5">
        {tabs.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`inline-flex items-center gap-1.5 rounded-[4px] px-2.5 py-1 text-[11.5px] font-medium leading-none transition-colors cursor-pointer ${
              tab === item.id
                ? 'bg-[#172031] text-[#E6EAF0] border border-[#2B3952]'
                : 'text-[#828FA4] hover:text-[#D6DCE6] hover:bg-[#121721] border border-transparent'
            }`}
          >
            <span>{item.label}</span>
            {item.count !== undefined && (
              <span className="font-mono text-[10px] text-[#7D8BA1]">{item.count}</span>
            )}
          </button>
        ))}
      </div>

      {/* Inspector Body */}
      <div className="p-4 space-y-4 max-h-[72vh] overflow-y-auto">
        {tab === 'overview' && (
          <>
            {/* Safe Preview Pane */}
            {isPreviewableImage && (
              <div className="rounded-[5px] border border-[#1F2736] bg-[#090B0E] p-2">
                <p className="font-mono text-[10px] uppercase tracking-wider text-[#647084] mb-2 px-1">
                  Inert Raster Image Preview
                </p>
                <img
                  src={api.evidence.fileUrl(investigationId, detail.id, true)}
                  alt={detail.title}
                  className="max-h-64 mx-auto rounded-[4px] object-contain"
                />
              </div>
            )}

            {!isPreviewableImage && csvExtract && Array.isArray(csvExtract.metadata.headers) && (
              <div className="rounded-[5px] border border-[#1F2736] bg-[#0B0E13] overflow-hidden">
                <div className="border-b border-[#1A212E] px-3 py-2 flex items-center justify-between">
                  <span className="font-mono text-[10px] uppercase tracking-wider text-[#7A879C]">
                    Tabular CSV Preview ({String(csvExtract.metadata.rowCount ?? 0)} rows)
                  </span>
                </div>
                <div className="overflow-x-auto max-h-56">
                  <table className="w-full text-left border-collapse font-mono text-[11px]">
                    <thead>
                      <tr className="border-b border-[#1D2432] bg-[#0E1219] text-[#8E9BB1]">
                        {(csvExtract.metadata.headers as string[]).slice(0, 8).map((h) => (
                          <th key={h} className="px-2.5 py-1.5 font-medium whitespace-nowrap">
                            {h}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {((csvExtract.metadata.sampleRows as Array<Record<string, string>>) ?? [])
                        .slice(0, 6)
                        .map((row, idx) => (
                          <tr key={idx} className="border-b border-[#161C27] last:border-b-0">
                            {(csvExtract.metadata.headers as string[]).slice(0, 8).map((h) => (
                              <td key={h} className="px-2.5 py-1.5 text-[#C4CEDE] whitespace-nowrap">
                                {row[h] ?? ''}
                              </td>
                            ))}
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {!isPreviewableImage && !csvExtract && textExtract?.extractedText && (
              <div className="rounded-[7px] border border-[#222C3D] bg-[#0E131B] overflow-hidden">
                <div className="border-b border-[#1E2736] px-3 py-2 flex items-center justify-between gap-2">
                  <span className="text-[11.5px] font-medium text-[#9BA9BE]">
                    Derived Text Preview ({textExtract.processorName})
                  </span>
                  <Badge tone="neutral">Derived Extract</Badge>
                </div>
                <pre
                  dir="auto"
                  className="p-3.5 text-xs leading-relaxed text-[#CBD4E2] whitespace-pre-wrap break-words max-h-56 overflow-y-auto"
                >
                  {textExtract.extractedText.slice(0, 4000)}
                  {textExtract.extractedText.length > 4000
                    ? '\n… [truncated in preview — see Extracted tab]'
                    : ''}
                </pre>
              </div>
            )}

            {detail.hasFile && !isPreviewableImage && !textExtract?.extractedText && (
              <div className="rounded-[5px] border border-[#1F2736] bg-[#0B0E13] px-3.5 py-3 text-xs text-[#8895AA]">
                Inline rendering is disabled for untrusted binary formats ({detail.mimeType}). Use
                the download button above to inspect the original file offline.
              </div>
            )}

            {/* Metadata & Analyst Notes (Editable without touching original blob) */}
            {editMode ? (
              <form noValidate onSubmit={handleSaveMetadata} className="space-y-3">
                <Field label="Title" htmlFor="ed-title" required error={editErrors.title}>
                  <Input
                    id="ed-title"
                    value={editTitle}
                    invalid={Boolean(editErrors.title)}
                    onChange={(e) => setEditTitle(e.target.value)}
                  />
                </Field>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Field label="Evidence Type" htmlFor="ed-type">
                    <Select
                      id="ed-type"
                      aria-label="Evidence Type"
                      value={editType}
                      options={evidenceTypeOptions}
                      onChange={(val) => setEditType(val as EvidenceType)}
                    />
                  </Field>
                  <Field label="Source" htmlFor="ed-source">
                    <Input
                      id="ed-source"
                      value={editSource}
                      onChange={(e) => setEditSource(e.target.value)}
                    />
                  </Field>
                </div>
                <Field label="Description" htmlFor="ed-desc">
                  <Textarea
                    id="ed-desc"
                    value={editDescription}
                    onChange={(e) => setEditDescription(e.target.value)}
                    rows={2}
                  />
                </Field>
                <Field label="Analyst Notes (Separate from Source)" htmlFor="ed-notes">
                  <Textarea
                    id="ed-notes"
                    value={editNotes}
                    onChange={(e) => setEditNotes(e.target.value)}
                    rows={3}
                  />
                </Field>
                <Field label="Tags (comma-separated)" htmlFor="ed-tags">
                  <Input
                    id="ed-tags"
                    value={editTags}
                    onChange={(e) => setEditTags(e.target.value)}
                  />
                </Field>
                <div className="flex items-center gap-2">
                  <Button
                    type="submit"
                    variant="primary"
                    size="xs"
                    loading={savingMeta}
                    leftIcon={<Save className="h-3.5 w-3.5" />}
                  >
                    Save Metadata
                  </Button>
                  <Button variant="ghost" size="xs" onClick={() => setEditMode(false)}>
                    Cancel
                  </Button>
                </div>
              </form>
            ) : (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <p className="font-mono text-[10px] uppercase tracking-wider text-[#647084]">
                    Evidence Metadata &amp; Provenance
                  </p>
                  <Button variant="secondary" size="xs" onClick={() => setEditMode(true)}>
                    Edit Metadata / Notes
                  </Button>
                </div>

                <div className="relative overflow-hidden rounded-[7px] border border-[#223B34] bg-[#0F1817] p-3.5 space-y-2.5">
                  <span aria-hidden="true" className="absolute inset-y-0 left-0 w-[3px] bg-[#38B58B]" />
                  <div className="flex items-center justify-between gap-2 pl-1">
                    <span className="text-xs font-semibold text-[#84DFC0]">
                      Immutable Source Provenance
                    </span>
                    <Badge tone="success" dot>
                      Original Preserved
                    </Badge>
                  </div>
                  <dl className="space-y-2 text-xs pl-1">
                    <div className="flex justify-between gap-2">
                      <dt className="text-[#879AA0]">Source</dt>
                      <dd dir="auto" className="text-[#EDF1F7] text-right">
                        {detail.source || 'Unspecified'}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-[#879AA0]">Detected Signature</dt>
                      <dd className="font-mono text-[11px] text-[#C2D1E0] text-right">
                        {typeof detail.provenance?.detectedSignature === 'string'
                          ? detail.provenance.detectedSignature
                          : 'Manual entry'}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-[#879AA0]">Imported</dt>
                      <dd className="font-mono text-[11px] text-[#A4B3C7] text-right">
                        {formatUtcTimestamp(detail.importedAt)}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-[#879AA0]">Imported By</dt>
                      <dd className="text-[#DCE4F0] text-right">{detail.createdByName ?? '—'}</dd>
                    </div>
                  </dl>
                  {detail.sha256Hash && (
                    <div className="pt-2 border-t border-[#1D322C] pl-1">
                      <CopyableHash
                        hash={detail.sha256Hash}
                        truncate={16}
                        verified={detail.processingStatus === 'completed'}
                      />
                    </div>
                  )}
                </div>

                {detail.description && (
                  <div>
                    <p className="text-xs font-medium text-[#9BA9BE] mb-1">Description</p>
                    <p
                      dir="auto"
                      className="text-xs leading-relaxed text-[#CBD4E2] whitespace-pre-wrap"
                    >
                      {detail.description}
                    </p>
                  </div>
                )}

                <div className="relative overflow-hidden rounded-[7px] border border-[#342F52] bg-[#141322] p-3">
                  <span aria-hidden="true" className="absolute inset-y-0 left-0 w-[3px] bg-[#A799FA]" />
                  <div className="flex items-center justify-between gap-2 pl-1 mb-1.5">
                    <span className="text-xs font-semibold text-[#CAC0FC]">
                      Analyst Notes (Separate from Source)
                    </span>
                    <Badge tone="violet">Interpretation</Badge>
                  </div>
                  <p
                    dir="auto"
                    className="pl-1 text-xs leading-relaxed text-[#BFC8DC] whitespace-pre-wrap"
                  >
                    {detail.notes || 'No analyst notes recorded yet.'}
                  </p>
                </div>

                {detail.tags.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {detail.tags.map((tag) => (
                      <Badge key={tag.id} tone="info" mono>
                        #{tag.name}
                      </Badge>
                    ))}
                  </div>
                )}
              </div>
            )}
          </>
        )}

        {tab === 'extracted' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs text-[#8B97AB]">
                Derived outputs are stored separately from the immutable original file.
              </p>
              {detail.hasFile && (
                <Button
                  variant="secondary"
                  size="xs"
                  loading={reprocessing}
                  leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
                  onClick={() => void handleReprocess()}
                >
                  Re-run Pipeline
                </Button>
              )}
            </div>

            {detail.processingError && (
              <div className="rounded-[5px] border border-[#D99B43]/40 bg-[#D99B43]/10 px-3 py-2 text-xs text-[#EAC07D]">
                Processing note: {detail.processingError}
              </div>
            )}

            {detail.extractedContents.length === 0 ? (
              <p className="text-xs text-[#6B778C] py-4">
                No processor outputs generated for this evidence record.
              </p>
            ) : (
              detail.extractedContents.map((ext) => (
                <div
                  key={ext.id}
                  className="rounded-[5px] border border-[#1E2634] bg-[#0B0E13] overflow-hidden"
                >
                  <div className="flex items-center justify-between gap-2 border-b border-[#19202D] px-3 py-2">
                    <div className="flex items-center gap-2">
                      <FileCode2 className="h-3.5 w-3.5 text-[#5B8DEF]" />
                      <span className="font-mono text-xs font-medium text-[#E6EAF0]">
                        {ext.processorName}
                      </span>
                      <Badge tone={ext.status === 'completed' ? 'success' : 'danger'} mono>
                        {ext.status}
                      </Badge>
                    </div>
                    <span className="font-mono text-[10px] text-[#667387]">
                      {formatRelativeTime(ext.extractedAt)}
                    </span>
                  </div>
                  <div className="p-3 space-y-2.5">
                    {ext.errorMessage && (
                      <p className="text-xs text-[#F39AA2]">{ext.errorMessage}</p>
                    )}
                    {ext.extractedText && (
                      <div>
                        <p className="font-mono text-[10px] uppercase text-[#647084] mb-1">
                          Extracted Text
                        </p>
                        <pre
                          dir="auto"
                          className="rounded-[5px] border border-[#1E2736] bg-[#0C1017] p-3 text-xs leading-relaxed text-[#CBD4E2] whitespace-pre-wrap break-words max-h-64 overflow-y-auto"
                        >
                          {ext.extractedText.slice(0, 6000)}
                          {ext.extractedText.length > 6000
                            ? `\n\n… [showing first 6,000 of ${ext.extractedText.length.toLocaleString()} extracted characters]`
                            : ''}
                        </pre>
                      </div>
                    )}
                    <div>
                      <p className="font-mono text-[10px] uppercase text-[#647084] mb-1">
                        Structured Metadata
                      </p>
                      <pre className="rounded-[4px] border border-[#1A212E] bg-[#090B0E] p-2.5 font-mono text-[10.5px] text-[#9AA7BC] overflow-x-auto max-h-48">
                        {JSON.stringify(ext.metadata, null, 2)}
                      </pre>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {tab === 'integrity' && (
          <div className="space-y-4">
            <div className="rounded-[5px] border border-[#1E2634] bg-[#0B0E13] p-3.5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <p className="font-mono text-[10px] uppercase tracking-wider text-[#647084]">
                  SHA-256 Cryptographic Digest
                </p>
                {detail.sha256Hash && (
                  <Button
                    variant="ghost"
                    size="xs"
                    leftIcon={<Copy className="h-3 w-3" />}
                    onClick={() => void copySha256()}
                  >
                    Copy
                  </Button>
                )}
              </div>

              <p className="font-mono text-[11px] break-all text-[#D6E0F0] bg-[#090B0E] border border-[#1B2230] rounded-[4px] px-2.5 py-2">
                {detail.sha256Hash ?? 'No hash recorded (metadata-only record)'}
              </p>

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="primary"
                  size="xs"
                  loading={verifying}
                  leftIcon={<ShieldCheck className="h-3.5 w-3.5" />}
                  onClick={() => void handleVerifyIntegrity()}
                >
                  Verify Stored File Integrity
                </Button>
                {Boolean(detail.provenance?.clientHashVerified) && (
                  <Badge tone="success" mono>
                    CLIENT &amp; SERVER MATCHED AT IMPORT
                  </Badge>
                )}
              </div>

              {verifyResult && (
                <div
                  className={`rounded-[5px] border px-3 py-2.5 text-xs space-y-1 ${
                    verifyResult.verified
                      ? 'border-[#3FA87B]/40 bg-[#3FA87B]/10 text-[#86D8B2]'
                      : 'border-[#DC5B66]/45 bg-[#DC5B66]/10 text-[#F39AA2]'
                  }`}
                >
                  <div className="flex items-center gap-1.5 font-medium">
                    {verifyResult.verified ? (
                      <CheckCircle2 className="h-4 w-4 shrink-0" />
                    ) : (
                      <AlertTriangle className="h-4 w-4 shrink-0" />
                    )}
                    <span>
                      {verifyResult.verified
                        ? 'Integrity check passed'
                        : 'Integrity discrepancy detected'}
                    </span>
                  </div>
                  <p className="text-[11px] opacity-90 leading-relaxed">{verifyResult.note}</p>
                </div>
              )}

              <NoticeBanner tone="info" title="What SHA-256 integrity verification establishes">
                A matching SHA-256 digest demonstrates that two byte sequences are identical. It
                verifies that stored bytes have not changed since import, but does not independently
                prove authorship, chain of custody, or authenticity prior to acquisition.
              </NoticeBanner>
            </div>

            {detail.duplicateMatches.length > 0 && (
              <div className="rounded-[5px] border border-[#D99B43]/35 bg-[#D99B43]/[0.07] p-3 space-y-2">
                <p className="text-xs font-medium text-[#ECC381]">
                  Identical SHA-256 Content Detected ({detail.duplicateMatches.length})
                </p>
                <div className="space-y-1.5">
                  {detail.duplicateMatches.map((dup) => (
                    <button
                      key={dup.id}
                      type="button"
                      onClick={() => onSelectEvidence?.(dup.id)}
                      className="w-full flex items-center justify-between text-left rounded-[4px] border border-[#2B261C] bg-[#0E1116] px-2.5 py-1.5 text-xs hover:border-[#D99B43]/60 cursor-pointer"
                    >
                      <span className="text-[#E6EAF0] truncate">{dup.title}</span>
                      <span className="font-mono text-[10px] text-[#8E9AB0] shrink-0">
                        {formatRelativeTime(dup.importedAt)}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div>
              <p className="font-mono text-[10px] uppercase tracking-wider text-[#647084] mb-2">
                Immutable Version Record ({detail.versions.length})
              </p>
              <div className="space-y-2">
                {detail.versions.map((ver) => (
                  <div
                    key={ver.id}
                    className="rounded-[5px] border border-[#1B2230] bg-[#0B0E13] px-3 py-2 text-xs"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono font-medium text-[#E6EAF0]">
                        Version {ver.versionNumber} — {ver.changeReason}
                      </span>
                      <span className="font-mono text-[10px] text-[#6B778C]">
                        {formatUtcTimestamp(ver.createdAt)}
                      </span>
                    </div>
                    <p className="mt-1 font-mono text-[10.5px] text-[#7D8BA1] truncate">
                      {ver.sha256Hash ?? 'no digest'} · {formatFileSize(ver.fileSize)}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {tab === 'relationships' && (
          <div className="space-y-5">
            {linkError && (
              <div
                role="alert"
                className="rounded-[5px] border border-[#DC5B66]/45 bg-[#DC5B66]/10 px-3 py-2 text-xs text-[#F39AA2]"
              >
                {linkError}
              </div>
            )}

            {/* Related Entities */}
            <div className="space-y-2.5">
              <p className="font-mono text-[10px] uppercase tracking-wider text-[#647084]">
                Linked Entities ({detail.relatedEntities.length})
              </p>
              {detail.relatedEntities.length === 0 ? (
                <p className="text-xs text-[#6B778C]">No entities linked to this evidence yet.</p>
              ) : (
                <div className="space-y-1.5">
                  {detail.relatedEntities.map((ent) => (
                    <div
                      key={ent.id}
                      className="flex items-center justify-between gap-2 rounded-[5px] border border-[#1C2332] bg-[#0B0E13] px-3 py-2"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <Badge tone="violet" mono>
                          {formatCategoryLabel(ent.entityType)}
                        </Badge>
                        <span className="text-xs font-medium text-[#E6EAF0] truncate">
                          {ent.name}
                        </span>
                      </div>
                      <Button
                        variant="ghost"
                        size="xs"
                        aria-label={`Unlink entity ${ent.name}`}
                        onClick={async () => {
                          const updated = await api.evidence.unlinkEntity(
                            investigationId,
                            detail.id,
                            ent.id,
                          );
                          setDetail(updated);
                          onChanged();
                          pushToast({ tone: 'info', title: 'Entity unlinked' });
                        }}
                      >
                        <Unlink className="h-3.5 w-3.5 text-[#EF8B94]" />
                      </Button>
                    </div>
                  ))}
                </div>
              )}

              <form
                noValidate
                onSubmit={handleLinkEntity}
                className="rounded-[5px] border border-[#1B2230] bg-[#0B0E13] p-3 space-y-2.5"
              >
                <p className="text-[11px] font-medium text-[#B0BACB] flex items-center gap-1.5">
                  <Link2 className="h-3.5 w-3.5 text-[#5B8DEF]" />
                  <span>Link Existing or Create New Entity</span>
                </p>
                {availableEntities.length > 0 && (
                  <Select
                    aria-label="Link existing entity"
                    value={existingEntityId}
                    placeholder="Select existing case entity…"
                    options={[
                      { value: '', label: '— Create a new entity instead —' },
                      ...availableEntities.map((e) => ({
                        value: e.id,
                        label: `${e.name} (${formatCategoryLabel(e.entityType)})`,
                      })),
                    ]}
                    onChange={setExistingEntityId}
                  />
                )}
                {!existingEntityId && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <Input
                      value={newEntityName}
                      onChange={(e) => setNewEntityName(e.target.value)}
                      placeholder="New entity name (e.g., MV Meridian)"
                    />
                    <Select
                      aria-label="New entity type"
                      value={newEntityType}
                      options={entityTypeOptions}
                      onChange={(val) => setNewEntityType(val as EntityType)}
                    />
                  </div>
                )}
                <Button
                  type="submit"
                  variant="secondary"
                  size="xs"
                  loading={linking}
                  leftIcon={<Plus className="h-3.5 w-3.5" />}
                >
                  Link Entity
                </Button>
              </form>
            </div>

            {/* Related Events */}
            <div className="space-y-2.5 pt-3 border-t border-[#1A202C]">
              <p className="font-mono text-[10px] uppercase tracking-wider text-[#647084]">
                Linked Timeline Events ({detail.relatedEvents.length})
              </p>
              {detail.relatedEvents.length === 0 ? (
                <p className="text-xs text-[#6B778C]">No events linked to this evidence yet.</p>
              ) : (
                <div className="space-y-1.5">
                  {detail.relatedEvents.map((evt) => (
                    <div
                      key={evt.id}
                      className="flex items-center justify-between gap-2 rounded-[5px] border border-[#1C2332] bg-[#0B0E13] px-3 py-2"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-[#E6EAF0] truncate">{evt.title}</p>
                        <p className="font-mono text-[10px] text-[#728096]">
                          {evt.rawDateText ?? evt.startTimestamp ?? 'Date unspecified'}
                        </p>
                      </div>
                      <Button
                        variant="ghost"
                        size="xs"
                        aria-label={`Unlink event ${evt.title}`}
                        onClick={async () => {
                          const updated = await api.evidence.unlinkEvent(
                            investigationId,
                            detail.id,
                            evt.id,
                          );
                          setDetail(updated);
                          onChanged();
                          pushToast({ tone: 'info', title: 'Event unlinked' });
                        }}
                      >
                        <Unlink className="h-3.5 w-3.5 text-[#EF8B94]" />
                      </Button>
                    </div>
                  ))}
                </div>
              )}

              <form
                noValidate
                onSubmit={handleLinkEvent}
                className="rounded-[5px] border border-[#1B2230] bg-[#0B0E13] p-3 space-y-2.5"
              >
                <p className="text-[11px] font-medium text-[#B0BACB] flex items-center gap-1.5">
                  <Link2 className="h-3.5 w-3.5 text-[#5B8DEF]" />
                  <span>Link Existing or Create New Event</span>
                </p>
                {availableEvents.length > 0 && (
                  <Select
                    aria-label="Link existing event"
                    value={existingEventId}
                    placeholder="Select existing case event…"
                    options={[
                      { value: '', label: '— Create a new event instead —' },
                      ...availableEvents.map((ev) => ({
                        value: ev.id,
                        label: ev.title,
                      })),
                    ]}
                    onChange={setExistingEventId}
                  />
                )}
                {!existingEventId && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <Input
                      value={newEventTitle}
                      onChange={(e) => setNewEventTitle(e.target.value)}
                      placeholder="New event title (e.g., Berth 4 Arrival)"
                    />
                    <Input
                      value={newEventDateText}
                      onChange={(e) => setNewEventDateText(e.target.value)}
                      placeholder="Date / time ref (e.g., 2026-12-18 08:10 UTC)"
                    />
                  </div>
                )}
                <Button
                  type="submit"
                  variant="secondary"
                  size="xs"
                  loading={linking}
                  leftIcon={<Plus className="h-3.5 w-3.5" />}
                >
                  Link Event
                </Button>
              </form>
            </div>
          </div>
        )}

        {tab === 'audit' && (
          <div className="-mx-4 -my-4">
            {detail.auditHistory.length === 0 ? (
              <p className="p-4 text-xs text-[#6B778C]">No audit entries recorded yet.</p>
            ) : (
              detail.auditHistory.map((evt) => <AuditEventRow key={evt.id} event={evt} />)
            )}
          </div>
        )}
      </div>

      <ConfirmDialog
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        onConfirm={handleDelete}
        loading={deleting}
        title="Delete Evidence Item"
        description="This permanently removes this evidence metadata, extracted content, and its stored file from disk. The deletion remains logged in the audit trail."
        confirmLabel="Delete Evidence"
      />
    </div>
  );
}
