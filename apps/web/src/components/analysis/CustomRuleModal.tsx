import { useEffect, useState, type FormEvent } from 'react';
import {
  createCustomRuleSchema,
  EVENT_CATEGORIES,
  formatCategoryLabel,
  type CustomAnalysisRuleRecord,
  type CustomRuleConfig,
  type CustomRuleKind,
  type InconsistencySeverity,
} from '@obscura/shared';
import {
  Button,
  Checkbox,
  DatePicker,
  Field,
  Input,
  Modal,
  NoticeBanner,
  Select,
  Textarea,
} from '@obscura/ui';
import { api, ApiClientError } from '../../api/client.js';
import { labelOptions } from '../../lib/labels.js';
import { errorText, notifyDone } from '../../lib/notify.js';
import { SEVERITY_LABELS } from '../../lib/presenters.js';
import {
  extractApiFieldErrors,
  extractZodFieldErrors,
  type FieldErrorMap,
} from '../../lib/validation.js';
import { ENTITY_TYPE_OPTIONS } from '../graph/graph-palette.js';

export const RULE_KIND_LABELS: Record<CustomRuleKind, string> = {
  keyword_cooccurrence_conflict: 'Two texts use opposite words',
  entity_attribute_conflict: 'Two records share one detail but not another',
  entity_missing_attribute: 'A record has no value for a detail',
  event_date_window_conflict: 'An event is outside the expected dates',
};

/** The rule in one sentence, as shown in the list of rules. */
export function describeRule(kind: CustomRuleKind, config: CustomRuleConfig): string {
  const things =
    config.entityType && config.entityType !== 'all'
      ? `records of the kind "${ENTITY_TYPE_OPTIONS.find((o) => o.value === config.entityType)?.label}"`
      : 'records of any kind';
  switch (kind) {
    case 'keyword_cooccurrence_conflict':
      return `One text says "${config.termA}" and another says "${config.termB}"${config.subjectKeyword ? `, and both mention "${config.subjectKeyword}"` : ''}.`;
    case 'entity_attribute_conflict':
      return `Two ${things} have the same ${config.matchAttribute} but a different ${config.compareAttribute}.`;
    case 'entity_missing_attribute':
      return `Finds ${things} without ${config.requiredAttribute}.`;
    case 'event_date_window_conflict': {
      const bounds = [
        config.minDate && `before ${config.minDate}`,
        config.maxDate && `after ${config.maxDate}`,
        config.requireSupportingEvidence && 'without evidence',
      ].filter(Boolean);
      const what =
        config.eventCategory && config.eventCategory !== 'all'
          ? `Events of the kind "${formatCategoryLabel(config.eventCategory)}"`
          : 'Events';
      return `${what} ${bounds.join(' or ')}.`;
    }
  }
}

const EMPTY: Required<CustomRuleConfig> = {
  entityType: 'all',
  matchAttribute: '',
  compareAttribute: '',
  requiredAttribute: '',
  eventCategory: 'all',
  minDate: '',
  maxDate: '',
  requireSupportingEvidence: false,
  subjectKeyword: '',
  termA: '',
  termB: '',
};

/** Keeps only what this kind of rule uses, and says what is still missing. */
function readConfig(kind: CustomRuleKind, form: Required<CustomRuleConfig>) {
  const errors: FieldErrorMap = {};
  const text = (key: 'matchAttribute' | 'compareAttribute' | 'requiredAttribute' | 'termA' | 'termB', message: string) => {
    const value = form[key].trim();
    if (!value) errors[key] = message;
    return value;
  };
  let config: CustomRuleConfig;
  switch (kind) {
    case 'entity_attribute_conflict':
      config = {
        entityType: form.entityType,
        matchAttribute: text('matchAttribute', 'Which detail do they share?'),
        compareAttribute: text('compareAttribute', 'Which detail should agree?'),
      };
      break;
    case 'entity_missing_attribute':
      config = {
        entityType: form.entityType,
        requiredAttribute: text('requiredAttribute', 'Which detail must be filled in?'),
      };
      break;
    case 'event_date_window_conflict':
      config = {
        eventCategory: form.eventCategory,
        ...(form.minDate.trim() ? { minDate: form.minDate.trim() } : {}),
        ...(form.maxDate.trim() ? { maxDate: form.maxDate.trim() } : {}),
        requireSupportingEvidence: form.requireSupportingEvidence,
      };
      if (!config.minDate && !config.maxDate && !config.requireSupportingEvidence) {
        errors.minDate = 'Give a first or last day, or ask for evidence.';
      } else if (config.minDate && config.maxDate && config.minDate > config.maxDate) {
        errors.maxDate = 'The last day is before the first day.';
      }
      break;
    case 'keyword_cooccurrence_conflict':
      config = {
        ...(form.subjectKeyword.trim() ? { subjectKeyword: form.subjectKeyword.trim() } : {}),
        termA: text('termA', 'Type the first word.'),
        termB: text('termB', 'Type the opposite word.'),
      };
      break;
  }
  return { config, errors };
}

export function CustomRuleModal({
  open,
  onClose,
  investigationId,
  existing,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  investigationId: string;
  existing?: CustomAnalysisRuleRecord | null;
  onSaved: (rule: CustomAnalysisRuleRecord) => void;
}) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [kind, setKind] = useState<CustomRuleKind>('keyword_cooccurrence_conflict');
  const [severity, setSeverity] = useState<InconsistencySeverity>('medium');
  const [guidance, setGuidance] = useState('');
  const [form, setForm] = useState(EMPTY);
  const [errors, setErrors] = useState<FieldErrorMap>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const set = (change: Partial<typeof EMPTY>) => setForm((prev) => ({ ...prev, ...change }));

  useEffect(() => {
    if (!open) return;
    setName(existing?.name ?? '');
    setDescription(existing?.description ?? '');
    setKind(existing?.ruleKind ?? 'keyword_cooccurrence_conflict');
    setSeverity(existing?.severity ?? 'medium');
    setGuidance(existing?.falsePositiveGuidance ?? '');
    setForm({ ...EMPTY, ...existing?.config });
    setErrors({});
    setFormError(null);
  }, [open, existing?.id]);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const { config, errors: missing } = readConfig(kind, form);
    const parsed = createCustomRuleSchema.safeParse({
      name,
      // The sentence says what the rule does, so a description is only needed to add the why.
      description: description.trim() || describeRule(kind, config),
      ruleKind: kind,
      severity,
      enabled: existing?.enabled ?? true,
      config,
      falsePositiveGuidance: guidance,
    });
    if (!parsed.success || Object.keys(missing).length > 0) {
      return setErrors({ ...(parsed.success ? {} : extractZodFieldErrors(parsed)), ...missing });
    }
    setErrors({});
    setSaving(true);
    try {
      const { ruleKind: _fixed, enabled: _kept, ...changes } = parsed.data;
      const saved = existing
        ? await api.analysis.updateRule(investigationId, existing.id, changes)
        : await api.analysis.createRule(investigationId, parsed.data);
      notifyDone(existing ? 'Rule saved' : 'Rule added', 'It is used the next time you check for conflicts.');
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

  const textField = (
    key: 'matchAttribute' | 'compareAttribute' | 'requiredAttribute' | 'subjectKeyword' | 'termA' | 'termB',
    label: string,
    placeholder: string,
  ) => (
    <Field label={label} htmlFor={`rule-${key}`} error={errors[key]}>
      <Input
        id={`rule-${key}`}
        value={form[key]}
        placeholder={placeholder}
        invalid={Boolean(errors[key])}
        onChange={(e) => set({ [key]: e.target.value })}
      />
    </Field>
  );
  const kindOfRecord = (
    <Field label="Which records" htmlFor="rule-entity-type">
      <Select
        id="rule-entity-type"
        aria-label="Which records"
        value={form.entityType}
        options={[{ value: 'all', label: 'Any kind' }, ...ENTITY_TYPE_OPTIONS]}
        onChange={(val) => set({ entityType: val as typeof form.entityType })}
      />
    </Field>
  );

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={existing ? 'Edit rule' : 'Add a rule'}
      maxWidthClass="max-w-2xl"
      footer={
        <>
          <Button variant="ghost" size="sm" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form="rule-form" variant="primary" size="sm" loading={saving}>
            {existing ? 'Save changes' : 'Add rule'}
          </Button>
        </>
      }
    >
      <form id="rule-form" noValidate onSubmit={(e) => void save(e)} className="space-y-5">
        {formError && (
          <NoticeBanner tone="danger" role="alert">
            {formError}
          </NoticeBanner>
        )}
        <Field
          label="Look for"
          htmlFor="rule-kind"
          hint={existing ? 'This cannot be changed. Add another rule instead.' : undefined}
        >
          <Select
            id="rule-kind"
            aria-label="Look for"
            value={kind}
            options={labelOptions(RULE_KIND_LABELS)}
            disabled={Boolean(existing)}
            onChange={(val) => {
              setKind(val as CustomRuleKind);
              setErrors({});
            }}
          />
        </Field>

        <div className="space-y-4 rounded-md bg-sunk p-4">
          {kind === 'keyword_cooccurrence_conflict' && (
            <>
              <div className="grid gap-4 sm:grid-cols-2">
                {textField('termA', 'One text says', 'sealed')}
                {textField('termB', 'Another says', 'unsealed')}
              </div>
              {textField('subjectKeyword', 'Only if both mention (optional)', 'container')}
              <p className="text-xs text-soft">
                Evidence, events and notes are compared. Whole words count: "sealed" does not match
                "unsealed".
              </p>
            </>
          )}
          {kind === 'entity_attribute_conflict' && (
            <div className="grid gap-4 sm:grid-cols-3">
              {kindOfRecord}
              {textField('matchAttribute', 'Same', 'imo')}
              {textField('compareAttribute', 'But different', 'flag')}
            </div>
          )}
          {kind === 'entity_missing_attribute' && (
            <div className="grid gap-4 sm:grid-cols-2">
              {kindOfRecord}
              {textField('requiredAttribute', 'Must have', 'passport')}
            </div>
          )}
          {kind === 'event_date_window_conflict' && (
            <>
              <div className="grid gap-4 sm:grid-cols-3">
                <Field label="Which events" htmlFor="rule-event-kind">
                  <Select
                    id="rule-event-kind"
                    aria-label="Which events"
                    value={form.eventCategory}
                    options={[
                      { value: 'all', label: 'Any kind' },
                      ...EVENT_CATEGORIES.map((c) => ({ value: c, label: formatCategoryLabel(c) })),
                    ]}
                    onChange={(val) => set({ eventCategory: val as typeof form.eventCategory })}
                  />
                </Field>
                <Field label="First day" htmlFor="rule-min" error={errors.minDate}>
                  <DatePicker
                    id="rule-min"
                    aria-label="First day"
                    value={form.minDate}
                    onChange={(minDate) => set({ minDate })}
                  />
                </Field>
                <Field label="Last day" htmlFor="rule-max" error={errors.maxDate}>
                  <DatePicker
                    id="rule-max"
                    aria-label="Last day"
                    value={form.maxDate}
                    onChange={(maxDate) => set({ maxDate })}
                  />
                </Field>
              </div>
              <Checkbox
                checked={form.requireSupportingEvidence}
                onChange={(requireSupportingEvidence) => set({ requireSupportingEvidence })}
                label="Also find events with no evidence"
              />
            </>
          )}
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <div className="sm:col-span-2">
            <Field label="Name of the rule" htmlFor="rule-name" error={errors.name}>
              <Input
                id="rule-name"
                value={name}
                invalid={Boolean(errors.name)}
                onChange={(e) => setName(e.target.value)}
              />
            </Field>
          </div>
          <Field label="How serious" htmlFor="rule-severity">
            <Select
              id="rule-severity"
              aria-label="How serious"
              value={severity}
              options={labelOptions(SEVERITY_LABELS)}
              onChange={(val) => setSeverity(val as InconsistencySeverity)}
            />
          </Field>
        </div>
        <Field label="Why it matters (optional)" htmlFor="rule-desc" error={errors.description}>
          <Textarea
            id="rule-desc"
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </Field>
        <Field
          label="When it can be harmless (optional)"
          htmlFor="rule-guidance"
          hint="Shown beside every conflict this rule finds."
          error={errors.falsePositiveGuidance}
        >
          <Textarea
            id="rule-guidance"
            rows={2}
            value={guidance}
            onChange={(e) => setGuidance(e.target.value)}
          />
        </Field>
      </form>
    </Modal>
  );
}
