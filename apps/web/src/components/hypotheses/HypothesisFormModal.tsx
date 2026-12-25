import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Scale } from 'lucide-react';
import {
  createHypothesisSchema,
  EPISTEMIC_LABELS,
  formatCategoryLabel,
  HYPOTHESIS_STATUSES,
  type EpistemicLabel,
  type HypothesisDetail,
  type HypothesisRecord,
  type HypothesisStatus,
  type LinkedEntityRef,
  type LinkedEventRef,
} from '@obscura/shared';
import {
  Button,
  Field,
  FormSection,
  Input,
  Modal,
  NoticeBanner,
  Select,
  Textarea,
  type SelectOption,
} from '@obscura/ui';
import { api, ApiClientError } from '../../api/client.js';
import { extractZodFieldErrors, type FieldErrorMap } from '../../lib/validation.js';
import { useToastStore } from '../../stores/ui-store.js';
import { useUndoStore } from '../../stores/undo-store.js';

interface HypothesisFormModalProps {
  open: boolean;
  onClose: () => void;
  investigationId: string;
  availableEntities: LinkedEntityRef[];
  availableEvents: LinkedEventRef[];
  existing?: HypothesisRecord | null;
  onSaved: (saved: HypothesisDetail) => void;
}

function parseLines(raw: string): string[] {
  return raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

export function HypothesisFormModal({
  open,
  onClose,
  investigationId,
  availableEntities,
  availableEvents,
  existing,
  onSaved,
}: HypothesisFormModalProps) {
  const pushToast = useToastStore((s) => s.push);
  const pushUndo = useUndoStore((s) => s.push);

  const [title, setTitle] = useState('');
  const [status, setStatus] = useState<HypothesisStatus>('proposed');
  const [epistemicCategory, setEpistemicCategory] = useState<EpistemicLabel>('hypothesis');
  const [description, setDescription] = useState('');
  const [assumptionsText, setAssumptionsText] = useState('');
  const [questionsText, setQuestionsText] = useState('');
  const [assessment, setAssessment] = useState('');
  const [selectedEntityIds, setSelectedEntityIds] = useState<string[]>([]);
  const [selectedEventIds, setSelectedEventIds] = useState<string[]>([]);
  const [revisionSummary, setRevisionSummary] = useState('');

  const [fieldErrors, setFieldErrors] = useState<FieldErrorMap>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const statusOptions = useMemo<SelectOption[]>(
    () => HYPOTHESIS_STATUSES.map((s) => ({ value: s, label: formatCategoryLabel(s) })),
    [],
  );

  const epistemicOptions = useMemo<SelectOption[]>(
    () => EPISTEMIC_LABELS.map((e) => ({ value: e, label: formatCategoryLabel(e) })),
    [],
  );

  useEffect(() => {
    if (!open) return;
    setTitle(existing?.title ?? '');
    setStatus(existing?.status ?? 'proposed');
    setEpistemicCategory(existing?.epistemicCategory ?? 'hypothesis');
    setDescription(existing?.description ?? '');
    setAssumptionsText((existing?.assumptions ?? []).join('\n'));
    setQuestionsText((existing?.unresolvedQuestions ?? []).join('\n'));
    setAssessment(existing?.investigatorAssessment ?? '');
    setSelectedEntityIds(existing?.relatedEntityIds ? [...existing.relatedEntityIds] : []);
    setSelectedEventIds(existing?.relatedEventIds ? [...existing.relatedEventIds] : []);
    setRevisionSummary('');
    setFieldErrors({});
    setFormError(null);
  }, [open, existing?.id]);

  const toggleId = (list: string[], id: string, setter: (next: string[]) => void) => {
    setter(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const payload = {
      title,
      status,
      epistemicCategory,
      description,
      assumptions: parseLines(assumptionsText),
      unresolvedQuestions: parseLines(questionsText),
      relatedEntityIds: selectedEntityIds,
      relatedEventIds: selectedEventIds,
      investigatorAssessment: assessment,
    };

    const parsed = createHypothesisSchema.safeParse(payload);
    if (!parsed.success) {
      const errs = extractZodFieldErrors(parsed);
      setFieldErrors(errs);
      if (errs.title) document.getElementById('hyp-title')?.focus();
      return;
    }

    setFieldErrors({});
    setSubmitting(true);
    try {
      if (existing) {
        const beforePayload = {
          title: existing.title,
          status: existing.status,
          epistemicCategory: existing.epistemicCategory,
          description: existing.description,
          assumptions: [...existing.assumptions],
          unresolvedQuestions: [...existing.unresolvedQuestions],
          relatedEntityIds: [...existing.relatedEntityIds],
          relatedEventIds: [...existing.relatedEventIds],
          investigatorAssessment: existing.investigatorAssessment,
        };
        const nextPayload = {
          ...parsed.data,
          ...(revisionSummary.trim() ? { revisionSummary: revisionSummary.trim() } : {}),
        };
        const saved = await api.hypotheses.update(investigationId, existing.id, nextPayload);
        pushUndo({
          label: `Edit hypothesis "${saved.title}"`,
          undo: async () => {
            await api.hypotheses.update(investigationId, existing.id, {
              ...beforePayload,
              revisionSummary: `Undo edit on "${saved.title}"`,
            });
          },
          redo: async () => {
            await api.hypotheses.update(investigationId, existing.id, {
              ...parsed.data,
              revisionSummary: `Redo edit on "${saved.title}"`,
            });
          },
        });
        pushToast({
          tone: 'success',
          title: 'Hypothesis updated',
          description: `Revision v${saved.revisionHistory.length} saved to audit trail.`,
        });
        onSaved(saved);
      } else {
        const created = await api.hypotheses.create(investigationId, parsed.data);
        pushToast({
          tone: 'success',
          title: 'Hypothesis recorded',
          description: 'Link supporting or contradicting evidence to evaluate this hypothesis.',
        });
        onSaved(created);
      }
      onClose();
    } catch (err) {
      setFormError(err instanceof ApiClientError ? err.message : 'Unable to save hypothesis.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      eyebrow={existing ? 'HYPOTHESIS REVISION' : 'COMPETING HYPOTHESIS'}
      icon={<Scale className="h-4.5 w-4.5" />}
      accent="violet"
      title={existing ? 'Edit Investigative Hypothesis' : 'Formulate Investigative Hypothesis'}
      subtitle="Document explicit assumptions, open questions, and epistemic standing without fabricated confidence scores."
      maxWidthClass="max-w-2xl"
      footerHint={<span>Revision history preserved in audit trail</span>}
      footer={
        <>
          <Button variant="ghost" size="sm" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="hypothesis-form"
            variant="primary"
            size="sm"
            loading={submitting}
          >
            {existing ? 'Save Revision' : 'Create Hypothesis'}
          </Button>
        </>
      }
    >
      <form id="hypothesis-form" noValidate onSubmit={handleSubmit} className="space-y-4">
        {formError && (
          <NoticeBanner tone="danger" role="alert">
            {formError}
          </NoticeBanner>
        )}

        <FormSection
          index="01"
          title="Proposition & Epistemic Standing"
          description="State the testable explanation and explicitly classify its evidentiary status."
        >
          <Field label="Hypothesis Title" htmlFor="hyp-title" required error={fieldErrors.title}>
            <Input
              id="hyp-title"
              value={title}
              invalid={Boolean(fieldErrors.title)}
              aria-required="true"
              onChange={(e) => {
                setTitle(e.target.value);
                if (fieldErrors.title) {
                  setFieldErrors((prev) => {
                    const next = { ...prev };
                    delete next.title;
                    return next;
                  });
                }
              }}
              placeholder="e.g., H1: Clerical manifest misdating rather than unauthorized transfer"
              autoFocus
            />
          </Field>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Evaluation Status" htmlFor="hyp-status">
              <Select
                id="hyp-status"
                aria-label="Hypothesis status"
                value={status}
                options={statusOptions}
                onChange={(val) => setStatus(val as HypothesisStatus)}
              />
            </Field>
            <Field
              label="Epistemic Classification"
              htmlFor="hyp-epistemic"
              hint="Distinguish unverified hypotheses from observations or verified facts"
            >
              <Select
                id="hyp-epistemic"
                aria-label="Epistemic classification"
                value={epistemicCategory}
                options={epistemicOptions}
                onChange={(val) => setEpistemicCategory(val as EpistemicLabel)}
              />
            </Field>
          </div>

          <Field label="Hypothesis Proposition & Narrative" htmlFor="hyp-desc">
            <Textarea
              id="hyp-desc"
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Describe the proposed explanation, mechanism, actors, and what observable evidence would confirm or falsify it…"
            />
          </Field>
        </FormSection>

        <FormSection
          index="02"
          title="Assumptions, Questions & Assessment"
          description="Expose unverified premises and remaining questions so competing hypotheses can be weighed fairly."
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field
              label="Explicit Assumptions (one per line)"
              htmlFor="hyp-assumptions"
              hint="Conditions that must hold true"
            >
              <Textarea
                id="hyp-assumptions"
                rows={3}
                value={assumptionsText}
                onChange={(e) => setAssumptionsText(e.target.value)}
                placeholder={'Port gate logs were not tampered with\nFlight departure time reflects UTC+1'}
              />
            </Field>
            <Field
              label="Unresolved Questions (one per line)"
              htmlFor="hyp-questions"
              hint="Follow-up inquiries needed to test this claim"
            >
              <Textarea
                id="hyp-questions"
                rows={3}
                value={questionsText}
                onChange={(e) => setQuestionsText(e.target.value)}
                placeholder={'Who signed the Berth 4 crane dispatch?\nCan airport passport logs corroborate travel?'}
              />
            </Field>
          </div>

          <Field label="Investigator Assessment" htmlFor="hyp-assessment">
            <Textarea
              id="hyp-assessment"
              rows={2}
              value={assessment}
              onChange={(e) => setAssessment(e.target.value)}
              placeholder="Summarize current analytical standing, counter-evidence weight, and next verification steps…"
            />
          </Field>
        </FormSection>

        {(availableEntities.length > 0 || availableEvents.length > 0 || existing) && (
          <FormSection
            index="03"
            title="Linked Context & Revision Log"
            description="Associate related entities and timeline events."
          >
            {availableEntities.length > 0 && (
              <div>
                <p className="text-xs font-medium text-[#C8CFDC] mb-1.5">
                  Related Entities ({selectedEntityIds.length} selected)
                </p>
                <div className="obscura-menu-scroll flex flex-wrap gap-1.5 max-h-24 overflow-y-auto rounded-[7px] border border-[#232936] bg-[#080A0F] p-2">
                  {availableEntities.map((ent) => {
                    const active = selectedEntityIds.includes(ent.id);
                    return (
                      <button
                        key={ent.id}
                        type="button"
                        onClick={() => toggleId(selectedEntityIds, ent.id, setSelectedEntityIds)}
                        className={`rounded-[5px] border px-2 py-1 text-[11px] transition-colors cursor-pointer ${
                          active
                            ? 'border-[#658DDB] bg-[#1F2C43] text-[#F1F4FA] font-medium'
                            : 'border-[#252A36] bg-[#10131B] text-[#9299A8] hover:border-[#3A4356] hover:text-[#E8EAF0]'
                        }`}
                      >
                        {ent.name}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {availableEvents.length > 0 && (
              <div>
                <p className="text-xs font-medium text-[#C8CFDC] mb-1.5">
                  Related Timeline Events ({selectedEventIds.length} selected)
                </p>
                <div className="obscura-menu-scroll flex flex-wrap gap-1.5 max-h-24 overflow-y-auto rounded-[7px] border border-[#232936] bg-[#080A0F] p-2">
                  {availableEvents.map((evt) => {
                    const active = selectedEventIds.includes(evt.id);
                    return (
                      <button
                        key={evt.id}
                        type="button"
                        onClick={() => toggleId(selectedEventIds, evt.id, setSelectedEventIds)}
                        className={`rounded-[5px] border px-2 py-1 text-[11px] transition-colors cursor-pointer ${
                          active
                            ? 'border-[#658DDB] bg-[#1F2C43] text-[#F1F4FA] font-medium'
                            : 'border-[#252A36] bg-[#10131B] text-[#9299A8] hover:border-[#3A4356] hover:text-[#E8EAF0]'
                        }`}
                      >
                        {evt.title}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {existing && (
              <Field
                label="Revision Note (optional)"
                htmlFor="hyp-rev-summary"
                hint="Recorded in this hypothesis's immutable revision log"
              >
                <Input
                  id="hyp-rev-summary"
                  value={revisionSummary}
                  onChange={(e) => setRevisionSummary(e.target.value)}
                  placeholder="e.g., Updated assessment after reviewing Zurich bank sighting"
                />
              </Field>
            )}
          </FormSection>
        )}
      </form>
    </Modal>
  );
}
