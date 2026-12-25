import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Plus, Trash2, Users } from 'lucide-react';
import {
  CONFIDENCE_LEVELS,
  createEntitySchema,
  ENTITY_TYPES,
  formatCategoryLabel,
  SOURCE_RELIABILITY_LEVELS,
  updateEntitySchema,
  type ConfidenceLevel,
  type EntityDetail,
  type EntitySummary,
  type EntityType,
  type InvestigationSummary,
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
  type SelectOption,
} from '@obscura/ui';
import { api, ApiClientError } from '../../api/client.js';
import {
  extractApiFieldErrors,
  extractZodFieldErrors,
  type FieldErrorMap,
} from '../../lib/validation.js';
import { useToastStore } from '../../stores/ui-store.js';

interface EntityFormModalProps {
  open: boolean;
  onClose: () => void;
  investigationId?: string;
  investigations?: InvestigationSummary[];
  existing?: EntitySummary | null;
  onSaved: (entity: EntityDetail) => void;
}

interface AttributeRow {
  key: string;
  value: string;
}

const EMPTY_INVESTIGATIONS: InvestigationSummary[] = [];

export function EntityFormModal({
  open,
  onClose,
  investigationId,
  investigations = EMPTY_INVESTIGATIONS,
  existing,
  onSaved,
}: EntityFormModalProps) {
  const pushToast = useToastStore((s) => s.push);

  const [selectedInvId, setSelectedInvId] = useState(investigationId ?? '');
  const [name, setName] = useState('');
  const [entityType, setEntityType] = useState<EntityType>('person');
  const [aliasesRaw, setAliasesRaw] = useState('');
  const [description, setDescription] = useState('');
  const [confidence, setConfidence] = useState<ConfidenceLevel>('unassessed');
  const [sourceReliability, setSourceReliability] = useState<SourceReliabilityLevel>('unassessed');
  const [tagsRaw, setTagsRaw] = useState('');
  const [attrRows, setAttrRows] = useState<AttributeRow[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrorMap>({});

  const invOptions = useMemo<SelectOption[]>(
    () => investigations.map((i) => ({ value: i.id, label: i.title })),
    [investigations],
  );
  const typeOptions = useMemo<SelectOption[]>(
    () => ENTITY_TYPES.map((t) => ({ value: t, label: formatCategoryLabel(t) })),
    [],
  );
  const confidenceOptions = useMemo<SelectOption[]>(
    () => CONFIDENCE_LEVELS.map((c) => ({ value: c, label: formatCategoryLabel(c) })),
    [],
  );
  const reliabilityOptions = useMemo<SelectOption[]>(
    () => SOURCE_RELIABILITY_LEVELS.map((r) => ({ value: r, label: formatCategoryLabel(r) })),
    [],
  );

  useEffect(() => {
    if (!open) return;
    setFormError(null);
    setFieldErrors({});
    if (existing) {
      setSelectedInvId(existing.investigationId);
      setName(existing.name);
      setEntityType(existing.entityType);
      setAliasesRaw(existing.aliases.join(', '));
      setDescription(existing.description);
      setConfidence(existing.confidence);
      setSourceReliability(existing.sourceReliability);
      setTagsRaw(existing.tags.map((t) => t.name).join(', '));
      setAttrRows(
        Object.entries(existing.attributes ?? {}).map(([key, val]) => ({
          key,
          value: val === null || val === undefined ? '' : String(val),
        })),
      );
    } else {
      setSelectedInvId(investigationId ?? investigations[0]?.id ?? '');
      setName('');
      setEntityType('person');
      setAliasesRaw('');
      setDescription('');
      setConfidence('unassessed');
      setSourceReliability('unassessed');
      setTagsRaw('');
      setAttrRows([]);
    }
  }, [open, existing?.id, investigationId]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const targetInvId = existing?.investigationId ?? investigationId ?? selectedInvId;
    if (!targetInvId) {
      setFieldErrors({ investigationId: 'Select an investigation for this entity.' });
      return;
    }

    const aliases = aliasesRaw
      .split(',')
      .map((a) => a.trim())
      .filter(Boolean);
    const tags = tagsRaw
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);

    const attributes: Record<string, string | number | boolean | null> = {};
    for (const row of attrRows) {
      const k = row.key.trim();
      if (k) {
        attributes[k] = row.value.trim();
      }
    }

    const candidate = {
      name,
      entityType,
      aliases,
      description,
      attributes,
      confidence,
      sourceReliability,
      tags,
    };

    const parsed = existing
      ? updateEntitySchema.safeParse(candidate)
      : createEntitySchema.safeParse(candidate);

    if (!parsed.success) {
      setFieldErrors(extractZodFieldErrors(parsed));
      return;
    }

    setFieldErrors({});
    setSubmitting(true);
    try {
      const saved = existing
        ? await api.entities.update(targetInvId, existing.id, parsed.data)
        : await api.entities.create(targetInvId, parsed.data as any);
      pushToast({
        tone: 'success',
        title: existing ? 'Entity updated' : 'Entity created',
        description: `"${saved.name}" saved and logged.`,
      });
      onSaved(saved);
      onClose();
    } catch (err) {
      if (err instanceof ApiClientError) {
        const fields = extractApiFieldErrors(err);
        if (Object.keys(fields).length > 0) setFieldErrors(fields);
        else setFormError(err.message);
      } else {
        setFormError('Unable to save entity.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      eyebrow={existing ? 'ENTITY DOSSIER UPDATE' : 'INTELLIGENCE NODE'}
      icon={<Users className="h-4.5 w-4.5" />}
      accent="violet"
      title={existing ? 'Edit Entity Metadata' : 'Create Investigative Entity'}
      subtitle="Typed nodes represent people, organizations, locations, vessels, devices, accounts, or claims inside an investigation."
      maxWidthClass="max-w-2xl"
      footerHint={<span>Indexed for graph &amp; global search</span>}
      footer={
        <>
          <Button variant="ghost" size="sm" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button
            variant="primary"
            size="sm"
            type="submit"
            form="entity-form"
            loading={submitting}
          >
            {existing ? 'Save Entity' : 'Create Entity'}
          </Button>
        </>
      }
    >
      <form id="entity-form" noValidate onSubmit={handleSubmit} className="space-y-4">
        {formError && (
          <NoticeBanner tone="danger" role="alert">
            {formError}
          </NoticeBanner>
        )}

        {/* Section 01: Entity Identity */}
        <FormSection
          index="01"
          title="Entity Identity"
          description="Primary name, node type classification, and known aliases or external identifiers."
        >
          {!existing && !investigationId && (
            <Field
              label="Target Investigation"
              htmlFor="ent-inv"
              required
              error={fieldErrors.investigationId}
            >
              <Select
                id="ent-inv"
                aria-label="Target Investigation"
                value={selectedInvId}
                options={invOptions}
                invalid={Boolean(fieldErrors.investigationId)}
                onChange={(val) => {
                  setSelectedInvId(val);
                  setFieldErrors((p) => ({ ...p, investigationId: '' }));
                }}
              />
            </Field>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Entity Name" htmlFor="ent-name" required error={fieldErrors.name}>
              <Input
                id="ent-name"
                value={name}
                invalid={Boolean(fieldErrors.name)}
                aria-required="true"
                onChange={(e) => {
                  setName(e.target.value);
                  if (fieldErrors.name) setFieldErrors((p) => ({ ...p, name: '' }));
                }}
                placeholder="e.g., Viktor Kroll or Meridian Holdings"
                autoFocus
              />
            </Field>

            <Field label="Node Type" htmlFor="ent-type">
              <Select
                id="ent-type"
                aria-label="Node Type"
                value={entityType}
                options={typeOptions}
                onChange={(val) => setEntityType(val as EntityType)}
              />
            </Field>
          </div>

          <Field
            label="Aliases & Known Identifiers"
            htmlFor="ent-aliases"
            hint="Press Enter or comma to add each alias, IMO, registration, or handle."
            error={fieldErrors.aliases}
          >
            <TagInput
              id="ent-aliases"
              value={aliasesRaw}
              onChange={setAliasesRaw}
              placeholder="e.g., V. Kroll, IMO-9481204, +44-20-5550"
            />
          </Field>
        </FormSection>

        {/* Section 02: Assessment & Context */}
        <FormSection
          index="02"
          title="Assessment & Context"
          description="Record analytical confidence, source reliability, and investigative background."
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Confidence Assessment" htmlFor="ent-conf">
              <Select
                id="ent-conf"
                aria-label="Confidence Assessment"
                value={confidence}
                options={confidenceOptions}
                onChange={(val) => setConfidence(val as ConfidenceLevel)}
              />
            </Field>

            <Field label="Source Reliability" htmlFor="ent-rel">
              <Select
                id="ent-rel"
                aria-label="Source Reliability"
                value={sourceReliability}
                options={reliabilityOptions}
                onChange={(val) => setSourceReliability(val as SourceReliabilityLevel)}
              />
            </Field>
          </div>

          <Field label="Description" htmlFor="ent-desc">
            <Textarea
              id="ent-desc"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Background context, role in investigation, and identifying details…"
              rows={3}
            />
          </Field>

          <Field label="Tags" htmlFor="ent-tags" error={fieldErrors.tags}>
            <TagInput
              id="ent-tags"
              value={tagsRaw}
              onChange={setTagsRaw}
              placeholder="broker, key-subject, vessel"
            />
          </Field>
        </FormSection>

        {/* Section 03: Structured Attributes */}
        <FormSection
          index="03"
          title={`Structured Attributes (${attrRows.length})`}
          description="Key-value fields evaluated by entity search and contradiction detection rules."
          action={
            <Button
              variant="secondary"
              size="xs"
              leftIcon={<Plus className="h-3 w-3" />}
              onClick={() => setAttrRows((prev) => [...prev, { key: '', value: '' }])}
            >
              Add Attribute
            </Button>
          }
        >
          {attrRows.length === 0 ? (
            <p className="text-xs text-[#7B8395]">
              No structured attributes added yet (e.g., <code className="font-mono text-[#B0B8C7]">registration_id</code>,{' '}
              <code className="font-mono text-[#B0B8C7]">jurisdiction</code>,{' '}
              <code className="font-mono text-[#B0B8C7]">ip_address</code>).
            </p>
          ) : (
            <div className="space-y-2">
              {attrRows.map((row, idx) => (
                <div key={idx} className="flex items-center gap-2">
                  <Input
                    value={row.key}
                    onChange={(e) =>
                      setAttrRows((prev) =>
                        prev.map((item, i) => (i === idx ? { ...item, key: e.target.value } : item)),
                      )
                    }
                    placeholder="attribute_key"
                    className="font-mono text-xs"
                  />
                  <Input
                    value={row.value}
                    onChange={(e) =>
                      setAttrRows((prev) =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, value: e.target.value } : item,
                        ),
                      )
                    }
                    placeholder="value"
                  />
                  <Button
                    variant="ghost"
                    size="xs"
                    aria-label="Remove attribute row"
                    onClick={() => setAttrRows((prev) => prev.filter((_, i) => i !== idx))}
                  >
                    <Trash2 className="h-3.5 w-3.5 text-[#F2939F]" />
                  </Button>
                </div>
              ))}
            </div>
          )}
        </FormSection>
      </form>
    </Modal>
  );
}
