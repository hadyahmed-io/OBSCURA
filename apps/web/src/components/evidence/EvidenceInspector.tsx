import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { ArrowLeft, Download, Pencil, RefreshCw, ShieldCheck, Trash2, X } from 'lucide-react';
import {
  EVIDENCE_TYPES,
  formatCategoryLabel,
  formatFileSize,
  updateEvidenceSchema,
  type EvidenceDetail,
  type EvidenceIntegrityCheckResult,
  type EvidenceType,
  type ExtractedContentRecord,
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
  TagInput,
  Textarea,
} from '@obscura/ui';
import { api } from '../../api/client.js';
import { splitList } from '../../lib/labels.js';
import { errorText, notifyDone, notifyFailed } from '../../lib/notify.js';
import { formatLocalTimestamp, formatRelativeTime } from '../../lib/presenters.js';
import { extractZodFieldErrors, type FieldErrorMap } from '../../lib/validation.js';
import { AuditEventRow } from '../AuditEventRow.js';
import { LoadError, LoadingLine } from '../CaseSection.js';
import { Facts, Tabs } from '../RecordList.js';
import { EvidenceLinks } from './EvidenceLinks.js';

type Tab = 'contents' | 'links' | 'file' | 'history';

const INLINE_IMAGES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);
const TYPE_OPTIONS = EVIDENCE_TYPES.map((value) => ({ value, label: formatCategoryLabel(value) }));
const SHORT_TEXT = 6000;

function LongText({ text }: { text: string }) {
  const [whole, setWhole] = useState(false);
  const cut = !whole && text.length > SHORT_TEXT;
  return (
    <div>
      <pre
        dir="auto"
        className="max-h-[60vh] overflow-y-auto rounded-md bg-sunk p-4 font-sans text-sm whitespace-pre-wrap break-words"
      >
        {cut ? `${text.slice(0, SHORT_TEXT)}…` : text}
      </pre>
      {cut && (
        <Button size="xs" className="mt-2" onClick={() => setWhole(true)}>
          Show all {text.length.toLocaleString()} characters
        </Button>
      )}
    </div>
  );
}

function CsvTable({ metadata }: { metadata: Record<string, unknown> }) {
  const headers = metadata.headers as string[];
  const rows = (metadata.sampleRows as Array<Record<string, string>> | undefined) ?? [];
  const total = Number(metadata.rowCount ?? rows.length);
  return (
    <div>
      <div className="max-h-[60vh] overflow-auto rounded-md border border-line">
        <table className="w-full text-left text-xs tabular-nums">
          <thead className="sticky top-0 bg-raised">
            <tr>
              {headers.map((h, i) => (
                <th key={i} className="px-3 py-2 font-semibold whitespace-nowrap">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, i) => (
              <tr key={i} className="border-t border-line">
                {headers.map((h, j) => (
                  <td key={j} dir="auto" className="px-3 py-2 whitespace-nowrap">
                    {row[h] ?? ''}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {total > rows.length && (
        <p className="mt-2 text-xs text-soft">
          The first {rows.length} of {total.toLocaleString()} rows. Download the file to see the
          rest.
        </p>
      )}
    </div>
  );
}

/** The file itself where it is safe to draw it, otherwise what could be read out of it. */
function Contents({ detail }: { detail: EvidenceDetail }) {
  const csv = detail.extractedContents.find(
    (c) => c.metadata?.format === 'csv' && Array.isArray(c.metadata.headers),
  );
  const text = detail.extractedContents.find((c) => c.extractedText)?.extractedText;

  if (detail.hasFile && detail.mimeType && INLINE_IMAGES.has(detail.mimeType)) {
    return (
      <a
        href={api.evidence.fileUrl(detail.investigationId, detail.id, true)}
        target="_blank"
        rel="noreferrer"
        title="Open full size"
        className="block rounded-md bg-sunk p-3"
      >
        <img
          src={api.evidence.fileUrl(detail.investigationId, detail.id, true)}
          alt={detail.title}
          className="mx-auto max-h-[60vh] object-contain"
        />
      </a>
    );
  }
  if (csv) return <CsvTable metadata={csv.metadata} />;
  if (text) return <LongText text={text} />;
  if (!detail.hasFile) return null;
  return (
    <p className="rounded-md bg-sunk p-4 text-sm text-soft">
      This kind of file cannot be shown here. Download it to open it on your computer.
    </p>
  );
}

function humanValue(value: unknown): ReactNode {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value !== 'object') return String(value);
  if (Array.isArray(value)) {
    if (value.length === 0) return null;
    if (value.every((v) => typeof v !== 'object')) return value.join(', ');
  } else if (Object.keys(value).length === 0) {
    return null;
  } else {
    const entries = Object.entries(value);
    if (entries.every(([, v]) => typeof v !== 'object' || Array.isArray(v))) {
      const lines = entries
        .map(([k, v]) => [k, humanValue(v)] as const)
        .filter(([, v]) => v !== null);
      if (lines.length === 0) return null;
      return lines.map(([k, v]) => (
        <span key={k} className="block">
          {formatCategoryLabel(k.replace(/([a-z])([A-Z])/g, '$1_$2').toLowerCase())}: {v}
        </span>
      ));
    }
  }
  return (
    <pre className="max-h-48 overflow-auto rounded-md bg-sunk p-2 font-mono text-2xs">
      {JSON.stringify(value, null, 2)}
    </pre>
  );
}

function Finding({ item }: { item: ExtractedContentRecord }) {
  const rows = Object.entries(item.metadata ?? {})
    .filter(([key]) => key !== 'sampleRows')
    .map(
      ([key, value]) =>
        [
          formatCategoryLabel(key.replace(/([a-z])([A-Z])/g, '$1_$2').toLowerCase()),
          humanValue(value),
        ] as [string, ReactNode],
    );
  return (
    <div className="border-t border-line py-3">
      <p className="mb-1.5 text-sm font-semibold">
        {formatCategoryLabel(item.processorName.replace(/-/g, '_'))}
      </p>
      {item.errorMessage && <p className="mb-1.5 text-sm text-bad">{item.errorMessage}</p>}
      <Facts rows={rows} />
    </div>
  );
}

function EditForm({
  detail,
  onSaved,
  onCancel,
}: {
  detail: EvidenceDetail;
  onSaved: (next: EvidenceDetail) => void;
  onCancel: () => void;
}) {
  const [title, setTitle] = useState(detail.title);
  const [type, setType] = useState<EvidenceType>(detail.evidenceType);
  const [source, setSource] = useState(detail.source);
  const [description, setDescription] = useState(detail.description);
  const [notes, setNotes] = useState(detail.notes);
  const [tags, setTags] = useState(detail.tags.map((t) => t.name).join(', '));
  const [errors, setErrors] = useState<FieldErrorMap>({});
  const [saving, setSaving] = useState(false);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    const parsed = updateEvidenceSchema.safeParse({
      title,
      evidenceType: type,
      source,
      description,
      notes,
      tags: splitList(tags),
    });
    if (!parsed.success) return setErrors(extractZodFieldErrors(parsed));
    setErrors({});
    setSaving(true);
    try {
      onSaved(await api.evidence.update(detail.investigationId, detail.id, parsed.data));
      notifyDone('Evidence details saved');
    } catch (err) {
      notifyFailed('The details were not saved', err);
    } finally {
      setSaving(false);
    }
  };

  return (
    <form noValidate onSubmit={(e) => void save(e)} className="space-y-4">
      <p className="text-xs text-soft">The original file is never changed.</p>
      <Field label="Name" htmlFor="ed-title" error={errors.title}>
        <Input
          id="ed-title"
          value={title}
          autoFocus
          invalid={Boolean(errors.title)}
          onChange={(e) => setTitle(e.target.value)}
        />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Kind" htmlFor="ed-type">
          <Select
            id="ed-type"
            aria-label="Kind"
            value={type}
            options={TYPE_OPTIONS}
            onChange={(val) => setType(val as EvidenceType)}
          />
        </Field>
        <Field label="Where it came from" htmlFor="ed-source" error={errors.source}>
          <Input id="ed-source" value={source} onChange={(e) => setSource(e.target.value)} />
        </Field>
      </div>
      <Field label="Description" htmlFor="ed-desc" error={errors.description}>
        <Textarea
          id="ed-desc"
          rows={3}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
      </Field>
      <Field label="Your notes" htmlFor="ed-notes" error={errors.notes}>
        <Textarea
          id="ed-notes"
          rows={4}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
        />
      </Field>
      <Field label="Tags" htmlFor="ed-tags" error={errors.tags}>
        <TagInput id="ed-tags" value={tags} onChange={setTags} />
      </Field>
      <div className="flex gap-2">
        <Button type="submit" variant="primary" size="sm" loading={saving}>
          Save changes
        </Button>
        <Button variant="ghost" size="sm" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

function FileTab({
  detail,
  onReload,
  onUpdated,
  onSelectEvidence,
}: {
  detail: EvidenceDetail;
  onReload: () => Promise<void>;
  onUpdated: (next: EvidenceDetail) => void;
  onSelectEvidence: (id: string) => void;
}) {
  const [checking, setChecking] = useState(false);
  const [rereading, setRereading] = useState(false);
  const [checked, setChecked] = useState<EvidenceIntegrityCheckResult | null>(null);

  const check = async () => {
    setChecking(true);
    try {
      setChecked(await api.evidence.verify(detail.investigationId, detail.id));
      await onReload();
    } catch (err) {
      notifyFailed('The file could not be checked', err);
    } finally {
      setChecking(false);
    }
  };

  const reread = async () => {
    setRereading(true);
    try {
      onUpdated(await api.evidence.reprocess(detail.investigationId, detail.id));
      notifyDone('The file was read again');
    } catch (err) {
      notifyFailed('The file could not be read again', err);
    } finally {
      setRereading(false);
    }
  };

  return (
    <div className="space-y-8">
      <section>
        <h3 className="text-base font-semibold">
          {detail.hasFile ? 'Is the file unchanged?' : 'There is no file'}
        </h3>
        <p className="mt-1 max-w-[65ch] text-sm text-soft">
          {detail.hasFile
            ? 'Obscura took a fingerprint of the file when it was added. Checking compares it with the stored file now. It cannot tell whether the file was genuine before it was added.'
            : 'This is a written record, so there is no stored file to check.'}
        </p>
        {detail.sha256Hash && (
          <div className="mt-3">
            <CopyableHash hash={detail.sha256Hash} />
          </div>
        )}
        {detail.hasFile && (
          <Button
            size="sm"
            className="mt-3"
            loading={checking}
            leftIcon={<ShieldCheck className="h-4 w-4" />}
            onClick={() => void check()}
          >
            Check the file now
          </Button>
        )}
        {checked && (
          <NoticeBanner
            className="mt-3"
            role="status"
            tone={checked.verified ? 'integrity' : 'danger'}
            title={checked.verified ? 'The file is unchanged' : 'The file does not match'}
          >
            {checked.verified
              ? `Checked ${formatLocalTimestamp(checked.checkedAt)}. It is the same, byte for byte, as when it was added.`
              : checked.note}
          </NoticeBanner>
        )}
      </section>

      {detail.duplicateMatches.length > 0 && (
        <section>
          <h3 className="text-base font-semibold">The same file is in this case again</h3>
          <ul className="mt-2">
            {detail.duplicateMatches.map((dup) => (
              <li key={dup.id} className="border-t border-line">
                <button
                  type="button"
                  onClick={() => onSelectEvidence(dup.id)}
                  className="flex w-full items-center justify-between gap-3 py-2.5 text-left text-sm hover:text-accent"
                >
                  <span dir="auto" className="font-medium">
                    {dup.title}
                  </span>
                  <span className="shrink-0 text-xs text-soft">
                    added {formatRelativeTime(dup.importedAt)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section>
        <div className="mb-2 flex items-center justify-between gap-3">
          <h3 className="text-base font-semibold">What was read from it</h3>
          {detail.hasFile && (
            <Button
              size="xs"
              loading={rereading}
              leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
              onClick={() => void reread()}
            >
              Read again
            </Button>
          )}
        </div>
        {detail.processingError && (
          <NoticeBanner tone="warning" className="mb-3">
            {detail.processingError}
          </NoticeBanner>
        )}
        {detail.extractedContents.length === 0 ? (
          <p className="text-sm text-soft">Nothing was read from this record.</p>
        ) : (
          detail.extractedContents.map((item) => <Finding key={item.id} item={item} />)
        )}
      </section>

      {detail.versions.length > 0 && (
        <section>
          <h3 className="mb-2 text-base font-semibold">Versions</h3>
          <ul>
            {detail.versions.map((ver) => (
              <li key={ver.id} className="border-t border-line py-2.5 text-sm">
                <p className="font-medium">
                  {ver.versionNumber}. {ver.changeReason}
                </p>
                <p className="text-xs text-soft">
                  {formatLocalTimestamp(ver.createdAt)}
                  {ver.fileSize !== null && `, ${formatFileSize(ver.fileSize)}`}
                </p>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

export function EvidenceInspector({
  investigationId,
  evidenceId,
  onClose,
  onChanged,
  onDeleted,
  onSelectEvidence,
  onSelectTag,
}: {
  investigationId: string;
  evidenceId: string;
  onClose: () => void;
  onChanged: () => void;
  onDeleted: () => void;
  onSelectEvidence: (id: string) => void;
  onSelectTag: (name: string) => void;
}) {
  const [detail, setDetail] = useState<EvidenceDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('contents');
  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const load = useCallback(async () => {
    try {
      setDetail(await api.evidence.get(investigationId, evidenceId));
      setError(null);
    } catch (err) {
      setError(errorText(err));
    }
  }, [investigationId, evidenceId]);

  useEffect(() => void load(), [load]);

  const back = (
    <Button
      variant="ghost"
      size="xs"
      className="mb-3 -ml-2 xl:hidden"
      leftIcon={<ArrowLeft className="h-4 w-4" />}
      onClick={onClose}
    >
      All evidence
    </Button>
  );

  if (!detail) {
    return (
      <div>
        {back}
        {error ? (
          <LoadError message={error} onRetry={() => void load()} />
        ) : (
          <LoadingLine>Opening the evidence</LoadingLine>
        )}
      </div>
    );
  }

  const updated = (next: EvidenceDetail) => {
    setDetail(next);
    onChanged();
  };

  const remove = async () => {
    setDeleting(true);
    try {
      await api.evidence.remove(investigationId, detail.id);
      setConfirmDelete(false);
      notifyDone('Evidence deleted', detail.title);
      onDeleted();
    } catch (err) {
      notifyFailed('The evidence was not deleted', err);
    } finally {
      setDeleting(false);
    }
  };

  const links = detail.relatedEntities.length + detail.relatedEvents.length;
  const provenance = detail.provenance ?? {};
  const url = typeof provenance.sourceUrl === 'string' ? provenance.sourceUrl : null;

  return (
    <article>
      {back}
      <Panel>
        <header className="flex items-start justify-between gap-3">
          <h2 dir="auto" className="min-w-0 text-lg font-bold break-words">
            {detail.title}
          </h2>
          <div className="-mt-1 -mr-1 flex shrink-0">
            {detail.hasFile && (
              <a
                href={api.evidence.fileUrl(investigationId, detail.id, false)}
                download
                aria-label="Download the original file"
                title="Download the original file"
                className="flex h-8 w-8 items-center justify-center rounded-md text-soft hover:bg-raised hover:text-ink"
              >
                <Download className="h-4 w-4" />
              </a>
            )}
            <Button
              variant="ghost"
              size="xs"
              className="w-8 px-0"
              aria-label="Edit details"
              title="Edit details"
              onClick={() => {
                setTab('contents');
                setEditing(true);
              }}
            >
              <Pencil className="h-4 w-4" />
            </Button>
            <Button
              variant="ghost"
              size="xs"
              className="w-8 px-0"
              aria-label="Delete evidence"
              title="Delete evidence"
              onClick={() => setConfirmDelete(true)}
            >
              <Trash2 className="h-4 w-4" />
            </Button>
            <Button
              variant="ghost"
              size="xs"
              className="hidden w-8 px-0 xl:inline-flex"
              aria-label="Close"
              title="Close"
              onClick={onClose}
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
        </header>
        {(Boolean(provenance.mimeMismatch) ||
          detail.duplicateMatches.length > 0 ||
          detail.processingStatus === 'failed') && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {Boolean(provenance.mimeMismatch) && (
              <Badge tone="warning">Not the kind of file its name says</Badge>
            )}
            {detail.duplicateMatches.length > 0 && <Badge tone="warning">Same file twice</Badge>}
            {detail.processingStatus === 'failed' && <Badge tone="danger">Could not be read</Badge>}
          </div>
        )}

        <div className="mt-3 mb-5">
          <Tabs
            label="Evidence"
            panelId="evidence-panel"
            value={tab}
            onChange={setTab}
            tabs={[
              ['contents', 'Contents'],
              ['links', links > 0 ? `Links (${links})` : 'Links'],
              ['file', 'File check'],
              ['history', 'History'],
            ]}
          />
        </div>

        <div id="evidence-panel" role="tabpanel" aria-labelledby={`evidence-panel-${tab}`}>
          {tab === 'contents' &&
            (editing ? (
              <EditForm
                detail={detail}
                onCancel={() => setEditing(false)}
                onSaved={(next) => {
                  setEditing(false);
                  updated(next);
                }}
              />
            ) : (
              <div className="space-y-6">
                {detail.description && (
                  <p dir="auto" className="max-w-[70ch] text-sm whitespace-pre-wrap">
                    {detail.description}
                  </p>
                )}
                <Contents detail={detail} />
                <Facts
                  rows={[
                    ['Kind', formatCategoryLabel(detail.evidenceType)],
                    ['Came from', detail.source],
                    [
                      'Link',
                      url && /^https?:\/\//i.test(url) ? (
                        <a
                          href={url}
                          target="_blank"
                          rel="noreferrer noopener"
                          className="text-accent underline"
                        >
                          {url}
                        </a>
                      ) : (
                        url
                      ),
                    ],
                    [
                      'Collected by',
                      typeof provenance.collectionMethod === 'string'
                        ? provenance.collectionMethod
                        : null,
                    ],
                    ['File name', detail.originalFilename],
                    ['Size', detail.hasFile ? formatFileSize(detail.fileSize) : null],
                    [
                      'Added',
                      `${formatLocalTimestamp(detail.importedAt)}${detail.createdByName ? ` by ${detail.createdByName}` : ''}`,
                    ],
                  ]}
                />
                <section>
                  <h3 className="text-base font-semibold">Your notes</h3>
                  <p dir="auto" className="mt-1 max-w-[70ch] text-sm whitespace-pre-wrap">
                    {detail.notes || (
                      <span className="text-soft">
                        Nothing written yet. Notes are kept apart from the evidence itself.
                      </span>
                    )}
                  </p>
                </section>
                {detail.tags.length > 0 && (
                  <ul aria-label="Tags" className="flex flex-wrap gap-1.5">
                    {detail.tags.map((tag) => (
                      <li key={tag.id}>
                        <button
                          type="button"
                          title={`Show evidence tagged ${tag.name}`}
                          onClick={() => onSelectTag(tag.name)}
                          className="h-7 rounded-md bg-raised px-2.5 text-xs text-soft hover:text-ink"
                        >
                          {tag.name}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ))}

          {tab === 'links' && <EvidenceLinks detail={detail} onUpdated={updated} />}
          {tab === 'file' && (
            <FileTab
              detail={detail}
              onReload={load}
              onUpdated={updated}
              onSelectEvidence={onSelectEvidence}
            />
          )}
          {tab === 'history' && (
            <div className="-mx-4 sm:-mx-5">
              {detail.auditHistory.map((event) => (
                <AuditEventRow key={event.id} event={event} showCase={false} />
              ))}
            </div>
          )}
        </div>
      </Panel>

      <ConfirmDialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        onConfirm={remove}
        loading={deleting}
        title="Delete this evidence?"
        description="The record, the stored file and everything read from it are deleted for good. People and events linked to it stay."
        confirmLabel="Delete evidence"
      />
    </article>
  );
}
