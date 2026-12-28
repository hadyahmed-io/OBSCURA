import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  createRelationshipSchema,
  updateRelationshipSchema,
  type AssessmentStatus,
  type ConfidenceLevel,
  type EntitySummary,
  type RelationshipDirectionality,
  type RelationshipRecord,
  type RelationshipType,
  type SupportingEvidenceRef,
} from '@obscura/shared';
import { Button, Field, Modal, NoticeBanner, Select, Textarea } from '@obscura/ui';
import { api, ApiClientError } from '../../api/client.js';
import {
  ASSESSMENT_LABELS,
  CONFIDENCE_LABELS,
  labelOptions,
  RELATION_LABELS,
} from '../../lib/labels.js';
import { errorText, notifyDone } from '../../lib/notify.js';
import {
  extractApiFieldErrors,
  extractZodFieldErrors,
  type FieldErrorMap,
} from '../../lib/validation.js';
import { EvidencePicker } from '../EvidencePicker.js';
import { ENTITY_VISUALS } from './graph-palette.js';

const DIRECTION_LABELS: Record<RelationshipDirectionality, string> = {
  directed: 'One way, first to second',
  bidirectional: 'Both ways',
  undirected: 'No direction',
};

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
}: {
  open: boolean;
  onClose: () => void;
  investigationId: string;
  nodes: EntitySummary[];
  availableEvidence: SupportingEvidenceRef[];
  defaultSourceId?: string;
  defaultTargetId?: string;
  existing?: RelationshipRecord | null;
  onSaved: (rel: RelationshipRecord) => void;
}) {
  const [sourceId, setSourceId] = useState('');
  const [targetId, setTargetId] = useState('');
  const [type, setType] = useState<RelationshipType>('CONNECTED_TO');
  const [direction, setDirection] = useState<RelationshipDirectionality>('directed');
  const [confidence, setConfidence] = useState<ConfidenceLevel>('unassessed');
  const [assessment, setAssessment] = useState<AssessmentStatus>('unverified');
  const [description, setDescription] = useState('');
  const [notes, setNotes] = useState('');
  const [evidenceIds, setEvidenceIds] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [errors, setErrors] = useState<FieldErrorMap>({});

  const nodeOptions = useMemo(
    () =>
      nodes.map((n) => ({
        value: n.id,
        label: n.name,
        hint: ENTITY_VISUALS[n.entityType]?.label,
      })),
    [nodes],
  );

  useEffect(() => {
    if (!open) return;
    setFormError(null);
    setErrors({});
    setSourceId(existing?.sourceEntityId ?? defaultSourceId ?? '');
    setTargetId(existing?.targetEntityId ?? defaultTargetId ?? '');
    setType(existing?.relationshipType ?? 'CONNECTED_TO');
    setDirection(existing?.directionality ?? 'directed');
    setConfidence(existing?.confidence ?? 'unassessed');
    setAssessment(existing?.assessmentStatus ?? 'unverified');
    setDescription(existing?.description ?? '');
    setNotes(existing?.notes ?? '');
    setEvidenceIds(existing?.supportingEvidenceIds ?? []);
    // Only when it opens: a refresh behind the form must not undo what is being typed.
  }, [open, existing?.id, defaultSourceId, defaultTargetId]);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!sourceId || !targetId) {
      return setErrors({
        ...(sourceId ? {} : { sourceEntityId: 'Choose who or what it starts from.' }),
        ...(targetId ? {} : { targetEntityId: 'Choose who or what it leads to.' }),
      });
    }
    const shared = {
      relationshipType: type,
      directionality: direction,
      confidence,
      assessmentStatus: assessment,
      description,
      notes,
      supportingEvidenceIds: evidenceIds,
    };
    const created = createRelationshipSchema.safeParse({
      ...shared,
      sourceEntityId: sourceId,
      targetEntityId: targetId,
    });
    if (!created.success) return setErrors(extractZodFieldErrors(created));

    setErrors({});
    setSaving(true);
    try {
      const saved = existing
        ? await api.graph.updateRelationship(
            investigationId,
            existing.id,
            updateRelationshipSchema.parse(shared),
          )
        : await api.graph.createRelationship(investigationId, created.data);
      notifyDone(
        existing ? 'Connection saved' : 'Connection added',
        `${saved.sourceEntityName} ${RELATION_LABELS[saved.relationshipType]} ${saved.targetEntityName}`,
      );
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
      title={existing ? 'Edit connection' : 'Add a connection'}
      maxWidthClass="max-w-2xl"
      footer={
        <>
          <Button variant="ghost" size="sm" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button
            variant="primary"
            size="sm"
            type="submit"
            form="relationship-form"
            loading={saving}
          >
            {existing ? 'Save changes' : 'Add connection'}
          </Button>
        </>
      }
    >
      <form id="relationship-form" noValidate onSubmit={(e) => void save(e)} className="space-y-5">
        {formError && (
          <NoticeBanner tone="danger" role="alert">
            {formError}
          </NoticeBanner>
        )}
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="From" htmlFor="rel-source" error={errors.sourceEntityId}>
            <Select
              id="rel-source"
              aria-label="From"
              searchable
              placeholder="Choose"
              value={sourceId}
              options={nodeOptions}
              disabled={Boolean(existing)}
              invalid={Boolean(errors.sourceEntityId)}
              onChange={setSourceId}
            />
          </Field>
          <Field label="Connection" htmlFor="rel-type">
            <Select
              id="rel-type"
              aria-label="Connection"
              value={type}
              options={labelOptions(RELATION_LABELS)}
              onChange={(val) => setType(val as RelationshipType)}
            />
          </Field>
          <Field label="To" htmlFor="rel-target" error={errors.targetEntityId}>
            <Select
              id="rel-target"
              aria-label="To"
              searchable
              placeholder="Choose"
              value={targetId}
              options={nodeOptions}
              disabled={Boolean(existing)}
              invalid={Boolean(errors.targetEntityId)}
              onChange={setTargetId}
            />
          </Field>
          <Field label="Direction" htmlFor="rel-dir">
            <Select
              id="rel-dir"
              aria-label="Direction"
              value={direction}
              options={labelOptions(DIRECTION_LABELS)}
              onChange={(val) => setDirection(val as RelationshipDirectionality)}
            />
          </Field>
          <Field label="How sure are you?" htmlFor="rel-conf">
            <Select
              id="rel-conf"
              aria-label="How sure are you?"
              value={confidence}
              options={labelOptions(CONFIDENCE_LABELS)}
              onChange={(val) => setConfidence(val as ConfidenceLevel)}
            />
          </Field>
          <Field label="Checked?" htmlFor="rel-status">
            <Select
              id="rel-status"
              aria-label="Checked?"
              value={assessment}
              options={labelOptions(ASSESSMENT_LABELS)}
              onChange={(val) => setAssessment(val as AssessmentStatus)}
            />
          </Field>
        </div>
        <Field
          label="Evidence that backs it"
          hint="Connections without evidence are drawn as a dashed line."
          error={errors.supportingEvidenceIds}
        >
          <EvidencePicker
            evidence={availableEvidence}
            selected={evidenceIds}
            onChange={setEvidenceIds}
          />
        </Field>
        <Field label="Description" htmlFor="rel-desc" error={errors.description}>
          <Textarea
            id="rel-desc"
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </Field>
        <Field label="Your notes" htmlFor="rel-notes" error={errors.notes}>
          <Textarea
            id="rel-notes"
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </Field>
      </form>
    </Modal>
  );
}
