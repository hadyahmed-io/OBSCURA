import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { COMMON_TIMEZONES, formatTemporalDisplay, localWallTimeToUtcIso } from '@obscura/core';
import {
  createTimelineEventSchema,
  EVENT_CATEGORIES,
  formatCategoryLabel,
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
  Field,
  FormSection,
  Input,
  Modal,
  NoticeBanner,
  Select,
  Textarea,
} from '@obscura/ui';
import { api, ApiClientError } from '../../api/client.js';
import { PRECISION_LABELS, zoneName } from '../../lib/event-time.js';
import { CONFIDENCE_LABELS, labelOptions, RELIABILITY_LABELS } from '../../lib/labels.js';
import { errorText, notifyDone } from '../../lib/notify.js';
import {
  extractApiFieldErrors,
  extractZodFieldErrors,
  type FieldErrorMap,
} from '../../lib/validation.js';
import { CheckList } from '../CheckList.js';
import { EvidencePicker } from '../EvidencePicker.js';
import { ENTITY_VISUALS } from '../graph/graph-palette.js';

const CATEGORY_OPTIONS = EVENT_CATEGORIES.map((value) => ({
  value,
  label: formatCategoryLabel(value),
}));

function toWallText(iso: string | null, timeZone: string): string {
  const ms = iso ? Date.parse(iso) : NaN;
  if (Number.isNaN(ms)) return '';
  const text = formatTemporalDisplay(ms, timeZone, 'exact');
  return (text.match(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/)?.[0] ?? '').replace(/:00$/, '');
}

function readTime(raw: string, timeZone: string): { iso: string | null; error?: string } {
  const text = raw.trim();
  if (!text) return { iso: null };
  const error = 'Write it as 2026-12-18 or 2026-12-18 08:10, with a date that exists.';
  // A pasted timestamp that carries its own offset wins over the chosen time zone.
  if (/(?:Z|[+-]\d{2}:\d{2})$/i.test(text)) {
    const ms = Date.parse(text);
    return Number.isNaN(ms) ? { iso: null, error } : { iso: new Date(ms).toISOString() };
  }
  const iso = localWallTimeToUtcIso(text, timeZone);
  return iso ? { iso } : { iso: null, error };
}

export function EventFormModal({
  open,
  onClose,
  investigationId,
  availableEntities,
  availableEvidence,
  existing,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  investigationId: string;
  availableEntities: LinkedEntityRef[];
  availableEvidence: SupportingEvidenceRef[];
  existing?: TimelineEventRecord | null;
  onSaved: (event: TimelineEventDetail) => void;
}) {
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<EventCategory>('general');
  const [precision, setPrecision] = useState<TimestampPrecision>('minute');
  const [timezone, setTimezone] = useState('UTC');
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [rawDate, setRawDate] = useState('');
  const [location, setLocation] = useState('');
  const [confidence, setConfidence] = useState<ConfidenceLevel>('unassessed');
  const [reliability, setReliability] = useState<SourceReliabilityLevel>('unassessed');
  const [description, setDescription] = useState('');
  const [notes, setNotes] = useState('');
  const [entityIds, setEntityIds] = useState<string[]>([]);
  const [evidenceIds, setEvidenceIds] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [errors, setErrors] = useState<FieldErrorMap>({});

  const zoneOptions = useMemo(() => {
    const known = COMMON_TIMEZONES.map((z) => ({ value: z.value as string, label: z.label as string }));
    return known.some((z) => z.value === timezone)
      ? known
      : [...known, { value: timezone, label: zoneName(timezone) }];
  }, [timezone]);

  useEffect(() => {
    if (!open) return;
    const zone = existing?.timezone || 'UTC';
    setFormError(null);
    setErrors({});
    setTitle(existing?.title ?? '');
    setCategory(existing?.category ?? 'general');
    setPrecision(existing?.timestampPrecision ?? 'minute');
    setTimezone(zone);
    setStart(toWallText(existing?.startTimestamp ?? null, zone));
    setEnd(toWallText(existing?.endTimestamp ?? null, zone));
    setRawDate(existing?.rawDateText ?? '');
    setLocation(existing?.location ?? '');
    setConfidence(existing?.confidence ?? 'unassessed');
    setReliability(existing?.sourceReliability ?? 'unassessed');
    setDescription(existing?.description ?? '');
    setNotes(existing?.notes ?? '');
    setEntityIds(existing?.associatedEntityIds ?? []);
    setEvidenceIds(existing?.supportingEvidenceIds ?? []);
    // Only when it opens: a refresh behind the form must not undo what is being typed.
  }, [open, existing?.id]);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const from = readTime(start, timezone);
    const until = readTime(end, timezone);
    if (from.error || until.error) {
      return setErrors({
        ...(from.error ? { startTimestamp: from.error } : {}),
        ...(until.error ? { endTimestamp: until.error } : {}),
      });
    }
    const candidate = {
      title,
      category,
      startTimestamp: from.iso,
      endTimestamp: until.iso,
      rawDateText: rawDate.trim() || null,
      timezone,
      timestampPrecision: precision,
      location: location.trim() || null,
      confidence,
      sourceReliability: reliability,
      description,
      notes,
      associatedEntityIds: entityIds,
      supportingEvidenceIds: evidenceIds,
    };
    const checked = (existing ? updateTimelineEventSchema : createTimelineEventSchema).safeParse(
      candidate,
    );
    if (!checked.success) return setErrors(extractZodFieldErrors(checked));

    setErrors({});
    setSaving(true);
    try {
      const saved = existing
        ? await api.timeline.updateEvent(
            investigationId,
            existing.id,
            updateTimelineEventSchema.parse(candidate),
          )
        : await api.timeline.createEvent(
            investigationId,
            createTimelineEventSchema.parse(candidate),
          );
      notifyDone(existing ? 'Event saved' : 'Event added', saved.title);
      onSaved(saved);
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
      title={existing ? 'Edit event' : 'Add an event'}
      maxWidthClass="max-w-2xl"
      footer={
        <>
          <Button variant="ghost" size="sm" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button variant="primary" size="sm" type="submit" form="event-form" loading={saving}>
            {existing ? 'Save changes' : 'Add event'}
          </Button>
        </>
      }
    >
      <form id="event-form" noValidate onSubmit={(e) => void save(e)} className="space-y-5">
        {formError && (
          <NoticeBanner tone="danger" role="alert">
            {formError}
          </NoticeBanner>
        )}
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="sm:col-span-2">
            <Field label="What happened" htmlFor="evt-title" error={errors.title}>
              <Input
                id="evt-title"
                value={title}
                autoFocus
                invalid={Boolean(errors.title)}
                onChange={(e) => setTitle(e.target.value)}
              />
            </Field>
          </div>
          <Field label="Kind" htmlFor="evt-category">
            <Select
              id="evt-category"
              aria-label="Kind"
              value={category}
              options={CATEGORY_OPTIONS}
              onChange={(val) => setCategory(val as EventCategory)}
            />
          </Field>
        </div>

        <FormSection title="When">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label="Started"
              htmlFor="evt-start"
              hint="2026-12-18 08:10. Leave empty if nobody knows."
              error={errors.startTimestamp}
            >
              <Input
                id="evt-start"
                value={start}
                className="tabular-nums"
                invalid={Boolean(errors.startTimestamp)}
                onChange={(e) => setStart(e.target.value)}
              />
            </Field>
            <Field
              label="Ended"
              htmlFor="evt-end"
              hint="Only if it lasted a while."
              error={errors.endTimestamp}
            >
              <Input
                id="evt-end"
                value={end}
                className="tabular-nums"
                invalid={Boolean(errors.endTimestamp)}
                onChange={(e) => setEnd(e.target.value)}
              />
            </Field>
            <Field
              label="Time zone of the source"
              htmlFor="evt-tz"
              hint="Choose Not known if the source does not say. Obscura will not guess."
              error={errors.timezone}
            >
              <Select
                id="evt-tz"
                aria-label="Time zone of the source"
                value={timezone}
                options={zoneOptions}
                onChange={setTimezone}
              />
            </Field>
            <Field label="How exact is that?" htmlFor="evt-precision">
              <Select
                id="evt-precision"
                aria-label="How exact is that?"
                value={precision}
                options={labelOptions(PRECISION_LABELS)}
                onChange={(val) => setPrecision(val as TimestampPrecision)}
              />
            </Field>
          </div>
          <Field
            label="Date in the source's own words"
            htmlFor="evt-raw"
            hint="Such as: late in the evening, the day before the audit."
            error={errors.rawDateText}
          >
            <Input id="evt-raw" value={rawDate} onChange={(e) => setRawDate(e.target.value)} />
          </Field>
        </FormSection>

        <Field label="Place" htmlFor="evt-loc" error={errors.location}>
          <Input id="evt-loc" value={location} onChange={(e) => setLocation(e.target.value)} />
        </Field>
        <Field label="Description" htmlFor="evt-desc" error={errors.description}>
          <Textarea
            id="evt-desc"
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </Field>
        <Field label="Your notes" htmlFor="evt-notes" error={errors.notes}>
          <Textarea
            id="evt-notes"
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="How sure are you?" htmlFor="evt-conf">
            <Select
              id="evt-conf"
              aria-label="How sure are you?"
              value={confidence}
              options={labelOptions(CONFIDENCE_LABELS)}
              onChange={(val) => setConfidence(val as ConfidenceLevel)}
            />
          </Field>
          <Field label="How reliable is the source?" htmlFor="evt-rel">
            <Select
              id="evt-rel"
              aria-label="How reliable is the source?"
              value={reliability}
              options={labelOptions(RELIABILITY_LABELS)}
              onChange={(val) => setReliability(val as SourceReliabilityLevel)}
            />
          </Field>
        </div>
        <Field label="Who and what was involved">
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
        <Field label="Evidence that backs it">
          <EvidencePicker
            evidence={availableEvidence}
            selected={evidenceIds}
            onChange={setEvidenceIds}
          />
        </Field>
      </form>
    </Modal>
  );
}
