import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { GitBranch } from 'lucide-react';
import {
  ASSESSMENT_STATUSES,
  CONFIDENCE_LEVELS,
  createRelationshipSchema,
  formatCategoryLabel,
  RELATIONSHIP_DIRECTIONALITIES,
  RELATIONSHIP_TYPES,
  updateRelationshipSchema,
  type AssessmentStatus,
  type ConfidenceLevel,
  type EntitySummary,
  type RelationshipDirectionality,
  type RelationshipRecord,
  type RelationshipType,
  type SupportingEvidenceRef,
} from '@obscura/shared';
import {
  Button,
  Checkbox,
  Field,
  FormSection,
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
import { formatRelationshipLabel } from './graph-palette.js';

interface RelationshipFormModalProps {
  open: boolean;
  onClose: () => void;
  investigationId: string;
  nodes: EntitySummary[];
  availableEvidence: SupportingEvidenceRef[];
  defaultSourceId?: string;
  defaultTargetId?: string;
  existing?: RelationshipRecord | null;
  onSaved: (rel: RelationshipRecord) => void;
}

export function RelationshipFormModal({
  open,
  onClose,
  investigationId,
  nodes,
  availableEvidence,
  defaultSourceId,
  defaultTargetId,
  existing,
  onSaved,
}: RelationshipFormModalProps) {
  const pushToast = useToastStore((s) => s.push);

  const [sourceId, setSourceId] = useState('');
  const [targetId, setTargetId] = useState('');
  const [relType, setRelType] = useState<RelationshipType>('CONNECTED_TO');
  const [directionality, setDirectionality] = useState<RelationshipDirectionality>('directed');
  const [confidence, setConfidence] = useState<ConfidenceLevel>('unassessed');
  const [assessmentStatus, setAssessmentStatus] = useState<AssessmentStatus>('unverified');
  const [description, setDescription] = useState('');
  const [notes, setNotes] = useState('');
  const [evidenceIds, setEvidenceIds] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrorMap>({});

  const nodeOptions = useMemo<SelectOption[]>(
    () =>
      nodes.map((n) => ({
        value: n.id,
        label: `${n.name} (${formatCategoryLabel(n.entityType)})`,
      })),
    [nodes],
  );
  const relTypeOptions = useMemo<SelectOption[]>(
    () => RELATIONSHIP_TYPES.map((t) => ({ value: t, label: formatRelationshipLabel(t) })),
    [],
  );
  const dirOptions = useMemo<SelectOption[]>(
    () => RELATIONSHIP_DIRECTIONALITIES.map((d) => ({ value: d, label: formatCategoryLabel(d) })),
    [],
  );
  const confOptions = useMemo<SelectOption[]>(
    () => CONFIDENCE_LEVELS.map((c) => ({ value: c, label: formatCategoryLabel(c) })),
    [],
  );
  const statusOptions = useMemo<SelectOption[]>(
    () => ASSESSMENT_STATUSES.map((s) => ({ value: s, label: formatCategoryLabel(s) })),
    [],
  );

  useEffect(() => {
    if (!open) return;
    setFormError(null);
    setFieldErrors({});
    if (existing) {
      setSourceId(existing.sourceEntityId);
      setTargetId(existing.targetEntityId);
      setRelType(existing.relationshipType);
      setDirectionality(existing.directionality);
      setConfidence(existing.confidence);
      setAssessmentStatus(existing.assessmentStatus);
      setDescription(existing.description);
      setNotes(existing.notes);
      setEvidenceIds(existing.supportingEvidenceIds);
    } else {
      setSourceId(defaultSourceId ?? nodes[0]?.id ?? '');
      const fallbackTarget =
        defaultTargetId ?? nodes.find((n) => n.id !== (defaultSourceId ?? nodes[0]?.id))?.id ?? '';
      setTargetId(fallbackTarget);
      setRelType('CONNECTED_TO');
      setDirectionality('directed');
      setConfidence('unassessed');
      setAssessmentStatus('unverified');
      setDescription('');
      setNotes('');
      setEvidenceIds([]);
    }
  }, [open, existing, defaultSourceId, defaultTargetId, nodes]);

  const toggleEvidence = (id: string) => {
    setEvidenceIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const payload = existing
      ? {
          relationshipType: relType,
          directionality,
          confidence,
          assessmentStatus,
          description,
          notes,
          supportingEvidenceIds: evidenceIds,
        }
      : {
          sourceEntityId: sourceId,
          targetEntityId: targetId,
          relationshipType: relType,
          directionality,
          confidence,
          assessmentStatus,
          description,
          notes,
          supportingEvidenceIds: evidenceIds,
        };

    const parsed = existing
      ? updateRelationshipSchema.safeParse(payload)
      : createRelationshipSchema.safeParse(payload);

    if (!parsed.success) {
      setFieldErrors(extractZodFieldErrors(parsed));
      return;
    }

    setFieldErrors({});
    setSubmitting(true);
    try {
      const saved = existing
        ? await api.graph.updateRelationship(investigationId, existing.id, parsed.data)
        : await api.graph.createRelationship(investigationId, parsed.data as any);
      pushToast({
        tone: 'success',
        title: existing ? 'Relationship updated' : 'Relationship created',
        description: `${saved.sourceEntityName} → ${formatRelationshipLabel(saved.relationshipType)} → ${saved.targetEntityName}`,
      });
      onSaved(saved);
      onClose();
    } catch (err) {
      if (err instanceof ApiClientError) {
        const fields = extractApiFieldErrors(err);
        if (Object.keys(fields).length > 0) setFieldErrors(fields);
        else setFormError(err.message);
      } else {
        setFormError('Unable to save relationship.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      eyebrow={existing ? 'EDGE REVISION' : 'RELATIONSHIP ASSERTION'}
      icon={<GitBranch className="h-4.5 w-4.5" />}
      accent="crimson"
      title={existing ? 'Edit Relationship' : 'Create Typed Relationship'}
      subtitle="Attach supporting evidence to keep relationship assertions traceable and auditable."
      maxWidthClass="max-w-2xl"
      footerHint={<span>Evidence-backed edges render solid on canvas</span>}
      footer={
        <>
          <Button variant="ghost" size="sm" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button
            variant="primary"
            size="sm"
            type="submit"
            form="relationship-form"
            loading={submitting}
          >
            {existing ? 'Save Relationship' : 'Create Relationship'}
          </Button>
        </>
      }
    >
      <form id="relationship-form" noValidate onSubmit={handleSubmit} className="space-y-4">
        {formError && (
          <NoticeBanner tone="danger" role="alert">
            {formError}
          </NoticeBanner>
        )}

        <FormSection
          index="01"
          title="Connected Entities & Edge Type"
          description="Select source and target nodes and classify the nature and direction of their link."
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field
              label="Source Entity"
              htmlFor="rel-source"
              required
              error={fieldErrors.sourceEntityId}
            >
              <Select
                id="rel-source"
                aria-label="Source Entity"
                value={sourceId}
                options={nodeOptions}
                disabled={Boolean(existing)}
                invalid={Boolean(fieldErrors.sourceEntityId)}
                onChange={(val) => {
                  setSourceId(val);
                  setFieldErrors((p) => ({ ...p, sourceEntityId: '', targetEntityId: '' }));
                }}
              />
            </Field>

            <Field
              label="Target Entity"
              htmlFor="rel-target"
              required
              error={fieldErrors.targetEntityId}
            >
              <Select
                id="rel-target"
                aria-label="Target Entity"
                value={targetId}
                options={nodeOptions}
                disabled={Boolean(existing)}
                invalid={Boolean(fieldErrors.targetEntityId)}
                onChange={(val) => {
                  setTargetId(val);
                  setFieldErrors((p) => ({ ...p, targetEntityId: '' }));
                }}
              />
            </Field>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Relationship Type" htmlFor="rel-type">
              <Select
                id="rel-type"
                aria-label="Relationship Type"
                value={relType}
                options={relTypeOptions}
                onChange={(val) => setRelType(val as RelationshipType)}
              />
            </Field>

            <Field label="Directionality" htmlFor="rel-dir">
              <Select
                id="rel-dir"
                aria-label="Directionality"
                value={directionality}
                options={dirOptions}
                onChange={(val) => setDirectionality(val as RelationshipDirectionality)}
              />
            </Field>
          </div>
        </FormSection>

        <FormSection
          index="02"
          title="Analytical Standing & Context"
          description="Record verification state and caveats separating documented links from working hypotheses."
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Confidence" htmlFor="rel-conf">
              <Select
                id="rel-conf"
                aria-label="Confidence"
                value={confidence}
                options={confOptions}
                onChange={(val) => setConfidence(val as ConfidenceLevel)}
              />
            </Field>

            <Field label="Assessment Status" htmlFor="rel-status">
              <Select
                id="rel-status"
                aria-label="Assessment Status"
                value={assessmentStatus}
                options={statusOptions}
                onChange={(val) => setAssessmentStatus(val as AssessmentStatus)}
              />
            </Field>
          </div>

          <Field label="Relationship Description" htmlFor="rel-desc">
            <Textarea
              id="rel-desc"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Describe the observed link, basis, or timeframe…"
              rows={2}
            />
          </Field>

          <Field label="Analyst Notes" htmlFor="rel-notes">
            <Textarea
              id="rel-notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Caveats, alternative interpretations, or follow-up checks…"
              rows={2}
            />
          </Field>
        </FormSection>

        <FormSection
          index="03"
          title={`Supporting Evidence (${evidenceIds.length} linked)`}
          description="Cite source records that establish or contextualize this relationship."
        >
          {availableEvidence.length === 0 ? (
            <p className="text-xs text-[#7B8395]">
              No evidence items imported in this investigation yet.
            </p>
          ) : (
            <div className="obscura-menu-scroll max-h-36 overflow-y-auto space-y-1 rounded-[7px] border border-[#232936] bg-[#080A0F] p-2">
              {availableEvidence.map((ev) => {
                const checked = evidenceIds.includes(ev.id);
                return (
                  <div
                    key={ev.id}
                    className={`rounded-[5px] px-2 py-1.5 text-xs transition-colors ${
                      checked ? 'bg-[#1F2C43] text-[#F1F4FA]' : 'text-[#A8B0BF] hover:bg-[#171D2A]'
                    }`}
                  >
                    <Checkbox
                      checked={checked}
                      onChange={() => toggleEvidence(ev.id)}
                      className="w-full"
                      label={
                        <span className="flex items-center justify-between gap-2">
                          <span dir="auto" className="truncate">
                            {ev.title}
                          </span>
                          <span className="font-mono text-[10px] text-[#7D8596] shrink-0">
                            {formatCategoryLabel(ev.evidenceType)}
                          </span>
                        </span>
                      }
                    />
                  </div>
                );
              })}
            </div>
          )}
        </FormSection>
      </form>
    </Modal>
  );
}
