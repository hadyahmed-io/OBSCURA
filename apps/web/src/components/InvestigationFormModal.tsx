import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  createInvestigationSchema,
  formatCategoryLabel,
  INVESTIGATION_CATEGORIES,
  INVESTIGATION_STATUSES,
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
import { STATUS_LABELS } from '../lib/presenters.js';
import { useToastStore } from '../stores/ui-store.js';

interface InvestigationFormModalProps {
  open: boolean;
  onClose: () => void;
  existing?: InvestigationSummary | null;
  onSaved: (savedId: string) => void;
}

const PRIORITY_SEGMENTS: readonly SegmentedOption<InvestigationPriority>[] = [
  { value: 'low', label: 'Low', dotColor: 'var(--c-faint)' },
  { value: 'medium', label: 'Normal', dotColor: 'var(--c-accent)' },
  { value: 'high', label: 'High', dotColor: 'var(--c-warn)' },
  { value: 'critical', label: 'Urgent', dotColor: 'var(--c-bad)' },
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
    return INVESTIGATION_STATUSES.filter((value) => existing || value !== 'archived').map(
      (value) => ({ value, label: STATUS_LABELS[value] }),
    );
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
          title: 'Case details saved',
          description: updated.title,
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
          title: 'Case created',
          description: created.title,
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
        setFormError('The case was not saved. Try again in a moment.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={existing ? 'Edit case details' : 'New case'}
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
            form="investigation-form"
            loading={submitting}
          >
            {existing ? 'Save changes' : 'Create case'}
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
        <FormSection
          title="The case"
        >
          <Field
            label="Name"
            htmlFor="inv-title"
            required
            error={fieldErrors.title}
            trailing={
              <span className="tabular-nums text-2xs text-faint">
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
              placeholder="Missing shipment at berth 7"
              maxLength={160}
              autoFocus
            />
          </Field>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Kind" htmlFor="inv-category" error={fieldErrors.category}>
              <Select
                id="inv-category"
                aria-label="Kind"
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

          <Field label="Priority" error={fieldErrors.priority}>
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
        <FormSection
          title="What it is about"
        >
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <Field label="What happened" htmlFor="inv-desc" error={fieldErrors.description}>
              <Textarea
                id="inv-desc"
                value={description}
                invalid={Boolean(fieldErrors.description)}
                onChange={(e) => {
                  setDescription(e.target.value);
                  clearFieldError('description');
                }}
                rows={3}
              />
            </Field>

            <Field label="What we want to find out" htmlFor="inv-obj" error={fieldErrors.objectives}>
              <Textarea
                id="inv-obj"
                value={objectives}
                invalid={Boolean(fieldErrors.objectives)}
                onChange={(e) => {
                  setObjectives(e.target.value);
                  clearFieldError('objectives');
                }}
                rows={3}
              />
            </Field>
          </div>
        </FormSection>
        <FormSection
          title="Keeping track"
        >
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
            <Field
              label="Tags"
              htmlFor="inv-tags"
              hint="Press Enter or a comma after each tag."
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
              />
            </Field>

            <Field label={`How far along (${progress}%)`} htmlFor="inv-progress">
              <RangeSlider
                id="inv-progress"
                value={progress}
                min={0}
                max={100}
                step={5}
                ariaLabel="How far along"
                onChange={setProgress}
              />
            </Field>
          </div>
        </FormSection>
      </form>
    </Modal>
  );
}
