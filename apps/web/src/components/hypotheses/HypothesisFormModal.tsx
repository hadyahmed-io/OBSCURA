import { useEffect, useState, type FormEvent } from 'react';
import {
  createHypothesisSchema,
  EPISTEMIC_LABELS,
  type EpistemicLabel,
  type HypothesisDetail,
  type HypothesisRecord,
  type HypothesisStatus,
  type LinkedEntityRef,
  type LinkedEventRef,
} from '@obscura/shared';
import {
  Button,
  epistemicLabel,
  Field,
  Input,
  Modal,
  NoticeBanner,
  Select,
  Textarea,
} from '@obscura/ui';
import { api, ApiClientError } from '../../api/client.js';
import { labelOptions, THEORY_STATUS_LABELS } from '../../lib/labels.js';
import { errorText, notifyDone } from '../../lib/notify.js';
import {
  extractApiFieldErrors,
  extractZodFieldErrors,
  type FieldErrorMap,
} from '../../lib/validation.js';
import { useUndoStore } from '../../stores/undo-store.js';
import { CheckList } from '../CheckList.js';
import { ENTITY_VISUALS } from '../graph/graph-palette.js';

const lines = (raw: string) =>
  raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

export function HypothesisFormModal({
  open,
  onClose,
  investigationId,
  availableEntities,
  availableEvents,
  existing,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  investigationId: string;
  availableEntities: LinkedEntityRef[];
  availableEvents: LinkedEventRef[];
  existing?: HypothesisRecord | null;
  onSaved: (saved: HypothesisDetail) => void;
}) {
  const pushUndo = useUndoStore((s) => s.push);
  const [title, setTitle] = useState('');
  const [status, setStatus] = useState<HypothesisStatus>('proposed');
  const [category, setCategory] = useState<EpistemicLabel>('hypothesis');
  const [description, setDescription] = useState('');
  const [assumptions, setAssumptions] = useState('');
  const [questions, setQuestions] = useState('');
  const [assessment, setAssessment] = useState('');
  const [entityIds, setEntityIds] = useState<string[]>([]);
  const [eventIds, setEventIds] = useState<string[]>([]);
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<FieldErrorMap>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setTitle(existing?.title ?? '');
    setStatus(existing?.status ?? 'proposed');
    setCategory(existing?.epistemicCategory ?? 'hypothesis');
    setDescription(existing?.description ?? '');
    setAssumptions((existing?.assumptions ?? []).join('\n'));
    setQuestions((existing?.unresolvedQuestions ?? []).join('\n'));
    setAssessment(existing?.investigatorAssessment ?? '');
    setEntityIds(existing?.relatedEntityIds ?? []);
    setEventIds(existing?.relatedEventIds ?? []);
    setReason('');
    setErrors({});
    setFormError(null);
  }, [open, existing?.id]);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const parsed = createHypothesisSchema.safeParse({
      title,
      status,
      epistemicCategory: category,
      description,
      assumptions: lines(assumptions),
      unresolvedQuestions: lines(questions),
      relatedEntityIds: entityIds,
      relatedEventIds: eventIds,
      investigatorAssessment: assessment,
    });
    if (!parsed.success) {
      setErrors(extractZodFieldErrors(parsed));
      return;
    }
    setErrors({});
    setSaving(true);
    try {
      if (existing) {
        const before = {
          title: existing.title,
          status: existing.status,
          epistemicCategory: existing.epistemicCategory,
          description: existing.description,
          assumptions: existing.assumptions,
          unresolvedQuestions: existing.unresolvedQuestions,
          relatedEntityIds: existing.relatedEntityIds,
          relatedEventIds: existing.relatedEventIds,
          investigatorAssessment: existing.investigatorAssessment,
        };
        const update = (body: typeof before, why?: string) =>
          api.hypotheses.update(investigationId, existing.id, {
            ...body,
            ...(why ? { revisionSummary: why } : {}),
          });
        const saved = await update(parsed.data, reason.trim());
        pushUndo({
          label: `the change to "${saved.title}"`,
          undo: async () => {
            await update(before, 'Change undone');
          },
          redo: async () => {
            await update(parsed.data, 'Change made again');
          },
        });
        notifyDone('Theory saved', saved.title);
        onSaved(saved);
      } else {
        const created = await api.hypotheses.create(investigationId, parsed.data);
        notifyDone('Theory added', 'Now link the evidence for and against it.');
        onSaved(created);
      }
      onClose();
    } catch (err) {
      const fields = err instanceof ApiClientError ? extractApiFieldErrors(err) : {};
      if (Object.keys(fields).length > 0) setErrors(fields);
      else setFormError(errorText(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={existing ? 'Edit theory' : 'Add a theory'}
      maxWidthClass="max-w-2xl"
      footer={
        <>
          <Button variant="ghost" size="sm" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form="theory-form" variant="primary" size="sm" loading={saving}>
            {existing ? 'Save changes' : 'Add theory'}
          </Button>
        </>
      }
    >
      <form id="theory-form" noValidate onSubmit={(e) => void save(e)} className="space-y-5">
        {formError && (
          <NoticeBanner tone="danger" role="alert">
            {formError}
          </NoticeBanner>
        )}
        <Field label="The theory in one sentence" htmlFor="hyp-title" error={errors.title}>
          <Input
            id="hyp-title"
            value={title}
            autoFocus
            invalid={Boolean(errors.title)}
            onChange={(e) => setTitle(e.target.value)}
          />
        </Field>
        <Field
          label="How it would have happened"
          htmlFor="hyp-desc"
          hint="Also say what you would expect to find if it were true, and what would rule it out."
          error={errors.description}
        >
          <Textarea
            id="hyp-desc"
            rows={4}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Where it stands" htmlFor="hyp-status">
            <Select
              id="hyp-status"
              aria-label="Where it stands"
              value={status}
              options={labelOptions(THEORY_STATUS_LABELS)}
              onChange={(val) => setStatus(val as HypothesisStatus)}
            />
          </Field>
          <Field label="What kind of statement it is" htmlFor="hyp-kind">
            <Select
              id="hyp-kind"
              aria-label="What kind of statement it is"
              value={category}
              options={EPISTEMIC_LABELS.map((value) => ({ value, label: epistemicLabel(value) }))}
              onChange={(val) => setCategory(val as EpistemicLabel)}
            />
          </Field>
          <Field
            label="What it takes for granted"
            htmlFor="hyp-assumptions"
            hint="One per line."
            error={errors.assumptions}
          >
            <Textarea
              id="hyp-assumptions"
              rows={4}
              value={assumptions}
              onChange={(e) => setAssumptions(e.target.value)}
            />
          </Field>
          <Field
            label="Questions still open"
            htmlFor="hyp-questions"
            hint="One per line."
            error={errors.unresolvedQuestions}
          >
            <Textarea
              id="hyp-questions"
              rows={4}
              value={questions}
              onChange={(e) => setQuestions(e.target.value)}
            />
          </Field>
        </div>
        <Field label="What you make of it" htmlFor="hyp-view" error={errors.investigatorAssessment}>
          <Textarea
            id="hyp-view"
            rows={3}
            value={assessment}
            onChange={(e) => setAssessment(e.target.value)}
          />
        </Field>
        <Field label="Who and what it is about">
          <CheckList
            items={availableEntities.map((ent) => ({
              id: ent.id,
              label: ent.name,
              hint: ENTITY_VISUALS[ent.entityType]?.label,
            }))}
            selected={entityIds}
            onChange={setEntityIds}
            empty="This case has no people or things yet."
          />
        </Field>
        <Field label="Events it explains">
          <CheckList
            items={availableEvents.map((evt) => ({ id: evt.id, label: evt.title }))}
            selected={eventIds}
            onChange={setEventIds}
            empty="This case has no events yet."
          />
        </Field>
        {existing && (
          <Field
            label="Why you are changing it (optional)"
            htmlFor="hyp-reason"
            hint="Kept with the earlier versions."
            error={errors.revisionSummary}
          >
            <Input id="hyp-reason" value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
        )}
      </form>
    </Modal>
  );
}
