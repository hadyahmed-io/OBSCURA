import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { FileUp } from 'lucide-react';
import {
  createManualEvidenceSchema,
  EVIDENCE_TYPES,
  formatCategoryLabel,
  formatFileSize,
  type EvidenceDetail,
  type EvidenceType,
} from '@obscura/shared';
import {
  Button,
  cn,
  Field,
  Input,
  Modal,
  NoticeBanner,
  ProgressBar,
  SegmentedControl,
  Select,
  TagInput,
  Textarea,
  type SelectOption,
} from '@obscura/ui';
import { api, ApiClientError } from '../../api/client.js';
import { hashFileInWorker, type HashFileHandle } from '../../lib/hash-file.js';
import {
  extractApiFieldErrors,
  extractZodFieldErrors,
  type FieldErrorMap,
} from '../../lib/validation.js';
import { useToastStore } from '../../stores/ui-store.js';

interface EvidenceUploadModalProps {
  open: boolean;
  onClose: () => void;
  investigationId: string;
  onImported: (created: EvidenceDetail) => void;
}

const INTAKE_MODES = [
  { value: 'file', label: 'A file' },
  { value: 'manual', label: 'Something written' },
] as const;

export function EvidenceUploadModal({
  open,
  onClose,
  investigationId,
  onImported,
}: EvidenceUploadModalProps) {
  const pushToast = useToastStore((s) => s.push);
  const hashHandleRef = useRef<HashFileHandle | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [mode, setMode] = useState<'file' | 'manual'>('file');
  const [file, setFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);

  // Worker hashing state
  const [hashing, setHashing] = useState(false);
  const [hashProgress, setHashProgress] = useState(0);
  const [clientSha256, setClientSha256] = useState<string | null>(null);

  // Shared metadata fields
  const [title, setTitle] = useState('');
  const [evidenceType, setEvidenceType] = useState<string>('auto');
  const [source, setSource] = useState('');
  const [description, setDescription] = useState('');
  const [contentText, setContentText] = useState('');
  const [sourceUrl, setSourceUrl] = useState('');
  const [collectionMethod, setCollectionMethod] = useState('');
  const [tagsRaw, setTagsRaw] = useState('');
  const [notes, setNotes] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrorMap>({});

  const fileTypeOptions = useMemo<SelectOption[]>(
    () => [
      { value: 'auto', label: 'Work it out from the file' },
      ...EVIDENCE_TYPES.map((t) => ({ value: t, label: formatCategoryLabel(t) })),
    ],
    [],
  );

  const manualTypeOptions = useMemo<SelectOption[]>(
    () => EVIDENCE_TYPES.map((t) => ({ value: t, label: formatCategoryLabel(t) })),
    [],
  );

  useEffect(() => {
    if (!open) {
      hashHandleRef.current?.cancel();
      hashHandleRef.current = null;
      setSubmitting(false);
      return;
    }
    setSubmitting(false);
    setMode('file');
    setFile(null);
    setHashing(false);
    setHashProgress(0);
    setClientSha256(null);
    setTitle('');
    setEvidenceType('auto');
    setSource('');
    setDescription('');
    setContentText('');
    setSourceUrl('');
    setCollectionMethod('');
    setTagsRaw('');
    setNotes('');
    setFormError(null);
    setFieldErrors({});
  }, [open, investigationId]);

  const clearError = (key: string) => {
    if (fieldErrors[key]) {
      setFieldErrors((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
    }
  };

  const selectFile = (chosen: File | null) => {
    hashHandleRef.current?.cancel();
    hashHandleRef.current = null;
    setFile(chosen);
    setClientSha256(null);
    setHashProgress(0);
    clearError('file');

    if (!chosen) return;
    if (!title.trim()) {
      setTitle(chosen.name);
      clearError('title');
    }

    setHashing(true);
    const handle = hashFileInWorker(chosen, (ratio) => setHashProgress(Math.round(ratio * 100)));
    hashHandleRef.current = handle;

    handle.promise
      .then((res) => {
        setClientSha256(res.sha256Hex);
        setHashing(false);
      })
      .catch((err) => {
        setHashing(false);
        if (err instanceof Error && !err.message.includes('cancelled')) {
          setFormError(`The file could not be read: ${err.message}`);
        }
      });
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const tags = tagsRaw
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);

    const provenance: Record<string, unknown> = {};
    if (sourceUrl.trim()) provenance.sourceUrl = sourceUrl.trim();
    if (collectionMethod.trim()) provenance.collectionMethod = collectionMethod.trim();

    if (mode === 'file') {
      if (!file) {
        setFieldErrors({ file: 'Choose a file first.' });
        return;
      }
      if (hashing) {
        setFormError('The file is still being read. Try again in a moment.');
        return;
      }

      setFieldErrors({});
      setSubmitting(true);
      try {
        const created = await api.evidence.upload(investigationId, file, {
          title: title.trim() || file.name,
          evidenceType: evidenceType === 'auto' ? undefined : evidenceType,
          description: description.trim(),
          source: source.trim(),
          notes: notes.trim(),
          clientSha256: clientSha256 ?? undefined,
          tags,
          provenance,
        });
        pushToast({
          tone: 'success',
          title: 'Evidence added',
          description: created.title,
        });
        onImported(created);
        onClose();
      } catch (err) {
        if (err instanceof ApiClientError) {
          const fields = extractApiFieldErrors(err);
          if (Object.keys(fields).length > 0) setFieldErrors(fields);
          else setFormError(err.message);
        } else {
          setFormError('The file was not added. Try again in a moment.');
        }
      } finally {
        setSubmitting(false);
      }
      return;
    }

    // Manual record / web reference
    const manualPayload = {
      evidenceType: (evidenceType === 'auto' ? 'manual_record' : evidenceType) as EvidenceType,
      title,
      description,
      source,
      contentText: contentText.trim().length > 0 ? contentText : undefined,
      notes,
      tags,
      provenance,
    };

    const parsed = createManualEvidenceSchema.safeParse(manualPayload);
    if (!parsed.success) {
      setFieldErrors(extractZodFieldErrors(parsed));
      return;
    }

    setFieldErrors({});
    setSubmitting(true);
    try {
      const created = await api.evidence.createManual(investigationId, parsed.data);
      pushToast({
        tone: 'success',
        title: 'Evidence added',
        description: created.title,
      });
      onImported(created);
      onClose();
    } catch (err) {
      if (err instanceof ApiClientError) {
        const fields = extractApiFieldErrors(err);
        if (Object.keys(fields).length > 0) setFieldErrors(fields);
        else setFormError(err.message);
      } else {
        setFormError('The record was not added. Try again in a moment.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Add evidence"
      maxWidthClass="max-w-2xl"
      footer={
        <>
          <Button variant="ghost" size="sm" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button
            variant="primary"
            size="sm"
            type="submit"
            form="evidence-import-form"
            loading={submitting}
            disabled={mode === 'file' && hashing}
          >
            Add evidence
          </Button>
        </>
      }
    >
      <form
        id="evidence-import-form"
        noValidate
        onSubmit={(e) => void handleSubmit(e)}
        className="space-y-5"
      >
        <SegmentedControl
          ariaLabel="What are you adding?"
          value={mode}
          options={INTAKE_MODES}
          onChange={(nextMode) => {
            setMode(nextMode);
            setEvidenceType(nextMode === 'file' ? 'auto' : 'manual_record');
            setFieldErrors({});
            setFormError(null);
          }}
        />

        {formError && (
          <NoticeBanner tone="danger" role="alert">
            {formError}
          </NoticeBanner>
        )}

        {mode === 'file' ? (
          <Field label="File" htmlFor="ev-file-input" error={fieldErrors.file}>
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragging(false);
                selectFile(e.dataTransfer.files?.[0] ?? null);
              }}
              className={cn(
                'flex flex-wrap items-center gap-4 rounded-md border border-dashed px-5 py-6 transition-colors',
                fieldErrors.file
                  ? 'border-bad bg-bad-wash'
                  : dragging
                    ? 'border-accent bg-accent-wash'
                    : 'border-edge bg-sunk',
              )}
            >
              <input
                ref={fileInputRef}
                id="ev-file-input"
                type="file"
                className="sr-only"
                onChange={(e) => {
                  // Closing the picker without choosing must not drop the chosen file.
                  if (e.target.files?.[0]) selectFile(e.target.files[0]);
                }}
              />
              <FileUp aria-hidden="true" className="h-6 w-6 shrink-0 text-accent" />
              <div className="min-w-0 flex-1">
                <p dir="auto" className="text-sm font-medium break-words">
                  {file ? file.name : 'Drop a file here'}
                </p>
                {file && hashing ? (
                  <ProgressBar className="mt-2" label="Reading the file" value={hashProgress} />
                ) : (
                  <p className="text-xs text-soft">
                    {file
                      ? formatFileSize(file.size)
                      : 'Any file up to 50 MB. Text, email, CSV, JSON and PDF files can also be searched.'}
                  </p>
                )}
              </div>
              <Button size="sm" onClick={() => fileInputRef.current?.click()}>
                {file ? 'Choose another' : 'Choose a file'}
              </Button>
            </div>
          </Field>
        ) : (
          <Field
            label="What it says"
            htmlFor="ev-content"
            hint="A statement, a message or part of a page, word for word."
          >
            <Textarea
              id="ev-content"
              value={contentText}
              onChange={(e) => setContentText(e.target.value)}
              rows={6}
            />
          </Field>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name" htmlFor="ev-title" error={fieldErrors.title}>
            <Input
              id="ev-title"
              value={title}
              invalid={Boolean(fieldErrors.title)}
              onChange={(e) => {
                setTitle(e.target.value);
                clearError('title');
              }}
              placeholder={mode === 'file' ? 'Same as the file' : 'Harbour camera, gate 4'}
            />
          </Field>
          <Field label="Kind" htmlFor="ev-type">
            <Select
              id="ev-type"
              aria-label="Kind"
              value={evidenceType}
              options={mode === 'file' ? fileTypeOptions : manualTypeOptions}
              onChange={setEvidenceType}
            />
          </Field>
          <Field label="Where it came from" htmlFor="ev-source" error={fieldErrors.source}>
            <Input
              id="ev-source"
              value={source}
              invalid={Boolean(fieldErrors.source)}
              onChange={(e) => {
                setSource(e.target.value);
                clearError('source');
              }}
              placeholder="Port authority"
            />
          </Field>
          <Field label="How it was collected" htmlFor="ev-method">
            <Input
              id="ev-method"
              value={collectionMethod}
              onChange={(e) => setCollectionMethod(e.target.value)}
              placeholder="Sent by email on request"
            />
          </Field>
        </div>

        {mode === 'manual' && (
          <Field label="Web address" htmlFor="ev-url">
            <Input
              id="ev-url"
              type="url"
              dir="ltr"
              value={sourceUrl}
              onChange={(e) => setSourceUrl(e.target.value)}
              placeholder="https://"
            />
          </Field>
        )}

        <Field label="Description" htmlFor="ev-desc" error={fieldErrors.description}>
          <Textarea
            id="ev-desc"
            value={description}
            invalid={Boolean(fieldErrors.description)}
            onChange={(e) => {
              setDescription(e.target.value);
              clearError('description');
            }}
            rows={2}
          />
        </Field>
        <Field label="Your notes" htmlFor="ev-notes" hint="Kept apart from the evidence itself.">
          <Textarea
            id="ev-notes"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            rows={2}
          />
        </Field>
        <Field label="Tags" htmlFor="ev-tags" error={fieldErrors.tags}>
          <TagInput
            id="ev-tags"
            value={tagsRaw}
            invalid={Boolean(fieldErrors.tags)}
            onChange={(val) => {
              setTagsRaw(val);
              clearError('tags');
            }}
          />
        </Field>
      </form>
    </Modal>
  );
}
