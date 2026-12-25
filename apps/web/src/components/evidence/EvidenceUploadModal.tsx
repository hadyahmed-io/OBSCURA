import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { FileUp, ShieldCheck, Upload } from 'lucide-react';
import {
  createManualEvidenceSchema,
  EVIDENCE_TYPES,
  formatCategoryLabel,
  formatFileSize,
  type EvidenceDetail,
  type EvidenceType,
  type InvestigationSummary,
} from '@obscura/shared';
import {
  Button,
  CopyableHash,
  Field,
  FormSection,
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
  investigationId?: string;
  investigations?: InvestigationSummary[];
  onImported: (created: EvidenceDetail) => void;
}

const EMPTY_INVESTIGATIONS: InvestigationSummary[] = [];

const INTAKE_MODES = [
  { value: 'file', label: 'Upload File (Immutable Blob)', dotColor: '#35B99A' },
  { value: 'manual', label: 'Manual Record / Web Reference', dotColor: '#658DDB' },
] as const;

export function EvidenceUploadModal({
  open,
  onClose,
  investigationId,
  investigations = EMPTY_INVESTIGATIONS,
  onImported,
}: EvidenceUploadModalProps) {
  const pushToast = useToastStore((s) => s.push);
  const hashHandleRef = useRef<HashFileHandle | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [mode, setMode] = useState<'file' | 'manual'>('file');
  const [selectedInvId, setSelectedInvId] = useState(investigationId ?? '');
  const [file, setFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);

  // Worker hashing state
  const [hashing, setHashing] = useState(false);
  const [hashProgress, setHashProgress] = useState(0);
  const [hashStage, setHashStage] = useState('');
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

  const investigationOptions = useMemo<SelectOption[]>(
    () =>
      investigations.map((inv) => ({
        value: inv.id,
        label: inv.title,
      })),
    [investigations],
  );

  const fileTypeOptions = useMemo<SelectOption[]>(
    () => [
      { value: 'auto', label: 'Auto-detect from file signature' },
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
    setSelectedInvId(investigationId ?? investigations[0]?.id ?? '');
    setFile(null);
    setHashing(false);
    setHashProgress(0);
    setHashStage('');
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
    setHashStage('');
    clearError('file');

    if (!chosen) return;
    if (!title.trim()) {
      setTitle(chosen.name);
      clearError('title');
    }

    setHashing(true);
    const handle = hashFileInWorker(chosen, (ratio, stage) => {
      setHashProgress(Math.round(ratio * 100));
      setHashStage(stage);
    });
    hashHandleRef.current = handle;

    handle.promise
      .then((res) => {
        setClientSha256(res.sha256Hex);
        setHashing(false);
      })
      .catch((err) => {
        setHashing(false);
        if (err instanceof Error && !err.message.includes('cancelled')) {
          setFormError(`Client SHA-256 hashing failed: ${err.message}`);
        }
      });
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const targetInvId = investigationId ?? selectedInvId;
    if (!targetInvId) {
      setFieldErrors({ investigationId: 'Select an investigation to store this evidence in.' });
      return;
    }

    const tags = tagsRaw
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);

    const provenance: Record<string, unknown> = {};
    if (sourceUrl.trim()) provenance.sourceUrl = sourceUrl.trim();
    if (collectionMethod.trim()) provenance.collectionMethod = collectionMethod.trim();

    if (mode === 'file') {
      if (!file) {
        setFieldErrors({ file: 'Select or drop a file to import into the evidence repository.' });
        return;
      }
      if (hashing) {
        setFormError('Waiting for Web Worker SHA-256 digest calculation to finish…');
        return;
      }

      setFieldErrors({});
      setSubmitting(true);
      try {
        const created = await api.evidence.upload(targetInvId, file, {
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
          title: 'Evidence imported & processed',
          description: `"${created.title}" hashed and stored immutably.`,
        });
        onImported(created);
        onClose();
      } catch (err) {
        if (err instanceof ApiClientError) {
          const fields = extractApiFieldErrors(err);
          if (Object.keys(fields).length > 0) setFieldErrors(fields);
          else setFormError(err.message);
        } else {
          setFormError('Evidence upload failed.');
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
      const created = await api.evidence.createManual(targetInvId, parsed.data);
      pushToast({
        tone: 'success',
        title: 'Evidence record created',
        description: `"${created.title}" logged in persistent storage.`,
      });
      onImported(created);
      onClose();
    } catch (err) {
      if (err instanceof ApiClientError) {
        const fields = extractApiFieldErrors(err);
        if (Object.keys(fields).length > 0) setFieldErrors(fields);
        else setFormError(err.message);
      } else {
        setFormError('Unable to create evidence record.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      eyebrow="FORENSIC EVIDENCE INTAKE"
      icon={<ShieldCheck className="h-4.5 w-4.5" />}
      accent="teal"
      title="Import Digital Evidence"
      subtitle="Original files are stored immutably under isolated UUID storage keys and verified with SHA-256."
      maxWidthClass="max-w-2xl"
      footerHint={<span>Non-executable vault · SHA-256 verified</span>}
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
            leftIcon={<Upload className="h-3.5 w-3.5" />}
          >
            {mode === 'file' ? 'Import & Process File' : 'Create Evidence Record'}
          </Button>
        </>
      }
    >
      <form id="evidence-import-form" noValidate onSubmit={handleSubmit} className="space-y-4">
        <SegmentedControl
          ariaLabel="Evidence intake mode"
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

        {/* Section 01: Source Artifact */}
        <FormSection
          index="01"
          title={mode === 'file' ? 'Immutable Source Artifact' : 'Manual Source & Content'}
          description={
            mode === 'file'
              ? 'Client Web Worker computes SHA-256 before streaming bytes to isolated storage.'
              : 'Record a witness statement, web reference, or verbatim textual excerpt.'
          }
        >
          {!investigationId && (
            <Field
              label="Target Investigation"
              htmlFor="ev-inv"
              required
              error={fieldErrors.investigationId}
            >
              <Select
                id="ev-inv"
                aria-label="Target Investigation"
                value={selectedInvId}
                options={investigationOptions}
                placeholder="Select an investigation…"
                invalid={Boolean(fieldErrors.investigationId)}
                onChange={(val) => {
                  setSelectedInvId(val);
                  clearError('investigationId');
                }}
              />
            </Field>
          )}

          {mode === 'file' ? (
            <Field label="Evidence File" htmlFor="ev-file-input" required error={fieldErrors.file}>
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragging(false);
                  const dropped = e.dataTransfer.files?.[0] ?? null;
                  selectFile(dropped);
                }}
                className={`rounded-[8px] border border-dashed px-4 py-5 text-center transition-all ${
                  fieldErrors.file
                    ? 'border-[#C6283D]/75 bg-[#200D13]'
                    : dragging
                      ? 'border-[#35B99A] bg-[#0E1F1B]'
                      : 'border-[#2A3244] bg-[#080A0F] hover:border-[#3E4962]'
                }`}
              >
                <input
                  ref={fileInputRef}
                  id="ev-file-input"
                  type="file"
                  className="sr-only"
                  onChange={(e) => selectFile(e.target.files?.[0] ?? null)}
                />
                <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-[8px] border border-[#242B3A] bg-[#121621] text-[#8E98AB]">
                  <FileUp className="h-5 w-5" />
                </div>
                {file ? (
                  <div className="mt-2.5 space-y-2">
                    <p dir="auto" className="text-[13px] font-semibold text-[#E8EAF0]">
                      {file.name}
                    </p>
                    <p className="font-mono text-[11px] text-[#848C9C]">
                      {formatFileSize(file.size)} · {file.type || 'application/octet-stream'}
                    </p>
                    {hashing && (
                      <div className="max-w-sm mx-auto pt-1 space-y-1">
                        <ProgressBar value={hashProgress} />
                        <p className="font-mono text-[10.5px] text-[#8E9BB0]">
                          Web Worker: {hashStage || 'Computing SHA-256…'}
                        </p>
                      </div>
                    )}
                    {clientSha256 && !hashing && (
                      <div className="pt-0.5 flex justify-center">
                        <CopyableHash hash={clientSha256} truncate={16} verified />
                      </div>
                    )}
                    <div>
                      <Button
                        variant="ghost"
                        size="xs"
                        onClick={() => fileInputRef.current?.click()}
                      >
                        Choose Different File
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="mt-2.5 space-y-1.5">
                    <p className="text-xs text-[#C2C9D6]">
                      Drop an evidence file here, or{' '}
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="text-[#8EB5F6] hover:underline font-medium cursor-pointer"
                      >
                        browse local filesystem
                      </button>
                    </p>
                    <p className="text-[11px] text-[#788194] max-w-md mx-auto">
                      Supports text, emails (.eml), CSV, JSON, PDF, PNG/JPEG/GIF/WebP, audio, video,
                      and archives (up to 50 MB).
                    </p>
                  </div>
                )}
              </div>
            </Field>
          ) : (
            <div className="space-y-3">
              <Field label="Reference URL (Optional)" htmlFor="ev-url">
                <Input
                  id="ev-url"
                  value={sourceUrl}
                  onChange={(e) => setSourceUrl(e.target.value)}
                  placeholder="https://…"
                />
              </Field>
              <Field
                label="Verbatim Source Content (Optional)"
                htmlFor="ev-content"
                hint="If supplied, OBSCURA hashes the UTF-8 content and runs text & indicator extraction."
              >
                <Textarea
                  id="ev-content"
                  value={contentText}
                  onChange={(e) => setContentText(e.target.value)}
                  placeholder="Paste verbatim statement, log excerpt, message text, or structured CSV/JSON…"
                  rows={4}
                />
              </Field>
            </div>
          )}
        </FormSection>

        {/* Section 02: Classification & Provenance */}
        <FormSection
          index="02"
          title="Classification & Provenance"
          description="Document where the record originated and how it was obtained."
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field
              label="Evidence Title"
              htmlFor="ev-title"
              required={mode === 'manual'}
              error={fieldErrors.title}
            >
              <Input
                id="ev-title"
                value={title}
                invalid={Boolean(fieldErrors.title)}
                onChange={(e) => {
                  setTitle(e.target.value);
                  clearError('title');
                }}
                placeholder={
                  mode === 'file' ? 'Defaults to filename if omitted' : 'e.g., Harbor CCTV Observation'
                }
              />
            </Field>

            <Field label="Evidence Category" htmlFor="ev-type">
              <Select
                id="ev-type"
                aria-label="Evidence Category"
                value={evidenceType}
                options={mode === 'file' ? fileTypeOptions : manualTypeOptions}
                onChange={setEvidenceType}
              />
            </Field>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Source / Origin" htmlFor="ev-source" error={fieldErrors.source}>
              <Input
                id="ev-source"
                value={source}
                invalid={Boolean(fieldErrors.source)}
                onChange={(e) => {
                  setSource(e.target.value);
                  clearError('source');
                }}
                placeholder="e.g., Port Authority Customs Portal"
              />
            </Field>

            <Field label="Collection Method (Provenance)" htmlFor="ev-method">
              <Input
                id="ev-method"
                value={collectionMethod}
                onChange={(e) => setCollectionMethod(e.target.value)}
                placeholder="e.g., Exported CSV via FOIA response"
              />
            </Field>
          </div>

          <Field label="Description" htmlFor="ev-desc" error={fieldErrors.description}>
            <Textarea
              id="ev-desc"
              value={description}
              invalid={Boolean(fieldErrors.description)}
              onChange={(e) => {
                setDescription(e.target.value);
                clearError('description');
              }}
              placeholder="Summary of what this item contains and its relevance to the case…"
              rows={2}
            />
          </Field>
        </FormSection>

        {/* Section 03: Indexing & Analyst Context */}
        <FormSection
          index="03"
          title="Indexing & Analyst Notes"
          description="Analyst notes are stored separately from original immutable bytes."
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Tags" htmlFor="ev-tags" error={fieldErrors.tags}>
              <TagInput
                id="ev-tags"
                value={tagsRaw}
                invalid={Boolean(fieldErrors.tags)}
                onChange={(val) => {
                  setTagsRaw(val);
                  clearError('tags');
                }}
                placeholder="manifest, customs, berth-4"
              />
            </Field>

            <Field label="Initial Analyst Notes" htmlFor="ev-notes">
              <Input
                id="ev-notes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Stored separately from original source file"
              />
            </Field>
          </div>
        </FormSection>

        <NoticeBanner tone="integrity" icon={<ShieldCheck className="h-4 w-4" />}>
          Uploaded files are never executed and original bytes remain immutable. SHA-256 verifies
          byte-for-byte integrity across storage, not independent source authenticity.
        </NoticeBanner>
      </form>
    </Modal>
  );
}
