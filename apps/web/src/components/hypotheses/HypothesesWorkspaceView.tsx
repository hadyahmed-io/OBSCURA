import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Edit3,
  FileSearch,
  HelpCircle,
  History,
  Info,
  Layers,
  Link2,
  Plus,
  Scale,
  Search,
  Trash2,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import {
  buildHypothesisComparisonMatrix,
  evaluateHypothesisStructure,
} from '@obscura/core';
import {
  EPISTEMIC_LABELS,
  formatCategoryLabel,
  HYPOTHESIS_EVIDENCE_STANCES,
  HYPOTHESIS_STATUSES,
  type EpistemicLabel,
  type HypothesisEvidenceStance,
  type HypothesisRecord,
  type HypothesisStatus,
  type InvestigationHypothesesPayload,
} from '@obscura/shared';
import {
  Badge,
  Button,
  ConfirmDialog,
  EmptyState,
  EpistemicBadge,
  Input,
  Panel,
  Select,
  Textarea,
  type SelectOption,
} from '@obscura/ui';
import { api, ApiClientError } from '../../api/client.js';
import { formatRelativeTime, formatUtcTimestamp } from '../../lib/presenters.js';
import { useToastStore } from '../../stores/ui-store.js';
import { useUndoStore } from '../../stores/undo-store.js';
import { HypothesisComparisonMatrixView } from './HypothesisComparisonMatrixView.js';
import { HypothesisFormModal } from './HypothesisFormModal.js';

interface HypothesesWorkspaceViewProps {
  investigationId: string;
  onHypothesesMutated?: () => void;
}

type HypothesisSubTab = 'board' | 'matrix';

function hypothesisStatusTone(
  status: HypothesisStatus,
): 'success' | 'danger' | 'warning' | 'info' | 'neutral' {
  switch (status) {
    case 'supported':
      return 'success';
    case 'challenged':
      return 'danger';
    case 'under_review':
      return 'warning';
    case 'proposed':
      return 'info';
    case 'archived':
      return 'neutral';
  }
}

function stanceTone(stance: HypothesisEvidenceStance): 'success' | 'danger' | 'info' {
  if (stance === 'supports') return 'success';
  if (stance === 'contradicts') return 'danger';
  return 'info';
}

export function HypothesesWorkspaceView({
  investigationId,
  onHypothesesMutated,
}: HypothesesWorkspaceViewProps) {
  const pushToast = useToastStore((s) => s.push);
  const pushUndo = useUndoStore((s) => s.push);

  const [payload, setPayload] = useState<InvestigationHypothesesPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [subTab, setSubTab] = useState<HypothesisSubTab>('board');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [epistemicFilter, setEpistemicFilter] = useState('all');

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingHyp, setEditingHyp] = useState<HypothesisRecord | null>(null);
  const [deletingHyp, setDeletingHyp] = useState<HypothesisRecord | null>(null);
  const [busyDelete, setBusyDelete] = useState(false);

  // Evidence linkage draft
  const [linkEvId, setLinkEvId] = useState('');
  const [linkStance, setLinkStance] = useState<HypothesisEvidenceStance>('supports');
  const [linkNotes, setLinkNotes] = useState('');
  const [savingLink, setSavingLink] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.hypotheses.getInvestigation(investigationId);
      setPayload(res);
      setSelectedId((prev) => {
        if (prev && res.hypotheses.some((h) => h.id === prev)) return prev;
        return res.hypotheses[0]?.id ?? null;
      });
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : 'Unable to load investigation hypotheses.',
      );
    } finally {
      setLoading(false);
    }
  }, [investigationId]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const onMutated = () => void load();
    window.addEventListener('obscura:data-mutated', onMutated);
    return () => window.removeEventListener('obscura:data-mutated', onMutated);
  }, [load]);

  const statusOptions = useMemo<SelectOption[]>(
    () => [
      { value: 'all', label: 'All Statuses' },
      ...HYPOTHESIS_STATUSES.map((s) => ({ value: s, label: formatCategoryLabel(s) })),
    ],
    [],
  );

  const epistemicOptions = useMemo<SelectOption[]>(
    () => [
      { value: 'all', label: 'All Epistemic Categories' },
      ...EPISTEMIC_LABELS.map((e) => ({ value: e, label: formatCategoryLabel(e) })),
    ],
    [],
  );

  const stanceOptions = useMemo<SelectOption[]>(
    () =>
      HYPOTHESIS_EVIDENCE_STANCES.map((s) => ({
        value: s,
        label:
          s === 'supports'
            ? 'Supports Hypothesis'
            : s === 'contradicts'
              ? 'Contradicts Hypothesis'
              : 'Contextual / Neutral',
      })),
    [],
  );

  const filteredHypotheses = useMemo(() => {
    if (!payload) return [];
    const needle = searchQuery.trim().toLowerCase();
    return payload.hypotheses.filter((h) => {
      if (statusFilter !== 'all' && h.status !== statusFilter) return false;
      if (epistemicFilter !== 'all' && h.epistemicCategory !== epistemicFilter) return false;
      if (needle) {
        const hay = [
          h.title,
          h.description,
          h.investigatorAssessment,
          ...h.assumptions,
          ...h.unresolvedQuestions,
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(needle)) return false;
      }
      return true;
    });
  }, [payload, statusFilter, epistemicFilter, searchQuery]);

  const selectedHyp = useMemo(() => {
    if (!payload || !selectedId) return null;
    return payload.hypotheses.find((h) => h.id === selectedId) ?? null;
  }, [payload, selectedId]);

  const activeCaseCount = useMemo(
    () => (payload?.hypotheses ?? []).filter((h) => h.status !== 'archived').length,
    [payload?.hypotheses],
  );

  const selectedDiagnostic = useMemo(() => {
    if (!selectedHyp) return null;
    return evaluateHypothesisStructure(selectedHyp, activeCaseCount);
  }, [selectedHyp, activeCaseCount]);

  const matrixSummary = useMemo(() => {
    if (!payload) return null;
    return buildHypothesisComparisonMatrix(payload.hypotheses, payload.availableEvidence).summary;
  }, [payload]);

  const evidencePickerOptions = useMemo<SelectOption[]>(() => {
    const items = payload?.availableEvidence ?? [];
    return [
      {
        value: '',
        label: items.length ? 'Select case evidence to evaluate…' : 'No evidence imported yet',
      },
      ...items.map((ev) => {
        const linked = selectedHyp?.evidenceLinks.find((l) => l.evidenceId === ev.id);
        return {
          value: ev.id,
          label: `${ev.title} (${formatCategoryLabel(ev.evidenceType)})${
            linked ? ` · [${linked.stance}]` : ''
          }`,
        };
      }),
    ];
  }, [payload?.availableEvidence, selectedHyp]);

  const handleLinkEvidence = async () => {
    if (!selectedHyp || !linkEvId) return;
    const prevLink = selectedHyp.evidenceLinks.find((l) => l.evidenceId === linkEvId) ?? null;
    const targetEvId = linkEvId;
    const nextStance = linkStance;
    const nextNotes = linkNotes.trim();
    const targetTitle =
      payload?.availableEvidence.find((e) => e.id === targetEvId)?.title ?? 'evidence';

    setSavingLink(true);
    try {
      await api.hypotheses.linkEvidence(investigationId, selectedHyp.id, {
        evidenceId: targetEvId,
        stance: nextStance,
        notes: nextNotes,
      });

      pushUndo({
        label: prevLink
          ? `Update evidence "${targetTitle}" on "${selectedHyp.title}"`
          : `Link evidence "${targetTitle}" (${nextStance})`,
        undo: async () => {
          if (prevLink) {
            await api.hypotheses.linkEvidence(investigationId, selectedHyp.id, {
              evidenceId: targetEvId,
              stance: prevLink.stance,
              notes: prevLink.notes,
            });
          } else {
            await api.hypotheses.unlinkEvidence(investigationId, selectedHyp.id, targetEvId);
          }
        },
        redo: async () => {
          await api.hypotheses.linkEvidence(investigationId, selectedHyp.id, {
            evidenceId: targetEvId,
            stance: nextStance,
            notes: nextNotes,
          });
        },
      });

      setLinkEvId('');
      setLinkNotes('');
      await load();
      onHypothesesMutated?.();
      pushToast({
        tone: 'success',
        title: prevLink ? 'Evidence stance updated' : 'Evidence linked to hypothesis',
      });
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'Failed to link evidence',
        description: err instanceof ApiClientError ? err.message : 'Request failed.',
      });
    } finally {
      setSavingLink(false);
    }
  };

  const handleUnlinkEvidence = async (evidenceId: string) => {
    if (!selectedHyp) return;
    const prevLink = selectedHyp.evidenceLinks.find((l) => l.evidenceId === evidenceId);
    if (!prevLink) return;

    try {
      await api.hypotheses.unlinkEvidence(investigationId, selectedHyp.id, evidenceId);
      pushUndo({
        label: `Unlink "${prevLink.title}" from "${selectedHyp.title}"`,
        undo: async () => {
          await api.hypotheses.linkEvidence(investigationId, selectedHyp.id, {
            evidenceId: prevLink.evidenceId,
            stance: prevLink.stance,
            notes: prevLink.notes,
          });
        },
        redo: async () => {
          await api.hypotheses.unlinkEvidence(investigationId, selectedHyp.id, prevLink.evidenceId);
        },
      });
      await load();
      onHypothesesMutated?.();
      pushToast({ tone: 'info', title: 'Evidence unlinked' });
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'Unable to unlink evidence',
        description: err instanceof ApiClientError ? err.message : 'Request failed.',
      });
    }
  };

  const handleDelete = async () => {
    if (!deletingHyp) return;
    setBusyDelete(true);
    try {
      await api.hypotheses.remove(investigationId, deletingHyp.id);
      if (selectedId === deletingHyp.id) setSelectedId(null);
      setDeletingHyp(null);
      await load();
      onHypothesesMutated?.();
      pushToast({ tone: 'warning', title: 'Hypothesis deleted' });
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'Deletion failed',
        description: err instanceof ApiClientError ? err.message : 'Unable to delete hypothesis.',
      });
    } finally {
      setBusyDelete(false);
    }
  };

  if (loading && !payload) {
    return (
      <Panel>
        <p className="text-xs text-[#738096]">Loading hypothesis workspace…</p>
      </Panel>
    );
  }

  if (error || !payload) {
    return (
      <Panel>
        <p className="text-xs text-[#F39AA2]">{error ?? 'Hypothesis workspace unavailable.'}</p>
      </Panel>
    );
  }

  const totalOpenQuestions = payload.hypotheses.reduce(
    (sum, h) => sum + h.unresolvedQuestions.length,
    0,
  );

  return (
    <div className="space-y-4">
      {/* Unified Telemetry Rail */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 divide-y sm:divide-y-0 sm:divide-x divide-[#1E2635] rounded-[8px] border border-[#232C3D] bg-[#131821] overflow-hidden">
        {[
          { label: 'Total Hypotheses', val: payload.hypotheses.length, cls: 'text-[#F1F3F6]' },
          {
            label: 'Under Review',
            val: payload.hypotheses.filter((h) => h.status === 'under_review').length,
            cls: 'text-[#F0C479]',
          },
          {
            label: 'Supported',
            val: payload.hypotheses.filter((h) => h.status === 'supported').length,
            cls: 'text-[#6FD6B2]',
          },
          {
            label: 'Challenged',
            val: payload.hypotheses.filter((h) => h.status === 'challenged').length,
            cls: 'text-[#F3969E]',
          },
          {
            label: 'Diagnostic Evidence',
            val: matrixSummary?.diagnosticEvidenceCount ?? 0,
            cls: 'text-[#9EC1FA]',
          },
          { label: 'Open Questions', val: totalOpenQuestions, cls: 'text-[#C3B8FC]' },
        ].map((cell) => (
          <div key={cell.label} className="px-3.5 py-2.5">
            <p className="text-[11px] text-[#8492A8]">{cell.label}</p>
            <p className={`mt-0.5 font-mono text-[19px] font-semibold tabular-nums ${cell.cls}`}>
              {cell.val}
            </p>
          </div>
        ))}
      </div>

      {/* Controls & Sub-View Toolbar */}
      <Panel>
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setSubTab('board')}
                className={`inline-flex items-center gap-1.5 rounded-[5px] px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                  subTab === 'board'
                    ? 'bg-[#172234] text-[#E6EAF0] border border-[#2C3B55]'
                    : 'text-[#8B97AB] hover:text-[#DCE2EC] border border-transparent'
                }`}
              >
                <Layers className="h-3.5 w-3.5" />
                <span>Hypothesis Board ({payload.hypotheses.length})</span>
              </button>
              <button
                type="button"
                onClick={() => setSubTab('matrix')}
                className={`inline-flex items-center gap-1.5 rounded-[5px] px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                  subTab === 'matrix'
                    ? 'bg-[#172234] text-[#E6EAF0] border border-[#2C3B55]'
                    : 'text-[#8B97AB] hover:text-[#DCE2EC] border border-transparent'
                }`}
              >
                <Scale className="h-3.5 w-3.5" />
                <span>Competing Matrix (ACH)</span>
              </button>
            </div>

            <Button
              variant="primary"
              size="sm"
              leftIcon={<Plus className="h-3.5 w-3.5" />}
              onClick={() => {
                setEditingHyp(null);
                setModalOpen(true);
              }}
            >
              New Hypothesis
            </Button>
          </div>

          {subTab === 'board' && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <div className="relative">
                <Search className="h-3.5 w-3.5 text-[#667387] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <Input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Filter hypotheses, assumptions, or questions…"
                  className="pl-8"
                />
              </div>
              <Select
                aria-label="Filter hypotheses by status"
                value={statusFilter}
                options={statusOptions}
                onChange={setStatusFilter}
              />
              <Select
                aria-label="Filter hypotheses by epistemic classification"
                value={epistemicFilter}
                options={epistemicOptions}
                onChange={setEpistemicFilter}
              />
            </div>
          )}
        </div>
      </Panel>

      {/* SUB-TAB 1: HYPOTHESIS BOARD & INSPECTOR */}
      {subTab === 'board' && (
        <>
          {filteredHypotheses.length === 0 ? (
            <Panel>
              <EmptyState
                compact
                icon={<Scale className="h-5 w-5" />}
                title={
                  payload.hypotheses.length === 0
                    ? 'No investigative hypotheses recorded'
                    : 'No hypotheses match current filters'
                }
                description={
                  payload.hypotheses.length === 0
                    ? 'Formulate competing hypotheses, declare explicit assumptions, and map supporting vs. contradicting evidence without fabricated probability scores.'
                    : 'Clear search or status filters to view all hypotheses.'
                }
                action={
                  payload.hypotheses.length === 0 ? (
                    <Button
                      variant="primary"
                      size="sm"
                      leftIcon={<Plus className="h-3.5 w-3.5" />}
                      onClick={() => {
                        setEditingHyp(null);
                        setModalOpen(true);
                      }}
                    >
                      Formulate First Hypothesis
                    </Button>
                  ) : undefined
                }
              />
            </Panel>
          ) : (
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
              {/* Left Column: Hypothesis Cards */}
              <div className="xl:col-span-5 space-y-2.5">
                {filteredHypotheses.map((h) => {
                  const diag = evaluateHypothesisStructure(h, activeCaseCount);
                  const isSelected = selectedHyp?.id === h.id;
                  return (
                    <button
                      key={h.id}
                      type="button"
                      onClick={() => setSelectedId(h.id)}
                      className={`w-full text-left rounded-[8px] border p-3.5 transition-colors cursor-pointer ${
                        isSelected
                          ? 'border-[#6C9BF2] bg-[#162033]'
                          : 'border-[#232C3D] bg-[#131821] hover:border-[#34435D] hover:bg-[#171E2B]'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge tone={hypothesisStatusTone(h.status)} dot>
                            {formatCategoryLabel(h.status)}
                          </Badge>
                          <EpistemicBadge category={h.epistemicCategory} compact />
                        </div>
                        <span className="font-mono text-[10.5px] text-[#7F8CA2]">
                          v{Math.max(1, h.revisionHistory.length)} · {formatRelativeTime(h.updatedAt)}
                        </span>
                      </div>

                      <p dir="auto" className="mt-2 text-[13px] font-semibold text-[#F1F3F6] leading-snug">
                        {h.title}
                      </p>

                      {h.description && (
                        <p dir="auto" className="mt-1 text-xs text-[#98A6BB] line-clamp-2">
                          {h.description}
                        </p>
                      )}

                      <div className="mt-2.5 flex flex-wrap items-center gap-3 font-mono text-[10.5px]">
                        <span className="text-[#6FD6B2]">+{diag.supportingCount} supports</span>
                        <span className="text-[#F3969E]">-{diag.contradictingCount} contradicts</span>
                        <span className="text-[#94A1B6]">{diag.assumptionCount} assumptions</span>
                        <span className="text-[#C3B8FC]">{diag.unresolvedQuestionCount} open Qs</span>
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Right Column: Structured Hypothesis Inspector */}
              {selectedHyp && selectedDiagnostic && (
                <div className="xl:col-span-7 space-y-4">
                  <Panel
                    variant="elevated"
                    title={selectedHyp.title}
                    subtitle={`Epistemic standing: ${formatCategoryLabel(selectedHyp.epistemicCategory)} · ${selectedDiagnostic.balanceLabel}`}
                    actions={
                      <div className="flex items-center gap-1">
                        <Button
                          variant="ghost"
                          size="xs"
                          aria-label="Edit hypothesis"
                          onClick={() => {
                            setEditingHyp(selectedHyp);
                            setModalOpen(true);
                          }}
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="xs"
                          aria-label="Delete hypothesis"
                          onClick={() => setDeletingHyp(selectedHyp)}
                        >
                          <Trash2 className="h-3.5 w-3.5 text-[#F3969E]" />
                        </Button>
                      </div>
                    }
                  >
                    <div className="space-y-4 text-xs">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge tone={hypothesisStatusTone(selectedHyp.status)} dot>
                          {formatCategoryLabel(selectedHyp.status)}
                        </Badge>
                        <EpistemicBadge category={selectedHyp.epistemicCategory} />
                        <Badge tone="neutral" mono>
                          REV v{Math.max(1, selectedHyp.revisionHistory.length)}
                        </Badge>
                      </div>

                      {/* Deterministic Epistemic Hygiene Checks */}
                      {selectedDiagnostic.warnings.length > 0 && (
                        <div className="space-y-1.5">
                          {selectedDiagnostic.warnings.map((w) => (
                            <div
                              key={w.code}
                              className={`rounded-[5px] border px-3 py-2 flex items-start gap-2 text-[11px] ${
                                w.severity === 'warning'
                                  ? 'border-[#D99B43]/40 bg-[#D99B43]/[0.07] text-[#E6C78E]'
                                  : 'border-[#243149] bg-[#101725] text-[#A4B4CD]'
                              }`}
                            >
                              {w.severity === 'warning' ? (
                                <AlertTriangle className="h-3.5 w-3.5 text-[#E8BC76] shrink-0 mt-0.5" />
                              ) : (
                                <Info className="h-3.5 w-3.5 text-[#5B8DEF] shrink-0 mt-0.5" />
                              )}
                              <span>{w.message}</span>
                            </div>
                          ))}
                        </div>
                      )}

                      {selectedHyp.description && (
                        <div>
                          <p className="font-mono text-[10px] uppercase tracking-wider text-[#647084] mb-1">
                            Proposition &amp; Narrative
                          </p>
                          <p className="leading-relaxed text-[#D0D8E5] whitespace-pre-wrap">
                            {selectedHyp.description}
                          </p>
                        </div>
                      )}

                      {/* Assumptions & Unresolved Questions */}
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        <div className="rounded-[5px] border border-[#1E2532] bg-[#0B0E13] p-3">
                          <p className="font-mono text-[10px] uppercase tracking-wider text-[#E8BC76] mb-1.5">
                            Explicit Assumptions ({selectedHyp.assumptions.length})
                          </p>
                          {selectedHyp.assumptions.length === 0 ? (
                            <p className="text-[11px] text-[#6B778C]">None declared.</p>
                          ) : (
                            <ul className="space-y-1 text-[11.5px] text-[#C6D0DF] list-disc list-inside">
                              {selectedHyp.assumptions.map((a, idx) => (
                                <li key={idx}>{a}</li>
                              ))}
                            </ul>
                          )}
                        </div>

                        <div className="rounded-[5px] border border-[#1E2532] bg-[#0B0E13] p-3">
                          <p className="font-mono text-[10px] uppercase tracking-wider text-[#B3A8FA] mb-1.5 flex items-center gap-1">
                            <HelpCircle className="h-3 w-3" />
                            <span>Unresolved Questions ({selectedHyp.unresolvedQuestions.length})</span>
                          </p>
                          {selectedHyp.unresolvedQuestions.length === 0 ? (
                            <p className="text-[11px] text-[#6B778C]">None open.</p>
                          ) : (
                            <ul className="space-y-1 text-[11.5px] text-[#C6D0DF] list-disc list-inside">
                              {selectedHyp.unresolvedQuestions.map((q, idx) => (
                                <li key={idx}>{q}</li>
                              ))}
                            </ul>
                          )}
                        </div>
                      </div>

                      {selectedHyp.investigatorAssessment && (
                        <div>
                          <p className="font-mono text-[10px] uppercase tracking-wider text-[#647084] mb-1">
                            Investigator Assessment
                          </p>
                          <p className="rounded-[5px] border border-[#1E2532] bg-[#0B0E13] p-3 leading-relaxed text-[#C6D0DF] whitespace-pre-wrap">
                            {selectedHyp.investigatorAssessment}
                          </p>
                        </div>
                      )}

                      {/* Evidence Mapping (Supporting / Contradicting / Contextual) */}
                      <div className="border-t border-[#1A202C] pt-3 space-y-3">
                        <div className="flex items-center justify-between gap-2">
                          <p className="font-mono text-[10px] uppercase tracking-wider text-[#647084]">
                            Linked Evidence Evaluation ({selectedHyp.evidenceLinks.length})
                          </p>
                          <span className="font-mono text-[10.5px] text-[#7D8BA1]">
                            <span className="text-[#6ECBA0]">
                              +{selectedDiagnostic.supportingCount}
                            </span>{' '}
                            /{' '}
                            <span className="text-[#EF8B94]">
                              -{selectedDiagnostic.contradictingCount}
                            </span>{' '}
                            / {selectedDiagnostic.contextualCount} ctx
                          </span>
                        </div>

                        {selectedHyp.evidenceLinks.length === 0 ? (
                          <p className="text-[11px] text-[#6B778C]">
                            No evidence linked yet. Evaluate case evidence as supporting,
                            contradicting, or contextual below.
                          </p>
                        ) : (
                          <div className="space-y-2">
                            {selectedHyp.evidenceLinks.map((link) => (
                              <div
                                key={link.evidenceId}
                                className="rounded-[5px] border border-[#1E2532] bg-[#0B0E13] p-2.5 flex items-start justify-between gap-2"
                              >
                                <div className="min-w-0 space-y-1">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    {link.stance === 'supports' ? (
                                      <CheckCircle2 className="h-3.5 w-3.5 text-[#6ECBA0] shrink-0" />
                                    ) : link.stance === 'contradicts' ? (
                                      <XCircle className="h-3.5 w-3.5 text-[#EF8B94] shrink-0" />
                                    ) : (
                                      <FileSearch className="h-3.5 w-3.5 text-[#8CB2F8] shrink-0" />
                                    )}
                                    <Badge tone={stanceTone(link.stance)} mono>
                                      {link.stance}
                                    </Badge>
                                    <span className="font-medium text-[#E6EAF0]">{link.title}</span>
                                    <Badge tone="neutral" mono>
                                      {formatCategoryLabel(link.evidenceType)}
                                    </Badge>
                                  </div>
                                  {link.notes && (
                                    <p className="text-[11px] text-[#9AA7BC] pl-5">{link.notes}</p>
                                  )}
                                </div>
                                <button
                                  type="button"
                                  aria-label={`Unlink ${link.title}`}
                                  onClick={() => void handleUnlinkEvidence(link.evidenceId)}
                                  className="rounded p-1 text-[#738096] hover:text-[#EF8B94] cursor-pointer shrink-0"
                                >
                                  <X className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            ))}
                          </div>
                        )}

                        {/* Link / Update Evidence Stance Controls */}
                        <div className="rounded-[5px] border border-[#1E2532] bg-[#0B0E13] p-3 space-y-2.5">
                          <p className="font-mono text-[10px] uppercase tracking-wider text-[#7D8BA1] flex items-center gap-1.5">
                            <Link2 className="h-3 w-3" />
                            <span>Evaluate Evidence Against Hypothesis</span>
                          </p>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <Select
                              aria-label="Evidence record to link"
                              value={linkEvId}
                              options={evidencePickerOptions}
                              onChange={setLinkEvId}
                            />
                            <Select
                              aria-label="Evidence stance"
                              value={linkStance}
                              options={stanceOptions}
                              onChange={(val) => setLinkStance(val as HypothesisEvidenceStance)}
                            />
                          </div>
                          <Textarea
                            aria-label="Evidence evaluation rationale"
                            rows={2}
                            value={linkNotes}
                            onChange={(e) => setLinkNotes(e.target.value)}
                            placeholder="Explain how this evidence supports, contradicts, or contextualizes the hypothesis…"
                          />
                          <div className="flex justify-end">
                            <Button
                              variant="secondary"
                              size="xs"
                              disabled={!linkEvId}
                              loading={savingLink}
                              onClick={() => void handleLinkEvidence()}
                            >
                              Save Evidence Evaluation
                            </Button>
                          </div>
                        </div>
                      </div>

                      {/* Linked Entities & Events */}
                      {(selectedHyp.relatedEntities.length > 0 ||
                        selectedHyp.relatedEvents.length > 0) && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 border-t border-[#1A202C] pt-3">
                          <div>
                            <p className="font-mono text-[10px] uppercase text-[#647084] mb-1.5 flex items-center gap-1">
                              <Users className="h-3 w-3" />
                              <span>Related Entities ({selectedHyp.relatedEntities.length})</span>
                            </p>
                            <div className="flex flex-wrap gap-1.5">
                              {selectedHyp.relatedEntities.map((ent) => (
                                <Link
                                  key={ent.id}
                                  to={`/graph?investigationId=${investigationId}&focus=${ent.id}`}
                                  className="rounded-[4px] border border-[#243045] bg-[#0B0E13] px-2 py-0.5 text-[11px] text-[#C7D2E2] hover:border-[#8B7CF6]"
                                >
                                  {ent.name}
                                </Link>
                              ))}
                            </div>
                          </div>
                          <div>
                            <p className="font-mono text-[10px] uppercase text-[#647084] mb-1.5 flex items-center gap-1">
                              <Clock className="h-3 w-3" />
                              <span>Related Events ({selectedHyp.relatedEvents.length})</span>
                            </p>
                            <div className="flex flex-wrap gap-1.5">
                              {selectedHyp.relatedEvents.map((evt) => (
                                <Link
                                  key={evt.id}
                                  to={`/timeline?investigationId=${investigationId}`}
                                  className="rounded-[4px] border border-[#243045] bg-[#0B0E13] px-2 py-0.5 text-[11px] text-[#C7D2E2] hover:border-[#5B8DEF]"
                                >
                                  {evt.title}
                                </Link>
                              ))}
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  </Panel>

                  {/* Revision History Panel */}
                  <Panel
                    title={`Revision History (${selectedHyp.revisionHistory.length})`}
                    subtitle="Append-only record of structural hypothesis edits and evidence re-evaluations."
                    noPadding
                  >
                    {selectedHyp.revisionHistory.length === 0 ? (
                      <p className="p-4 text-xs text-[#6B778C]">No revisions recorded.</p>
                    ) : (
                      <div className="divide-y divide-[#181F2C]">
                        {[...selectedHyp.revisionHistory].reverse().map((rev) => (
                          <div key={rev.version} className="px-4 py-2.5 text-xs">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-2">
                                <History className="h-3.5 w-3.5 text-[#7D8BA1]" />
                                <Badge tone="info" mono>
                                  v{rev.version}
                                </Badge>
                                <span className="font-medium text-[#E6EAF0]">{rev.summary}</span>
                              </div>
                              <span className="font-mono text-[10px] text-[#667387]">
                                {rev.actorName} · {formatUtcTimestamp(rev.timestamp)}
                              </span>
                            </div>
                            <div className="mt-1 pl-6 flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[10px] text-[#7D8BA1]">
                              <span>Status: {rev.snapshot.status}</span>
                              <span>
                                Evidence: +{rev.snapshot.supportingEvidenceCount} / -
                                {rev.snapshot.contradictingEvidenceCount}
                              </span>
                              {rev.changedFields.length > 0 && (
                                <span>Changed: {rev.changedFields.join(', ')}</span>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </Panel>
                </div>
              )}
            </div>
          )}
        </>
      )}

      {/* SUB-TAB 2: COMPETING HYPOTHESES MATRIX (ACH) */}
      {subTab === 'matrix' && (
        <HypothesisComparisonMatrixView
          hypotheses={payload.hypotheses}
          availableEvidence={payload.availableEvidence}
          onSelectHypothesis={(id) => {
            setSelectedId(id);
            setSubTab('board');
          }}
        />
      )}

      <HypothesisFormModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        investigationId={investigationId}
        availableEntities={payload.availableEntities}
        availableEvents={payload.availableEvents}
        existing={editingHyp}
        onSaved={(saved) => {
          setSelectedId(saved.id);
          void load();
          onHypothesesMutated?.();
        }}
      />

      <ConfirmDialog
        open={Boolean(deletingHyp)}
        onClose={() => setDeletingHyp(null)}
        onConfirm={handleDelete}
        loading={busyDelete}
        title="Delete Hypothesis"
        description={`Permanently delete hypothesis "${deletingHyp?.title ?? ''}" and its evidence stance links? Deletion is recorded in the audit log.`}
        confirmLabel="Delete Hypothesis"
      />
    </div>
  );
}
