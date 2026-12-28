import { useEffect, useState, type FormEvent } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import {
  createEntitySchema,
  updateEntitySchema,
  type ConfidenceLevel,
  type EntityDetail,
  type EntitySummary,
  type EntityType,
  type SourceReliabilityLevel,
} from '@obscura/shared';
import {
  Button,
  Field,
  FormSection,
  Input,
  Modal,
  NoticeBanner,
  Select,
  TagInput,
  Textarea,
} from '@obscura/ui';
import { api, ApiClientError } from '../../api/client.js';
import {
  CONFIDENCE_LABELS,
  labelOptions,
  RELIABILITY_LABELS,
  splitList,
} from '../../lib/labels.js';
import { errorText, notifyDone } from '../../lib/notify.js';
import {
  extractApiFieldErrors,
  extractZodFieldErrors,
  type FieldErrorMap,
} from '../../lib/validation.js';
import { ENTITY_TYPE_OPTIONS } from './graph-palette.js';

type AttributeValue = string | number | boolean | null;

interface AttributeRow {
  key: string;
  value: string;
  /** Numbers and yes/no values stay what they were unless the text is changed. */
  original?: AttributeValue;
}

const asText = (value: unknown) => (value === null || value === undefined ? '' : String(value));

export function EntityFormModal({
  open,
  onClose,
  investigationId,
  existing,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  investigationId: string;
  existing?: EntitySummary | null;
  onSaved: (entity: EntityDetail) => void;
}) {
  const [name, setName] = useState('');
  const [entityType, setEntityType] = useState<EntityType>('person');
  const [aliases, setAliases] = useState('');
  const [description, setDescription] = useState('');
  const [confidence, setConfidence] = useState<ConfidenceLevel>('unassessed');
  const [reliability, setReliability] = useState<SourceReliabilityLevel>('unassessed');
  const [tags, setTags] = useState('');
  const [rows, setRows] = useState<AttributeRow[]>([]);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [errors, setErrors] = useState<FieldErrorMap>({});

  useEffect(() => {
    if (!open) return;
    setFormError(null);
    setErrors({});
    setName(existing?.name ?? '');
    setEntityType(existing?.entityType ?? 'person');
    setAliases(existing?.aliases.join(', ') ?? '');
    setDescription(existing?.description ?? '');
    setConfidence(existing?.confidence ?? 'unassessed');
    setReliability(existing?.sourceReliability ?? 'unassessed');
    setTags(existing?.tags.map((t) => t.name).join(', ') ?? '');
    setRows(
      Object.entries(existing?.attributes ?? {}).map(([key, value]) => ({
        key,
        value: asText(value),
        original: value as AttributeValue,
      })),
    );
    // Only when it opens: a refresh behind the form must not undo what is being typed.
  }, [open, existing?.id]);

  const change = (index: number, patch: Partial<AttributeRow>) =>
    setRows((prev) => prev.map((row, i) => (i === index ? { ...row, ...patch } : row)));

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const attributes: Record<string, AttributeValue> = {};
    for (const row of rows) {
      const key = row.key.trim();
      if (!key) continue;
      const value = row.value.trim();
      attributes[key] =
        row.original !== undefined && asText(row.original) === value ? row.original : value;
    }
    const candidate = {
      name,
      entityType,
      aliases: splitList(aliases),
      description,
      attributes,
      confidence,
      sourceReliability: reliability,
      tags: splitList(tags),
    };

    setErrors({});
    const invalid = (existing ? updateEntitySchema : createEntitySchema).safeParse(candidate);
    if (!invalid.success) return setErrors(extractZodFieldErrors(invalid));

    setSaving(true);
    try {
      const saved = existing
        ? await api.entities.update(
            investigationId,
            existing.id,
            updateEntitySchema.parse(candidate),
          )
        : await api.entities.create(investigationId, createEntitySchema.parse(candidate));
      notifyDone(existing ? 'Changes saved' : 'Added to the case', saved.name);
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
      title={existing ? `Edit ${existing.name}` : 'Add a person or thing'}
      maxWidthClass="max-w-2xl"
      footer={
        <>
          <Button variant="ghost" size="sm" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button variant="primary" size="sm" type="submit" form="entity-form" loading={saving}>
            {existing ? 'Save changes' : 'Add to case'}
          </Button>
        </>
      }
    >
      <form id="entity-form" noValidate onSubmit={(e) => void save(e)} className="space-y-5">
        {formError && (
          <NoticeBanner tone="danger" role="alert">
            {formError}
          </NoticeBanner>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name" htmlFor="ent-name" error={errors.name}>
            <Input
              id="ent-name"
              value={name}
              autoFocus
              invalid={Boolean(errors.name)}
              onChange={(e) => setName(e.target.value)}
            />
          </Field>
          <Field label="Kind" htmlFor="ent-type">
            <Select
              id="ent-type"
              aria-label="Kind"
              value={entityType}
              options={ENTITY_TYPE_OPTIONS}
              onChange={(val) => setEntityType(val as EntityType)}
            />
          </Field>
        </div>
        <Field
          label="Also known as"
          htmlFor="ent-aliases"
          hint="Other names, registrations or numbers. Press Enter after each."
          error={errors.aliases}
        >
          <TagInput
            id="ent-aliases"
            value={aliases}
            onChange={setAliases}
            placeholder="Another name"
          />
        </Field>
        <Field label="Description" htmlFor="ent-desc" error={errors.description}>
          <Textarea
            id="ent-desc"
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="How sure are you of this?" htmlFor="ent-conf">
            <Select
              id="ent-conf"
              aria-label="How sure are you of this?"
              value={confidence}
              options={labelOptions(CONFIDENCE_LABELS)}
              onChange={(val) => setConfidence(val as ConfidenceLevel)}
            />
          </Field>
          <Field label="How reliable is the source?" htmlFor="ent-rel">
            <Select
              id="ent-rel"
              aria-label="How reliable is the source?"
              value={reliability}
              options={labelOptions(RELIABILITY_LABELS)}
              onChange={(val) => setReliability(val as SourceReliabilityLevel)}
            />
          </Field>
        </div>
        <Field label="Tags" htmlFor="ent-tags" error={errors.tags}>
          <TagInput id="ent-tags" value={tags} onChange={setTags} />
        </Field>

        <FormSection
          title="Other details"
          description="Facts such as a phone number or a registration. Conflict checks compare details that share a name."
          action={
            <Button
              size="xs"
              leftIcon={<Plus className="h-3.5 w-3.5" />}
              onClick={() => setRows((prev) => [...prev, { key: '', value: '' }])}
            >
              Add a detail
            </Button>
          }
        >
          {errors.attributes && (
            <p role="alert" className="text-xs font-medium text-bad">
              {errors.attributes}
            </p>
          )}
          {rows.map((row, i) => (
            <div key={i} className="flex items-center gap-2">
              <Input
                value={row.key}
                aria-label={`Detail ${i + 1}, name`}
                placeholder="phone"
                onChange={(e) => change(i, { key: e.target.value })}
              />
              <Input
                value={row.value}
                aria-label={`Detail ${i + 1}, value`}
                placeholder="Value"
                onChange={(e) => change(i, { value: e.target.value })}
              />
              <Button
                variant="ghost"
                size="xs"
                className="w-8 shrink-0 px-0"
                aria-label={`Remove detail ${row.key || i + 1}`}
                onClick={() => setRows((prev) => prev.filter((_, j) => j !== i))}
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </div>
          ))}
        </FormSection>
      </form>
    </Modal>
  );
}
