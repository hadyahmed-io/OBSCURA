import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { FolderKanban, ShieldPlus } from 'lucide-react';
import {
  createInvestigationSchema,
  formatCategoryLabel,
  INVESTIGATION_CATEGORIES,
  updateInvestigationSchema,
  type InvestigationCategory,
  type InvestigationPriority,
  type InvestigationStatus,
  type InvestigationSummary,
} from '@obscura/shared';
import {
  Button,
  Field,
  FormSection,
  Input,
  Modal,
  NoticeBanner,
  RangeSlider,
  SegmentedControl,
  Select,
  TagInput,
  Textarea,
  type SegmentedOption,
  type SelectOption,
} from '@obscura/ui';
import { api, ApiClientError } from '../api/client.js';
import {
  extractApiFieldErrors,
  extractZodFieldErrors,
  type FieldErrorMap,
} from '../lib/validation.js';
import { useToastStore } from '../stores/ui-store.js';

interface InvestigationFormModalProps {
  open: boolean;
  onClose: () => void;
  existing?: InvestigationSummary | null;
  onSaved: (savedId: string) => void;
}

const PRIORITY_SEGMENTS: readonly SegmentedOption<InvestigationPriority>[] = [
  { value: 'low', label: 'Low', dotColor: '#8B94A6' },
  { value: 'medium', label: 'Medium', dotColor: '#658DDB' },
  { value: 'high', label: 'High', dotColor: '#D9A34B' },
  { value: 'critical', label: 'Critical', dotColor: '#C6283D' },
];

export function InvestigationFormModal({
  open,
  onClose,
  existing,
  onSaved,
}: InvestigationFormModalProps) {
  const pushToast = useToastStore((s) => s.push);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [objectives, setObjectives] = useState('');
  const [category, setCategory] = useState<InvestigationCategory>('general');
  const [status, setStatus] = useState<InvestigationStatus>('active');
  const [priority, setPriority] = useState<InvestigationPriority>('medium');
  const [progress, setProgress] = useState(0);
  const [tagsRaw, setTagsRaw] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrorMap>({});

  const categoryOptions = useMemo<SelectOption[]>(
    () =>
      INVESTIGATION_CATEGORIES.map((cat) => ({
        value: cat,
        label: formatCategoryLabel(cat),
      })),
    [],
  );

  const statusOptions = useMemo<SelectOption[]>(() => {
    const base: SelectOption[] = [
      { value: 'draft', label: 'Draft' },
      { value: 'active', label: 'Active' },
      { value: 'on_hold', label: 'On Hold' },
      { value: 'completed', label: 'Completed' },
    ];
    if (existing) {
      base.push({ value: 'archived', label: 'Archived' });
    }
    return base;
  }, [existing]);

  useEffect(() => {
    if (!open) return;
    setFormError(null);
    setFieldErrors({});
    if (existing) {
      setTitle(existing.title);
      setDescription(existing.description);
      setObjectives(existing.objectives);
      setCategory(existing.category);
      setStatus(existing.status);
      setPriority(existing.priority);
      setProgress(existing.progress);
      setTagsRaw(existing.tags.map((t) => t.name).join(', '));
    } else {
      setTitle('');
      setDescription('');
      setObjectives('');
      setCategory('general');
      setStatus('active');
      setPriority('medium');
      setProgress(0);
      setTagsRaw('');
    }
  }, [open, existing]);

  const clearFieldError = (field: string) => {
    if (fieldErrors[field]) {
      setFieldErrors((prev) => {
        const next = { ...prev };
        delete next[field];
        return next;
      });
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const tags = tagsRaw
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);

    const candidate = {
      title,
      description,
      objectives,
      category,
      status: existing ? status : status === 'archived' ? 'active' : status,
      priority,
      progress,
      tags,
    };

    const parsed = existing
      ? updateInvestigationSchema.safeParse(candidate)
      : createInvestigationSchema.safeParse(candidate);

    if (!parsed.success) {
      const nextErrors = extractZodFieldErrors(parsed);
      setFieldErrors(nextErrors);
      const firstKey = Object.keys(nextErrors)[0];
      if (firstKey === 'title') {
        document.getElementById('inv-title')?.focus();
      } else if (firstKey === 'tags') {
        document.getElementById('inv-tags')?.focus();
      }
      return;
    }

    setFieldErrors({});
    setSubmitting(true);
    try {
      if (existing) {
        const updated = await api.investigations.update(existing.id, {
          title: candidate.title.trim(),
          description: candidate.description.trim(),
          objectives: candidate.objectives.trim(),
          category: candidate.category,
          status: candidate.status,
          priority: candidate.priority,
          progress: candidate.progress,
          tags,
        });
        pushToast({
          tone: 'success',
          title: 'Investigation updated',
          description: `"${updated.title}" metadata saved and logged.`,
        });
        onSaved(updated.id);
        onClose();
      } else {
        const created = await api.investigations.create({
          title: candidate.title.trim(),
          description: candidate.description.trim(),
          objectives: candidate.objectives.trim(),
          category: candidate.category,
          status: candidate.status === 'archived' ? 'active' : candidate.status,
          priority: candidate.priority,
          progress: candidate.progress,
          tags,
        });
        pushToast({
          tone: 'success',
          title: 'Investigation created',
          description: `"${created.title}" initialized in persistent storage.`,
        });
        onSaved(created.id);
        onClose();
      }
    } catch (err) {
      if (err instanceof ApiClientError) {
        const serverFields = extractApiFieldErrors(err);
        if (Object.keys(serverFields).length > 0) {
          setFieldErrors(serverFields);
        } else {
          setFormError(err.message);
        }
      } else {
        setFormError('Unable to save investigation record.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      eyebrow={existing ? 'CASE DOSSIER METADATA' : 'CASE INITIALIZATION'}
      icon={existing ? <FolderKanban className="h-4.5 w-4.5" /> : <ShieldPlus className="h-4.5 w-4.5" />}
      accent="crimson"
      title={existing ? 'Edit Investigation Metadata' : 'Create New Investigation'}
      subtitle={
        existing
          ? 'Updates are persisted in PostgreSQL and recorded in the immutable audit trail.'
          : 'Initializes an isolated case dossier with dedicated evidence storage, entity graph, timeline, and audit log.'
      }
      maxWidthClass="max-w-2xl"
      footerHint={
        <span>
          {existing
            ? `Case #${existing.id.slice(0, 8).toUpperCase()} · Audit logged`
            : 'Isolated workspace · Full audit logging'}
        </span>
      }
      footer={
        <>
          <Button variant="ghost" size="sm" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button
            variant="primary"
            size="sm"
            type="submit"
            form="investigation-form"
            loading={submitting}
          >
            {existing ? 'Save Changes' : 'Create Investigation'}
          </Button>
        </>
      }
    >
      <form id="investigation-form" noValidate onSubmit={handleSubmit} className="space-y-4">
        {formError && (
          <NoticeBanner tone="danger" role="alert">
            {formError}
          </NoticeBanner>
        )}

        {/* Section 01: Investigation Identity */}
        <FormSection
          index="01"
          title="Investigation Identity"
          description="Establish the dossier designation, domain classification, workflow state, and triage priority."
        >
          <Field
            label="Investigation Title"
            htmlFor="inv-title"
            required
            error={fieldErrors.title}
            trailing={
              <span className="font-mono text-[10px] text-[#6B7487] tabular-nums">
                {title.length}/160
              </span>
            }
          >
            <Input
              id="inv-title"
              value={title}
              invalid={Boolean(fieldErrors.title)}
              aria-required="true"
              onChange={(e) => {
                setTitle(e.target.value);
                clearFieldError('title');
              }}
              placeholder="e.g., Meridian Port Telemetry & Manifest Review"
              maxLength={160}
              autoFocus
            />
          </Field>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Category" htmlFor="inv-category" error={fieldErrors.category}>
              <Select
                id="inv-category"
                aria-label="Category"
                value={category}
                options={categoryOptions}
                invalid={Boolean(fieldErrors.category)}
                onChange={(val) => {
                  setCategory(val as InvestigationCategory);
                  clearFieldError('category');
                }}
              />
            </Field>

            <Field label="Status" htmlFor="inv-status" error={fieldErrors.status}>
              <Select
                id="inv-status"
                aria-label="Status"
                value={status}
                options={statusOptions}
                invalid={Boolean(fieldErrors.status)}
                onChange={(val) => {
                  setStatus(val as InvestigationStatus);
                  clearFieldError('status');
                }}
              />
            </Field>
          </div>

          <Field label="Priority Level" error={fieldErrors.priority}>
            <SegmentedControl
              ariaLabel="Priority"
              value={priority}
              options={PRIORITY_SEGMENTS}
              onChange={(val) => {
                setPriority(val);
                clearFieldError('priority');
              }}
            />
          </Field>
        </FormSection>

        {/* Section 02: Investigation Brief */}
        <FormSection
          index="02"
          title="Investigation Brief"
          description="Define background context and specific questions or hypotheses this inquiry must answer."
        >
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <Field label="Description" htmlFor="inv-desc" error={fieldErrors.description}>
              <Textarea
                id="inv-desc"
                value={description}
                invalid={Boolean(fieldErrors.description)}
                onChange={(e) => {
                  setDescription(e.target.value);
                  clearFieldError('description');
                }}
                placeholder="Context, incident background, and initial scope…"
                rows={3}
              />
            </Field>

            <Field label="Investigative Objectives" htmlFor="inv-obj" error={fieldErrors.objectives}>
              <Textarea
                id="inv-obj"
                value={objectives}
                invalid={Boolean(fieldErrors.objectives)}
                onChange={(e) => {
                  setObjectives(e.target.value);
                  clearFieldError('objectives');
                }}
                placeholder="Key questions to answer, records to verify, or hypotheses to test…"
                rows={3}
              />
            </Field>
          </div>
        </FormSection>

        {/* Section 03: Organization & Tracking */}
        <FormSection
          index="03"
          title="Organization & Progress"
          description="Attach searchable index tags and record estimated dossier completion."
        >
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
            <Field
              label="Tags"
              htmlFor="inv-tags"
              hint="Press Enter or comma to add chips; duplicates are merged automatically."
              error={fieldErrors.tags}
            >
              <TagInput
                id="inv-tags"
                value={tagsRaw}
                invalid={Boolean(fieldErrors.tags)}
                onChange={(val) => {
                  setTagsRaw(val);
                  clearFieldError('tags');
                }}
                placeholder="osint, maritime, financial"
              />
            </Field>

            <Field label={`Completion Progress (${progress}%)`} htmlFor="inv-progress">
              <RangeSlider
                id="inv-progress"
                value={progress}
                min={0}
                max={100}
                step={5}
                ariaLabel="Completion Progress"
                onChange={setProgress}
              />
            </Field>
          </div>
        </FormSection>
      </form>
    </Modal>
  );
}
