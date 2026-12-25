import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Clock } from 'lucide-react';
import {
  COMMON_TIMEZONES,
  formatTemporalDisplay,
  localWallTimeToUtcIso,
} from '@obscura/core';
import {
  CONFIDENCE_LEVELS,
  createTimelineEventSchema,
  EVENT_CATEGORIES,
  formatCategoryLabel,
  SOURCE_RELIABILITY_LEVELS,
  TIMESTAMP_PRECISIONS,
  updateTimelineEventSchema,
  type ConfidenceLevel,
  type EventCategory,
  type LinkedEntityRef,
  type SourceReliabilityLevel,
  type SupportingEvidenceRef,
  type TimelineEventDetail,
  type TimelineEventRecord,
  type TimestampPrecision,
} from '@obscura/shared';
import {
  Button,
  Checkbox,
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
import {
  extractApiFieldErrors,
  extractZodFieldErrors,
  type FieldErrorMap,
} from '../../lib/validation.js';
import { useToastStore } from '../../stores/ui-store.js';

interface EventFormModalProps {
  open: boolean;
  onClose: () => void;
  investigationId: string;
  availableEntities: LinkedEntityRef[];
  availableEvidence: SupportingEvidenceRef[];
  existing?: TimelineEventRecord | null;
  onSaved: (event: TimelineEventDetail) => void;
}

function isoToWallInput(iso: string | null, timeZone: string): string {
  if (!iso) return '';
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return '';
  const formatted = formatTemporalDisplay(ms, timeZone, 'exact');
  const match = formatted.match(/^(\d{4}-\d{2}-\d{2}(?:\s\d{2}:\d{2}(?::\d{2})?)?)/);
  return match?.[1] ?? iso.slice(0, 19).replace('T', ' ');
}

export function EventFormModal({
  open,
  onClose,
  investigationId,
  availableEntities,
  availableEvidence,
  existing,
  onSaved,
}: EventFormModalProps) {
  const pushToast = useToastStore((s) => s.push);

  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<EventCategory>('general');
  const [precision, setPrecision] = useState<TimestampPrecision>('exact');
  const [timezone, setTimezone] = useState('UTC');
  const [startInput, setStartInput] = useState('');
  const [endInput, setEndInput] = useState('');
  const [rawDateText, setRawDateText] = useState('');
  const [location, setLocation] = useState('');
  const [confidence, setConfidence] = useState<ConfidenceLevel>('unassessed');
  const [sourceReliability, setSourceReliability] = useState<SourceReliabilityLevel>('unassessed');
  const [description, setDescription] = useState('');
  const [notes, setNotes] = useState('');
  const [entityIds, setEntityIds] = useState<string[]>([]);
  const [evidenceIds, setEvidenceIds] = useState<string[]>([]);

  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrorMap>({});

  const categoryOptions = useMemo<SelectOption[]>(
    () => EVENT_CATEGORIES.map((c) => ({ value: c, label: formatCategoryLabel(c) })),
    [],
  );
  const precisionOptions = useMemo<SelectOption[]>(
    () => TIMESTAMP_PRECISIONS.map((p) => ({ value: p, label: formatCategoryLabel(p) })),
    [],
  );
  const tzOptions = useMemo<SelectOption[]>(
    () => COMMON_TIMEZONES.map((t) => ({ value: t.value, label: t.label })),
    [],
  );
  const confOptions = useMemo<SelectOption[]>(
    () => CONFIDENCE_LEVELS.map((c) => ({ value: c, label: formatCategoryLabel(c) })),
    [],
  );
  const relOptions = useMemo<SelectOption[]>(
    () => SOURCE_RELIABILITY_LEVELS.map((r) => ({ value: r, label: formatCategoryLabel(r) })),
    [],
  );

  useEffect(() => {
    if (!open) return;
    setFormError(null);
    setFieldErrors({});
    if (existing) {
      setTitle(existing.title);
      setCategory(existing.category);
      setPrecision(existing.timestampPrecision);
      setTimezone(existing.timezone || 'UTC');
      setStartInput(isoToWallInput(existing.startTimestamp, existing.timezone || 'UTC'));
      setEndInput(isoToWallInput(existing.endTimestamp, existing.timezone || 'UTC'));
      setRawDateText(existing.rawDateText ?? '');
      setLocation(existing.location ?? '');
      setConfidence(existing.confidence);
      setSourceReliability(existing.sourceReliability);
      setDescription(existing.description);
      setNotes(existing.notes);
      setEntityIds(existing.associatedEntityIds);
      setEvidenceIds(existing.supportingEvidenceIds);
    } else {
      setTitle('');
      setCategory('incident');
      setPrecision('exact');
      setTimezone('UTC');
      setStartInput('');
      setEndInput('');
      setRawDateText('');
      setLocation('');
      setConfidence('unassessed');
      setSourceReliability('unassessed');
      setDescription('');
      setNotes('');
      setEntityIds([]);
      setEvidenceIds([]);
    }
  }, [open, existing?.id]);

  const toggleId = (list: string[], id: string, setter: (next: string[]) => void) => {
    setter(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  };

  const resolveInputToIso = (raw: string): { iso: string | null; error?: string } => {
    const trimmed = raw.trim();
    if (!trimmed) return { iso: null };

    if (/(?:Z|[+-]\d{2}:\d{2})$/i.test(trimmed)) {
      const parsed = Date.parse(trimmed);
      if (Number.isNaN(parsed)) {
        return { iso: null, error: 'Enter a valid date/time like 2026-12-18 08:10 or 2026-12-18.' };
      }
      return { iso: new Date(parsed).toISOString() };
    }

    const converted = localWallTimeToUtcIso(trimmed, timezone);
    if (!converted) {
      return {
        iso: null,
        error: 'Use format YYYY-MM-DD or YYYY-MM-DD HH:mm (optionally with :ss).',
      };
    }
    return { iso: converted };
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const startRes = resolveInputToIso(startInput);
    const endRes = resolveInputToIso(endInput);

    const manualErrors: FieldErrorMap = {};
    if (startRes.error) manualErrors.startTimestamp = startRes.error;
    if (endRes.error) manualErrors.endTimestamp = endRes.error;
    if (Object.keys(manualErrors).length > 0) {
      setFieldErrors(manualErrors);
      return;
    }

    const candidate = {
      title,
      category,
      startTimestamp: startRes.iso,
      endTimestamp: endRes.iso,
      rawDateText: rawDateText.trim() || null,
      timezone,
      timestampPrecision: precision,
      location: location.trim() || null,
      confidence,
      sourceReliability,
      description,
      notes,
      associatedEntityIds: entityIds,
      supportingEvidenceIds: evidenceIds,
    };

    const parsed = existing
      ? updateTimelineEventSchema.safeParse(candidate)
      : createTimelineEventSchema.safeParse(candidate);

    if (!parsed.success) {
      setFieldErrors(extractZodFieldErrors(parsed));
      return;
    }

    setFieldErrors({});
    setSubmitting(true);
    try {
      const saved = existing
        ? await api.timeline.updateEvent(investigationId, existing.id, parsed.data)
        : await api.timeline.createEvent(investigationId, parsed.data as any);
      pushToast({
        tone: 'success',
        title: existing ? 'Timeline event updated' : 'Timeline event recorded',
        description: saved.title,
      });
      onSaved(saved);
      onClose();
    } catch (err) {
      if (err instanceof ApiClientError) {
        const fields = extractApiFieldErrors(err);
        if (Object.keys(fields).length > 0) setFieldErrors(fields);
        else setFormError(err.message);
      } else {
        setFormError('Unable to save timeline event.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      eyebrow={existing ? 'CHRONOLOGY REVISION' : 'CHRONOLOGY RECORD'}
      icon={<Clock className="h-4.5 w-4.5" />}
      accent="blue"
      title={existing ? 'Edit Timeline Event' : 'Record Timeline Event'}
      subtitle="Specify explicit timezone & precision. Choose 'Unspecified' when a source gives local clock time without timezone evidence."
      maxWidthClass="max-w-2xl"
      footerHint={<span>Unspecified timezones are never coerced to UTC</span>}
      footer={
        <>
          <Button variant="ghost" size="sm" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button
            variant="primary"
            size="sm"
            type="submit"
            form="timeline-event-form"
            loading={submitting}
          >
            {existing ? 'Save Event' : 'Record Event'}
          </Button>
        </>
      }
    >
      <form id="timeline-event-form" noValidate onSubmit={handleSubmit} className="space-y-4">
        {formError && (
          <NoticeBanner tone="danger" role="alert">
            {formError}
          </NoticeBanner>
        )}

        <FormSection
          index="01"
          title="Event Identity & Location"
          description="Designate what occurred, its event category, and geographical reference."
        >
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <Field label="Event Title" htmlFor="evt-title" required error={fieldErrors.title}>
                <Input
                  id="evt-title"
                  value={title}
                  invalid={Boolean(fieldErrors.title)}
                  aria-required="true"
                  onChange={(e) => {
                    setTitle(e.target.value);
                    if (fieldErrors.title) setFieldErrors((p) => ({ ...p, title: '' }));
                  }}
                  placeholder="e.g., Vessel Transponder Signal Ceased"
                  autoFocus
                />
              </Field>
            </div>

            <Field label="Category" htmlFor="evt-category">
              <Select
                id="evt-category"
                aria-label="Category"
                value={category}
                options={categoryOptions}
                onChange={(val) => setCategory(val as EventCategory)}
              />
            </Field>
          </div>

          <Field label="Location" htmlFor="evt-loc">
            <Input
              id="evt-loc"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              placeholder="e.g., Berth 4 Terminal or Zurich Branch"
            />
          </Field>
        </FormSection>

        <FormSection
          index="02"
          title="Temporal Precision & Timezone"
          description="Preserve exact precision and raw witness phrasing without fabricating certainty."
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Timestamp Precision" htmlFor="evt-precision">
              <Select
                id="evt-precision"
                aria-label="Timestamp Precision"
                value={precision}
                options={precisionOptions}
                onChange={(val) => setPrecision(val as TimestampPrecision)}
              />
            </Field>

            <Field label="Declared Timezone" htmlFor="evt-tz">
              <Select
                id="evt-tz"
                aria-label="Declared Timezone"
                value={timezone}
                options={tzOptions}
                onChange={setTimezone}
              />
            </Field>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field
              label="Start Date / Time (in declared TZ)"
              htmlFor="evt-start"
              hint="YYYY-MM-DD HH:mm or YYYY-MM-DD. Leave blank if unknown."
              error={fieldErrors.startTimestamp}
            >
              <Input
                id="evt-start"
                value={startInput}
                invalid={Boolean(fieldErrors.startTimestamp)}
                onChange={(e) => {
                  setStartInput(e.target.value);
                  if (fieldErrors.startTimestamp) {
                    setFieldErrors((p) => ({ ...p, startTimestamp: '' }));
                  }
                }}
                placeholder="2026-12-18 08:10"
                className="font-mono text-xs"
              />
            </Field>

            <Field
              label="End Date / Time (Optional Duration)"
              htmlFor="evt-end"
              hint="Specify for multi-hour or multi-day duration events."
              error={fieldErrors.endTimestamp}
            >
              <Input
                id="evt-end"
                value={endInput}
                invalid={Boolean(fieldErrors.endTimestamp)}
                onChange={(e) => {
                  setEndInput(e.target.value);
                  if (fieldErrors.endTimestamp) {
                    setFieldErrors((p) => ({ ...p, endTimestamp: '' }));
                  }
                }}
                placeholder="2026-12-18 11:00"
                className="font-mono text-xs"
              />
            </Field>
          </div>

          <Field
            label="Raw / Uncertain Date Reference"
            htmlFor="evt-raw"
            hint="Verbatim phrasing from witness or document (e.g., 'Late evening Dec 18')."
          >
            <Input
              id="evt-raw"
              value={rawDateText}
              onChange={(e) => setRawDateText(e.target.value)}
              placeholder="e.g., Early morning prior to customs audit"
            />
          </Field>
        </FormSection>

        <FormSection
          index="03"
          title="Assessment & Narrative"
          description="Separate factual event summaries from analyst caveats and reliability ratings."
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Confidence Assessment" htmlFor="evt-conf">
              <Select
                id="evt-conf"
                aria-label="Confidence Assessment"
                value={confidence}
                options={confOptions}
                onChange={(val) => setConfidence(val as ConfidenceLevel)}
              />
            </Field>

            <Field label="Source Reliability" htmlFor="evt-rel">
              <Select
                id="evt-rel"
                aria-label="Source Reliability"
                value={sourceReliability}
                options={relOptions}
                onChange={(val) => setSourceReliability(val as SourceReliabilityLevel)}
              />
            </Field>
          </div>

          <Field label="Description" htmlFor="evt-desc">
            <Textarea
              id="evt-desc"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Factual summary of what occurred and how it was observed…"
              rows={2}
            />
          </Field>

          <Field label="Analyst Notes" htmlFor="evt-notes">
            <Textarea
              id="evt-notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Timezone caveats, corroboration gaps, or follow-up checks…"
              rows={2}
            />
          </Field>
        </FormSection>

        <FormSection
          index="04"
          title="Linked Entities & Evidence"
          description="Associate participating entities and source documents for timeline cross-referencing."
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <p className="text-xs font-medium text-[#C8CFDC]">
                Associated Entities ({entityIds.length})
              </p>
              {availableEntities.length === 0 ? (
                <p className="text-[11px] text-[#7B8395]">No entities in this case yet.</p>
              ) : (
                <div className="obscura-menu-scroll max-h-32 overflow-y-auto space-y-1 rounded-[7px] border border-[#232936] bg-[#080A0F] p-2">
                  {availableEntities.map((ent) => {
                    const checked = entityIds.includes(ent.id);
                    return (
                      <div
                        key={ent.id}
                        className={`rounded-[5px] px-2 py-1 text-xs transition-colors ${
                          checked ? 'bg-[#1F2C43] text-[#F1F4FA]' : 'text-[#B8C0CE] hover:bg-[#171D2A]'
                        }`}
                      >
                        <Checkbox
                          checked={checked}
                          onChange={() => toggleId(entityIds, ent.id, setEntityIds)}
                          className="w-full"
                          label={
                            <span className="flex items-center justify-between gap-2">
                              <span dir="auto" className="truncate">
                                {ent.name}
                              </span>
                              <span className="font-mono text-[10px] text-[#7D8596] shrink-0">
                                {formatCategoryLabel(ent.entityType)}
                              </span>
                            </span>
                          }
                        />
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="space-y-1.5">
              <p className="text-xs font-medium text-[#C8CFDC]">
                Supporting Evidence ({evidenceIds.length})
              </p>
              {availableEvidence.length === 0 ? (
                <p className="text-[11px] text-[#7B8395]">No evidence in this case yet.</p>
              ) : (
                <div className="obscura-menu-scroll max-h-32 overflow-y-auto space-y-1 rounded-[7px] border border-[#232936] bg-[#080A0F] p-2">
                  {availableEvidence.map((ev) => {
                    const checked = evidenceIds.includes(ev.id);
                    return (
                      <div
                        key={ev.id}
                        className={`rounded-[5px] px-2 py-1 text-xs transition-colors ${
                          checked ? 'bg-[#1F2C43] text-[#F1F4FA]' : 'text-[#B8C0CE] hover:bg-[#171D2A]'
                        }`}
                      >
                        <Checkbox
                          checked={checked}
                          onChange={() => toggleId(evidenceIds, ev.id, setEvidenceIds)}
                          className="w-full"
                          label={
                            <span dir="auto" className="block truncate">
                              {ev.title}
                            </span>
                          }
                        />
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </FormSection>
      </form>
    </Modal>
  );
}
