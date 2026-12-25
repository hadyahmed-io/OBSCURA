import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { ShieldAlert } from 'lucide-react';
import {
  createCustomRuleSchema,
  CUSTOM_RULE_KINDS,
  ENTITY_TYPES,
  EVENT_CATEGORIES,
  formatCategoryLabel,
  INCONSISTENCY_SEVERITIES,
  type CustomAnalysisRuleRecord,
  type CustomRuleConfig,
  type CustomRuleKind,
  type EntityType,
  type EventCategory,
  type InconsistencySeverity,
} from '@obscura/shared';
import {
  Button,
  Checkbox,
  DatePicker,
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

interface CustomRuleModalProps {
  open: boolean;
  onClose: () => void;
  investigationId: string;
  existing?: CustomAnalysisRuleRecord | null;
  onSaved: (rule: CustomAnalysisRuleRecord) => void;
}

const RULE_KIND_LABELS: Record<CustomRuleKind, string> = {
  entity_attribute_conflict: 'Entity Attribute Conflict (Shared Key, Conflicting Field)',
  entity_missing_attribute: 'Required Entity Attribute Missing',
  event_date_window_conflict: 'Event Date Window / Missing Citation Gate',
  keyword_cooccurrence_conflict: 'Competing Claim Terms Across Sources',
};

export function CustomRuleModal({
  open,
  onClose,
  investigationId,
  existing,
  onSaved,
}: CustomRuleModalProps) {
  const pushToast = useToastStore((s) => s.push);

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [ruleKind, setRuleKind] = useState<CustomRuleKind>('keyword_cooccurrence_conflict');
  const [severity, setSeverity] = useState<InconsistencySeverity>('medium');
  const [falsePositiveGuidance, setFalsePositiveGuidance] = useState('');

  // Template config fields
  const [entityType, setEntityType] = useState<EntityType | 'all'>('all');
  const [matchAttribute, setMatchAttribute] = useState('');
  const [compareAttribute, setCompareAttribute] = useState('');
  const [requiredAttribute, setRequiredAttribute] = useState('');
  const [eventCategory, setEventCategory] = useState<EventCategory | 'all'>('all');
  const [minDate, setMinDate] = useState('');
  const [maxDate, setMaxDate] = useState('');
  const [requireSupportingEvidence, setRequireSupportingEvidence] = useState(false);
  const [subjectKeyword, setSubjectKeyword] = useState('');
  const [termA, setTermA] = useState('');
  const [termB, setTermB] = useState('');

  const [fieldErrors, setFieldErrors] = useState<FieldErrorMap>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const ruleKindOptions = useMemo<SelectOption[]>(
    () => CUSTOM_RULE_KINDS.map((k) => ({ value: k, label: RULE_KIND_LABELS[k] })),
    [],
  );

  const severityOptions = useMemo<SelectOption[]>(
    () => INCONSISTENCY_SEVERITIES.map((s) => ({ value: s, label: formatCategoryLabel(s) })),
    [],
  );

  const entityTypeOptions = useMemo<SelectOption[]>(
    () => [
      { value: 'all', label: 'All Entity Types' },
      ...ENTITY_TYPES.map((t) => ({ value: t, label: formatCategoryLabel(t) })),
    ],
    [],
  );

  const eventCategoryOptions = useMemo<SelectOption[]>(
    () => [
      { value: 'all', label: 'All Event Categories' },
      ...EVENT_CATEGORIES.map((c) => ({ value: c, label: formatCategoryLabel(c) })),
    ],
    [],
  );

  useEffect(() => {
    if (!open) return;
    setName(existing?.name ?? '');
    setDescription(existing?.description ?? '');
    setRuleKind(existing?.ruleKind ?? 'keyword_cooccurrence_conflict');
    setSeverity(existing?.severity ?? 'medium');
    setFalsePositiveGuidance(existing?.falsePositiveGuidance ?? '');

    const cfg = existing?.config ?? {};
    setEntityType((cfg.entityType as EntityType | 'all') ?? 'all');
    setMatchAttribute(cfg.matchAttribute ?? '');
    setCompareAttribute(cfg.compareAttribute ?? '');
    setRequiredAttribute(cfg.requiredAttribute ?? '');
    setEventCategory((cfg.eventCategory as EventCategory | 'all') ?? 'all');
    setMinDate(cfg.minDate ?? '');
    setMaxDate(cfg.maxDate ?? '');
    setRequireSupportingEvidence(Boolean(cfg.requireSupportingEvidence));
    setSubjectKeyword(cfg.subjectKeyword ?? '');
    setTermA(cfg.termA ?? '');
    setTermB(cfg.termB ?? '');

    setFieldErrors({});
    setFormError(null);
  }, [open, existing?.id]);

  const clearErr = (key: string) => {
    if (fieldErrors[key]) {
      setFieldErrors((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
    }
    if (formError) setFormError(null);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const config: CustomRuleConfig = {};
    const extraErrors: FieldErrorMap = {};

    if (ruleKind === 'entity_attribute_conflict') {
      config.entityType = entityType;
      config.matchAttribute = matchAttribute.trim();
      config.compareAttribute = compareAttribute.trim();
      if (!config.matchAttribute) {
        extraErrors.matchAttribute = 'Enter the shared identifier attribute key (e.g., imo or passport).';
      }
      if (!config.compareAttribute) {
        extraErrors.compareAttribute = 'Enter the attribute key to compare for conflicts (e.g., flag).';
      }
    } else if (ruleKind === 'entity_missing_attribute') {
      config.entityType = entityType;
      config.requiredAttribute = requiredAttribute.trim();
      if (!config.requiredAttribute) {
        extraErrors.requiredAttribute = 'Enter the required attribute key name.';
      }
    } else if (ruleKind === 'event_date_window_conflict') {
      config.eventCategory = eventCategory;
      if (minDate.trim()) config.minDate = minDate.trim();
      if (maxDate.trim()) config.maxDate = maxDate.trim();
      config.requireSupportingEvidence = requireSupportingEvidence;
      if (!config.minDate && !config.maxDate && !config.requireSupportingEvidence) {
        extraErrors.minDate = 'Specify at least one date bound or require supporting evidence.';
      }
    } else if (ruleKind === 'keyword_cooccurrence_conflict') {
      if (subjectKeyword.trim()) config.subjectKeyword = subjectKeyword.trim();
      config.termA = termA.trim();
      config.termB = termB.trim();
      if (!config.termA) extraErrors.termA = 'Enter the first competing claim term.';
      if (!config.termB) extraErrors.termB = 'Enter the opposing competing claim term.';
    }

    const parsed = createCustomRuleSchema.safeParse({
      name,
      description,
      ruleKind,
      severity,
      enabled: existing?.enabled ?? true,
      config,
      falsePositiveGuidance,
    });

    if (!parsed.success || Object.keys(extraErrors).length > 0) {
      const zodErrs = parsed.success ? {} : extractZodFieldErrors(parsed);
      setFieldErrors({ ...zodErrs, ...extraErrors });
      return;
    }

    setFieldErrors({});
    setSubmitting(true);
    try {
      const saved = existing
        ? await api.analysis.updateRule(investigationId, existing.id, {
            name: parsed.data.name,
            description: parsed.data.description,
            severity: parsed.data.severity,
            config: parsed.data.config,
            falsePositiveGuidance: parsed.data.falsePositiveGuidance,
          })
        : await api.analysis.createRule(investigationId, parsed.data);

      pushToast({
        tone: 'success',
        title: existing ? 'Custom rule updated' : 'Custom detection rule created',
        description: 'Run contradiction analysis to evaluate this rule against the investigation.',
      });
      onSaved(saved);
      onClose();
    } catch (err) {
      setFormError(
        err instanceof ApiClientError ? err.message : 'Unable to save custom detection rule.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      eyebrow={existing ? 'RULE CONFIGURATION' : 'DETERMINISTIC DETECTION RULE'}
      icon={<ShieldAlert className="h-4.5 w-4.5" />}
      accent="amber"
      title={existing ? 'Edit Custom Detection Rule' : 'Create Custom Detection Rule'}
      subtitle="Declarative, deterministic rules run safely without executing arbitrary code and produce reviewable signals."
      maxWidthClass="max-w-2xl"
      footerHint={<span>Deterministic rule · Zero arbitrary code execution</span>}
      footer={
        <>
          <Button variant="ghost" size="sm" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="custom-rule-form"
            variant="primary"
            size="sm"
            loading={submitting}
          >
            {existing ? 'Save Rule Changes' : 'Create Rule'}
          </Button>
        </>
      }
    >
      <form id="custom-rule-form" noValidate onSubmit={handleSubmit} className="space-y-4">
        {formError && (
          <NoticeBanner tone="danger" role="alert">
            {formError}
          </NoticeBanner>
        )}

        <FormSection
          index="01"
          title="Rule Definition"
          description="Name the discrepancy check, choose its severity, and select a deterministic template."
        >
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <Field label="Rule Name" htmlFor="rule-name" required error={fieldErrors.name}>
                <Input
                  id="rule-name"
                  value={name}
                  invalid={Boolean(fieldErrors.name)}
                  onChange={(e) => {
                    setName(e.target.value);
                    clearErr('name');
                  }}
                  placeholder="e.g., Conflicting Cargo Seal Claims"
                  autoFocus
                />
              </Field>
            </div>
            <Field label="Severity" htmlFor="rule-severity">
              <Select
                id="rule-severity"
                aria-label="Rule severity"
                value={severity}
                options={severityOptions}
                onChange={(val) => setSeverity(val as InconsistencySeverity)}
              />
            </Field>
          </div>

          <Field
            label="Rule Template"
            htmlFor="rule-kind"
            hint={existing ? 'Template type is fixed after creation.' : undefined}
          >
            <Select
              id="rule-kind"
              aria-label="Rule template kind"
              value={ruleKind}
              options={ruleKindOptions}
              disabled={Boolean(existing)}
              onChange={(val) => {
                setRuleKind(val as CustomRuleKind);
                setFieldErrors({});
              }}
            />
          </Field>

          <Field label="Description" htmlFor="rule-desc" required error={fieldErrors.description}>
            <Textarea
              id="rule-desc"
              rows={2}
              value={description}
              invalid={Boolean(fieldErrors.description)}
              onChange={(e) => {
                setDescription(e.target.value);
                clearErr('description');
              }}
              placeholder="Explain what inconsistency this rule checks for and why it matters to the case."
            />
          </Field>
        </FormSection>

        <FormSection
          index="02"
          title="Rule Parameters"
          description="Structured inputs evaluated deterministically across investigation records."
        >
          {ruleKind === 'entity_attribute_conflict' && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <Field label="Entity Type" htmlFor="cfg-ent-type">
                <Select
                  id="cfg-ent-type"
                  aria-label="Entity type scope"
                  value={entityType}
                  options={entityTypeOptions}
                  onChange={(val) => setEntityType(val as EntityType | 'all')}
                />
              </Field>
              <Field
                label="Match Attribute"
                htmlFor="cfg-match-attr"
                required
                error={fieldErrors.matchAttribute}
              >
                <Input
                  id="cfg-match-attr"
                  value={matchAttribute}
                  invalid={Boolean(fieldErrors.matchAttribute)}
                  onChange={(e) => {
                    setMatchAttribute(e.target.value);
                    clearErr('matchAttribute');
                  }}
                  placeholder="e.g., imo"
                />
              </Field>
              <Field
                label="Compare Attribute"
                htmlFor="cfg-cmp-attr"
                required
                error={fieldErrors.compareAttribute}
              >
                <Input
                  id="cfg-cmp-attr"
                  value={compareAttribute}
                  invalid={Boolean(fieldErrors.compareAttribute)}
                  onChange={(e) => {
                    setCompareAttribute(e.target.value);
                    clearErr('compareAttribute');
                  }}
                  placeholder="e.g., flag"
                />
              </Field>
            </div>
          )}

          {ruleKind === 'entity_missing_attribute' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label="Entity Type" htmlFor="cfg-miss-type">
                <Select
                  id="cfg-miss-type"
                  aria-label="Entity type scope"
                  value={entityType}
                  options={entityTypeOptions}
                  onChange={(val) => setEntityType(val as EntityType | 'all')}
                />
              </Field>
              <Field
                label="Required Attribute Key"
                htmlFor="cfg-req-attr"
                required
                error={fieldErrors.requiredAttribute}
              >
                <Input
                  id="cfg-req-attr"
                  value={requiredAttribute}
                  invalid={Boolean(fieldErrors.requiredAttribute)}
                  onChange={(e) => {
                    setRequiredAttribute(e.target.value);
                    clearErr('requiredAttribute');
                  }}
                  placeholder="e.g., passport or registration_id"
                />
              </Field>
            </div>
          )}

          {ruleKind === 'event_date_window_conflict' && (
            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <Field label="Event Category" htmlFor="cfg-evt-cat">
                  <Select
                    id="cfg-evt-cat"
                    aria-label="Event category scope"
                    value={eventCategory}
                    options={eventCategoryOptions}
                    onChange={(val) => setEventCategory(val as EventCategory | 'all')}
                  />
                </Field>
                <Field label="Min Date" htmlFor="cfg-min-date" error={fieldErrors.minDate}>
                  <DatePicker
                    id="cfg-min-date"
                    aria-label="Min Date"
                    value={minDate}
                    onChange={(val) => {
                      setMinDate(val);
                      clearErr('minDate');
                    }}
                    placeholder="2026-01-01"
                  />
                </Field>
                <Field label="Max Date" htmlFor="cfg-max-date">
                  <DatePicker
                    id="cfg-max-date"
                    aria-label="Max Date"
                    value={maxDate}
                    onChange={setMaxDate}
                    placeholder="2026-12-31"
                  />
                </Field>
              </div>
              <Checkbox
                checked={requireSupportingEvidence}
                onChange={(checked) => {
                  setRequireSupportingEvidence(checked);
                  clearErr('minDate');
                }}
                label={
                  <span className="text-xs text-[#C2C9D6]">
                    Also flag matching events that have zero linked supporting evidence
                  </span>
                }
              />
            </div>
          )}

          {ruleKind === 'keyword_cooccurrence_conflict' && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <Field
                label="Subject Keyword (optional)"
                htmlFor="cfg-subject"
                hint="Limits matches to records mentioning this subject"
              >
                <Input
                  id="cfg-subject"
                  value={subjectKeyword}
                  onChange={(e) => setSubjectKeyword(e.target.value)}
                  placeholder="e.g., meridian"
                />
              </Field>
              <Field label="Claim Term A" htmlFor="cfg-term-a" required error={fieldErrors.termA}>
                <Input
                  id="cfg-term-a"
                  value={termA}
                  invalid={Boolean(fieldErrors.termA)}
                  onChange={(e) => {
                    setTermA(e.target.value);
                    clearErr('termA');
                  }}
                  placeholder="e.g., sealed"
                />
              </Field>
              <Field label="Opposing Term B" htmlFor="cfg-term-b" required error={fieldErrors.termB}>
                <Input
                  id="cfg-term-b"
                  value={termB}
                  invalid={Boolean(fieldErrors.termB)}
                  onChange={(e) => {
                    setTermB(e.target.value);
                    clearErr('termB');
                  }}
                  placeholder="e.g., unsealed"
                />
              </Field>
            </div>
          )}
        </FormSection>

        <FormSection
          index="03"
          title="False-Positive Considerations"
          description="Document benign scenarios so reviewers evaluate automated signals critically."
        >
          <Field label="Guidance for Reviewers" htmlFor="rule-fp">
            <Textarea
              id="rule-fp"
              rows={2}
              value={falsePositiveGuidance}
              onChange={(e) => setFalsePositiveGuidance(e.target.value)}
              placeholder="e.g., Seals may be broken legitimately during documented customs inspections."
            />
          </Field>
        </FormSection>
      </form>
    </Modal>
  );
}
