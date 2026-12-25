import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  CheckCircle2,
  Edit3,
  FileSearch,
  Info,
  Play,
  Plus,
  Search,
  ShieldAlert,
  SlidersHorizontal,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import {
  formatCategoryLabel,
  INCONSISTENCY_SEVERITIES,
  INCONSISTENCY_STATUSES,
  type CustomAnalysisRuleRecord,
  type InconsistencyRecord,
  type InconsistencySeverity,
  type InconsistencyStatus,
  type InvestigationAnalysisPayload,
} from '@obscura/shared';
import {
  Badge,
  Button,
  ConfirmDialog,
  EmptyState,
  Input,
  NoticeBanner,
  Panel,
  Select,
  Textarea,
  type SelectOption,
} from '@obscura/ui';
import { api, ApiClientError } from '../../api/client.js';
import { formatRelativeTime, formatUtcTimestamp } from '../../lib/presenters.js';
import { useToastStore } from '../../stores/ui-store.js';
import { useUndoStore } from '../../stores/undo-store.js';
import { CustomRuleModal } from './CustomRuleModal.js';

interface AnalysisWorkspaceViewProps {
  investigationId: string;
  onAnalysisMutated?: () => void;
}

type AnalysisSubTab = 'queue' | 'rules';

function severityTone(sev: InconsistencySeverity): 'danger' | 'warning' | 'info' | 'neutral' {
  switch (sev) {
    case 'critical':
    case 'high':
      return 'danger';
    case 'medium':
      return 'warning';
    case 'low':
      return 'info';
  }
}

function reviewStatusTone(status: InconsistencyStatus): 'warning' | 'success' | 'neutral' {
  switch (status) {
    case 'confirmed':
      return 'success';
    case 'dismissed':
      return 'neutral';
    default:
      return 'warning';
  }
}

export function AnalysisWorkspaceView({
  investigationId,
  onAnalysisMutated,
}: AnalysisWorkspaceViewProps) {
  const pushToast = useToastStore((s) => s.push);
  const pushUndo = useUndoStore((s) => s.push);

  const [payload, setPayload] = useState<InvestigationAnalysisPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [subTab, setSubTab] = useState<AnalysisSubTab>('queue');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [severityFilter, setSeverityFilter] = useState<string>('all');
  const [ruleFilter, setRuleFilter] = useState<string>('all');

  // Selected inconsistency & review draft state
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draftStatus, setDraftStatus] = useState<InconsistencyStatus>('unresolved');
  const [draftNotes, setDraftNotes] = useState('');
  const [draftEvidenceIds, setDraftEvidenceIds] = useState<string[]>([]);
  const [linkEvidencePick, setLinkEvidencePick] = useState('');
  const [savingReview, setSavingReview] = useState(false);

  // Custom rule modal & deletion
  const [ruleModalOpen, setRuleModalOpen] = useState(false);
  const [editingRule, setEditingRule] = useState<CustomAnalysisRuleRecord | null>(null);
  const [deletingRule, setDeletingRule] = useState<CustomAnalysisRuleRecord | null>(null);
  const [busyRule, setBusyRule] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.analysis.getInvestigation(investigationId);
      setPayload(res);
      setSelectedId((prev) => {
        if (prev && res.inconsistencies.some((i) => i.id === prev)) return prev;
        return res.inconsistencies[0]?.id ?? null;
      });
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : 'Unable to load analysis workspace.',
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

  const selectedFinding = useMemo<InconsistencyRecord | null>(() => {
    if (!payload || !selectedId) return null;
    return payload.inconsistencies.find((i) => i.id === selectedId) ?? null;
  }, [payload, selectedId]);

  useEffect(() => {
    if (!selectedFinding) return;
    setDraftStatus(selectedFinding.status);
    setDraftNotes(selectedFinding.reviewNotes);
    setDraftEvidenceIds([...selectedFinding.supportingEvidenceIds]);
    setLinkEvidencePick('');
  }, [selectedFinding?.id, selectedFinding?.status, selectedFinding?.reviewNotes]);

  const statusOptions = useMemo<SelectOption[]>(
    () => [
      { value: 'all', label: 'All Review Statuses' },
      ...INCONSISTENCY_STATUSES.map((s) => ({ value: s, label: formatCategoryLabel(s) })),
    ],
    [],
  );

  const severityOptions = useMemo<SelectOption[]>(
    () => [
      { value: 'all', label: 'All Severities' },
      ...INCONSISTENCY_SEVERITIES.map((s) => ({ value: s, label: formatCategoryLabel(s) })),
    ],
    [],
  );

  const ruleFilterOptions = useMemo<SelectOption[]>(() => {
    const opts: SelectOption[] = [{ value: 'all', label: 'All Detection Rules' }];
    for (const r of payload?.builtInRules ?? []) {
      opts.push({ value: r.id, label: r.name });
    }
    for (const cr of payload?.customRules ?? []) {
      opts.push({ value: `custom.${cr.id}`, label: `Custom: ${cr.name}` });
    }
    return opts;
  }, [payload?.builtInRules, payload?.customRules]);

  const linkableEvidenceOptions = useMemo<SelectOption[]>(() => {
    const linked = new Set(draftEvidenceIds);
    const available = (payload?.availableEvidence ?? []).filter((e) => !linked.has(e.id));
    return [
      { value: '', label: available.length ? 'Select evidence to link…' : 'All case evidence linked' },
      ...available.map((e) => ({
        value: e.id,
        label: `${e.title} (${formatCategoryLabel(e.evidenceType)})`,
      })),
    ];
  }, [payload?.availableEvidence, draftEvidenceIds]);

  const evidenceById = useMemo(() => {
    const map = new Map<string, InvestigationAnalysisPayload['availableEvidence'][number]>();
    for (const ev of payload?.availableEvidence ?? []) map.set(ev.id, ev);
    return map;
  }, [payload?.availableEvidence]);

  const filteredInconsistencies = useMemo(() => {
    if (!payload) return [];
    const needle = searchQuery.trim().toLowerCase();
    return payload.inconsistencies.filter((item) => {
      if (statusFilter !== 'all' && item.status !== statusFilter) return false;
      if (severityFilter !== 'all' && item.severity !== severityFilter) return false;
      if (ruleFilter !== 'all' && item.ruleId !== ruleFilter) return false;
      if (needle) {
        const hay = [
          item.summary,
          item.explanation,
          item.ruleName,
          item.reviewNotes,
          ...item.affectedRecords.map((r) => r.label),
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(needle)) return false;
      }
      return true;
    });
  }, [payload, statusFilter, severityFilter, ruleFilter, searchQuery]);

  const stats = useMemo(() => {
    const list = payload?.inconsistencies ?? [];
    return {
      total: list.length,
      unresolved: list.filter((i) => i.status === 'unresolved').length,
      confirmed: list.filter((i) => i.status === 'confirmed').length,
      dismissed: list.filter((i) => i.status === 'dismissed').length,
      highCritical: list.filter((i) => i.severity === 'high' || i.severity === 'critical').length,
      activeRules:
        (payload?.builtInRules.length ?? 0) +
        (payload?.customRules.filter((r) => r.enabled).length ?? 0),
    };
  }, [payload]);

  const handleRunAnalysis = async () => {
    setRunning(true);
    try {
      const res = await api.analysis.run(investigationId);
      await load();
      onAnalysisMutated?.();
      pushToast({
        tone: res.totalDetected > 0 ? 'warning' : 'success',
        title: `Contradiction scan complete (${res.durationMs}ms)`,
        description: `${res.rulesEvaluated} built-in + ${res.customRulesEvaluated} custom rules checked · ${res.totalDetected} discrepancy(ies) found (${res.newlyCreated} new, ${res.preservedReviewed} reviewed preserved).`,
      });
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'Analysis scan failed',
        description: err instanceof ApiClientError ? err.message : 'Unable to execute scan.',
      });
    } finally {
      setRunning(false);
    }
  };

  const handleSaveReview = async () => {
    if (!selectedFinding) return;
    const prevReview = {
      status: selectedFinding.status,
      reviewNotes: selectedFinding.reviewNotes,
      supportingEvidenceIds: [...selectedFinding.supportingEvidenceIds],
    };
    const nextReview = {
      status: draftStatus,
      reviewNotes: draftNotes,
      supportingEvidenceIds: [...draftEvidenceIds],
    };
    const targetId = selectedFinding.id;
    const targetSummary = selectedFinding.summary;

    setSavingReview(true);
    try {
      const updated = await api.analysis.reviewInconsistency(
        investigationId,
        targetId,
        nextReview,
      );
      pushUndo({
        label: `Review discrepancy "${targetSummary.slice(0, 40)}"`,
        undo: async () => {
          await api.analysis.reviewInconsistency(investigationId, targetId, prevReview);
        },
        redo: async () => {
          await api.analysis.reviewInconsistency(investigationId, targetId, nextReview);
        },
      });
      setPayload((prev) =>
        prev
          ? {
              ...prev,
              inconsistencies: prev.inconsistencies.map((item) =>
                item.id === updated.id ? updated : item,
              ),
            }
          : prev,
      );
      onAnalysisMutated?.();
      pushToast({
        tone: 'success',
        title: `Discrepancy marked ${formatCategoryLabel(updated.status)}`,
        description: 'Analyst review decision recorded in audit history.',
      });
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'Unable to save review',
        description: err instanceof ApiClientError ? err.message : 'Request failed.',
      });
    } finally {
      setSavingReview(false);
    }
  };

  const handleToggleRule = async (rule: CustomAnalysisRuleRecord) => {
    setBusyRule(true);
    try {
      await api.analysis.updateRule(investigationId, rule.id, { enabled: !rule.enabled });
      await load();
      pushToast({
        tone: 'info',
        title: rule.enabled ? 'Custom rule disabled' : 'Custom rule enabled',
        description: rule.name,
      });
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'Failed to update rule',
        description: err instanceof ApiClientError ? err.message : 'Request failed.',
      });
    } finally {
      setBusyRule(false);
    }
  };

  const handleDeleteRule = async () => {
    if (!deletingRule) return;
    setBusyRule(true);
    try {
      await api.analysis.deleteRule(investigationId, deletingRule.id);
      setDeletingRule(null);
      await load();
      pushToast({ tone: 'warning', title: 'Custom rule deleted' });
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'Unable to delete rule',
        description: err instanceof ApiClientError ? err.message : 'Request failed.',
      });
    } finally {
      setBusyRule(false);
    }
  };

  if (loading && !payload) {
    return (
      <Panel>
        <p className="text-xs text-[#738096]">Loading contradiction analysis workspace…</p>
      </Panel>
    );
  }

  if (error || !payload) {
    return (
      <Panel>
        <p className="text-xs text-[#F39AA2]">{error ?? 'Analysis workspace unavailable.'}</p>
      </Panel>
    );
  }

  const recordDestination = (rec: InconsistencyRecord['affectedRecords'][number]): string => {
    switch (rec.recordType) {
      case 'entity':
        return `/graph?investigationId=${investigationId}&focus=${rec.recordId}`;
      case 'event':
        return `/timeline?investigationId=${investigationId}`;
      case 'evidence':
        return `/evidence?investigationId=${investigationId}`;
      case 'relationship':
        return `/graph?investigationId=${investigationId}`;
      default:
        return `/investigations/${investigationId}`;
    }
  };

  return (
    <div className="space-y-4">
      <NoticeBanner
        tone="warning"
        title="Automated Discrepancy Signals — Human Triage Required"
        icon={<AlertTriangle className="h-4 w-4" />}
      >
        Deterministic rules surface potential date, location, attribute, hash, and relationship
        conflicts for investigator review. A flagged discrepancy never proves that either source
        record is false. Confirmed or dismissed verdicts are preserved across future analysis runs.
      </NoticeBanner>

      {/* Unified Signal Strip */}
      <section
        aria-label="Analysis signal summary"
        className="rounded-[8px] border border-[#222B3B] bg-[#131821] overflow-hidden shadow-[0_1px_2px_rgba(0,0,0,0.3)]"
      >
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 divide-y sm:divide-y-0 sm:divide-x divide-[#1E2634]">
          {[
            { label: 'Total Findings', val: stats.total, cls: 'text-[#F1F3F6]' },
            {
              label: 'Unresolved',
              val: stats.unresolved,
              cls: stats.unresolved > 0 ? 'text-[#F0C479]' : 'text-[#98A6BC]',
            },
            { label: 'Confirmed', val: stats.confirmed, cls: 'text-[#6FD6B2]' },
            { label: 'Dismissed (FP)', val: stats.dismissed, cls: 'text-[#B4C0D2]' },
            {
              label: 'High / Critical',
              val: stats.highCritical,
              cls: stats.highCritical > 0 ? 'text-[#F3969E]' : 'text-[#98A6BC]',
            },
            { label: 'Active Rules', val: stats.activeRules, cls: 'text-[#98BDF8]' },
          ].map((cell) => (
            <div key={cell.label} className="px-3.5 py-3">
              <p className="text-[11px] font-medium text-[#8B98AE]">{cell.label}</p>
              <p className={`mt-1 font-mono text-xl font-semibold tabular-nums ${cell.cls}`}>
                {cell.val}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* Control & Sub-View Toolbar */}
      <Panel>
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setSubTab('queue')}
                className={`inline-flex items-center gap-1.5 rounded-[5px] px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                  subTab === 'queue'
                    ? 'bg-[#172234] text-[#E6EAF0] border border-[#2C3B55]'
                    : 'text-[#8B97AB] hover:text-[#DCE2EC] border border-transparent'
                }`}
              >
                <ShieldAlert className="h-3.5 w-3.5" />
                <span>Discrepancy Review Queue ({payload.inconsistencies.length})</span>
              </button>
              <button
                type="button"
                onClick={() => setSubTab('rules')}
                className={`inline-flex items-center gap-1.5 rounded-[5px] px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                  subTab === 'rules'
                    ? 'bg-[#172234] text-[#E6EAF0] border border-[#2C3B55]'
                    : 'text-[#8B97AB] hover:text-[#DCE2EC] border border-transparent'
                }`}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                <span>
                  Detection Rules ({payload.builtInRules.length} built-in · {payload.customRules.length}{' '}
                  custom)
                </span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                leftIcon={<Plus className="h-3.5 w-3.5" />}
                onClick={() => {
                  setEditingRule(null);
                  setRuleModalOpen(true);
                }}
              >
                New Custom Rule
              </Button>
              <Button
                variant="primary"
                size="sm"
                leftIcon={<Play className="h-3.5 w-3.5" />}
                loading={running}
                onClick={() => void handleRunAnalysis()}
              >
                Run Contradiction Analysis
              </Button>
            </div>
          </div>

          {subTab === 'queue' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
              <div className="relative">
                <Search className="h-3.5 w-3.5 text-[#667387] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <Input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Filter findings, records, or notes…"
                  className="pl-8"
                />
              </div>
              <Select
                aria-label="Filter by review status"
                value={statusFilter}
                options={statusOptions}
                onChange={setStatusFilter}
              />
              <Select
                aria-label="Filter by severity"
                value={severityFilter}
                options={severityOptions}
                onChange={setSeverityFilter}
              />
              <Select
                aria-label="Filter by detection rule"
                value={ruleFilter}
                options={ruleFilterOptions}
                onChange={setRuleFilter}
              />
            </div>
          )}
        </div>
      </Panel>

      {/* SUB-TAB 1: DISCREPANCY REVIEW QUEUE */}
      {subTab === 'queue' && (
        <>
          {filteredInconsistencies.length === 0 ? (
            <Panel>
              <EmptyState
                icon={<ShieldAlert className="h-5 w-5" />}
                title={
                  payload.inconsistencies.length === 0
                    ? 'No discrepancies recorded yet'
                    : 'No discrepancies match current filters'
                }
                description={
                  payload.inconsistencies.length === 0
                    ? 'Run Contradiction Analysis to evaluate all built-in deterministic rules and custom investigator rules against this investigation.'
                    : 'Adjust status, severity, or rule filters to view other findings.'
                }
                action={
                  payload.inconsistencies.length === 0 ? (
                    <Button
                      variant="primary"
                      size="sm"
                      leftIcon={<Play className="h-3.5 w-3.5" />}
                      loading={running}
                      onClick={() => void handleRunAnalysis()}
                    >
                      Run Contradiction Analysis
                    </Button>
                  ) : undefined
                }
              />
            </Panel>
          ) : (
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
              {/* Left: Queue List */}
              <div className="xl:col-span-5 space-y-2">
                {filteredInconsistencies.map((item) => {
                  const isSelected = selectedFinding?.id === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setSelectedId(item.id)}
                      className={`w-full text-left rounded-[6px] border p-3.5 transition-colors cursor-pointer ${
                        isSelected
                          ? 'border-[#5B8DEF] bg-[#131C2C]'
                          : 'border-[#1E2532] bg-[#0E1116] hover:border-[#2B374D] hover:bg-[#121721]'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge tone={severityTone(item.severity)} mono>
                            {item.severity}
                          </Badge>
                          <Badge tone={reviewStatusTone(item.status)} mono>
                            {item.status}
                          </Badge>
                        </div>
                        <span className="font-mono text-[10px] text-[#667387]">
                          {formatRelativeTime(item.detectedAt)}
                        </span>
                      </div>

                      <p className="mt-2 text-xs font-semibold text-[#E6EAF0] leading-snug">
                        {item.summary}
                      </p>

                      <p className="mt-1 font-mono text-[10.5px] text-[#7D8BA1] truncate">
                        {item.ruleName}
                      </p>

                      <div className="mt-2 flex flex-wrap items-center gap-3 text-[10.5px] text-[#738096]">
                        <span>{item.affectedRecords.length} record(s)</span>
                        <span>{item.differingFields.length} differing field(s)</span>
                        <span>{item.supportingEvidence.length} evidence citation(s)</span>
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Right: Explainable Discrepancy Inspector & Analyst Triage */}
              {selectedFinding && (
                <div className="xl:col-span-7">
                  <Panel
                    title={selectedFinding.summary}
                    subtitle={`Rule: ${selectedFinding.ruleName} (${selectedFinding.ruleId}) · Detected ${formatUtcTimestamp(selectedFinding.detectedAt)}`}
                  >
                    <div className="space-y-4 text-xs">
                      {/* Epistemic Disclaimer */}
                      <div className="rounded-[5px] border border-[#243149] bg-[#101725] px-3 py-2 flex items-start gap-2 text-[11px] text-[#A4B4CD]">
                        <Info className="h-3.5 w-3.5 text-[#5B8DEF] shrink-0 mt-0.5" />
                        <span>
                          Deterministic analytical discrepancy requiring investigator review. OBSCURA
                          never converts flagged conflicts into automated determinations of fact.
                        </span>
                      </div>

                      {/* 1. Why the system flagged this */}
                      <div>
                        <p className="font-mono text-[10px] uppercase tracking-wider text-[#647084] mb-1">
                          Why Flagged
                        </p>
                        <p className="leading-relaxed text-[#D0D8E5]">
                          {selectedFinding.explanation}
                        </p>
                      </div>

                      {/* 2. Side-by-side Differing Fields Table */}
                      {selectedFinding.differingFields.length > 0 && (
                        <div>
                          <p className="font-mono text-[10px] uppercase tracking-wider text-[#647084] mb-1.5">
                            Differing Fields ({selectedFinding.differingFields.length})
                          </p>
                          <div className="overflow-x-auto rounded-[5px] border border-[#1E2532]">
                            <table className="w-full text-left border-collapse">
                              <thead>
                                <tr className="border-b border-[#1A202C] bg-[#0B0E13] font-mono text-[10px] uppercase text-[#667387]">
                                  <th className="py-2 px-3 font-medium">Field</th>
                                  <th className="py-2 px-3 font-medium">Record A</th>
                                  <th className="py-2 px-3 font-medium">Record B</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-[#171D28]">
                                {selectedFinding.differingFields.map((diff, idx) => (
                                  <tr key={idx} className="bg-[#0D1016]">
                                    <td className="py-2 px-3 font-mono text-[11px] text-[#8CB2F8] whitespace-nowrap">
                                      {diff.field}
                                    </td>
                                    <td className="py-2 px-3">
                                      <span className="block text-[10px] text-[#738096]">
                                        {diff.recordALabel}
                                      </span>
                                      <span className="font-mono text-[11px] text-[#E6EAF0]">
                                        {diff.valueA}
                                      </span>
                                    </td>
                                    <td className="py-2 px-3">
                                      <span className="block text-[10px] text-[#738096]">
                                        {diff.recordBLabel}
                                      </span>
                                      <span className="font-mono text-[11px] text-[#F3B0B6]">
                                        {diff.valueB}
                                      </span>
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      )}

                      {/* 3. Involved Records */}
                      <div>
                        <p className="font-mono text-[10px] uppercase tracking-wider text-[#647084] mb-1.5">
                          Involved Records ({selectedFinding.affectedRecords.length})
                        </p>
                        <div className="flex flex-wrap gap-2">
                          {selectedFinding.affectedRecords.map((rec) => (
                            <Link
                              key={`${rec.recordType}-${rec.recordId}`}
                              to={recordDestination(rec)}
                              className="inline-flex items-center gap-1.5 rounded-[5px] border border-[#232D40] bg-[#0B0E13] px-2.5 py-1.5 hover:border-[#5B8DEF] transition-colors"
                            >
                              <Badge tone="info" mono>
                                {rec.recordType}
                              </Badge>
                              <span className="font-medium text-[#E6EAF0]">{rec.label}</span>
                              {rec.sublabel && (
                                <span className="text-[10.5px] text-[#738096]">
                                  ({rec.sublabel})
                                </span>
                              )}
                            </Link>
                          ))}
                        </div>
                      </div>

                      {/* 4. False-Positive Considerations */}
                      {selectedFinding.falsePositiveConsiderations && (
                        <div className="rounded-[5px] border border-[#D99B43]/30 bg-[#D99B43]/[0.06] p-3">
                          <div className="flex items-center gap-1.5 text-[#E8BC76] font-mono text-[10px] uppercase tracking-wider">
                            <AlertTriangle className="h-3.5 w-3.5" />
                            <span>False-Positive Considerations</span>
                          </div>
                          <p className="mt-1 text-[11.5px] leading-relaxed text-[#CFC3AE]">
                            {selectedFinding.falsePositiveConsiderations}
                          </p>
                        </div>
                      )}

                      {/* 5. Supporting Evidence + Link Related Evidence */}
                      <div className="space-y-2 border-t border-[#1A202C] pt-3">
                        <p className="font-mono text-[10px] uppercase tracking-wider text-[#647084]">
                          Supporting Evidence Citations ({draftEvidenceIds.length})
                        </p>

                        {draftEvidenceIds.length === 0 ? (
                          <p className="text-[11px] text-[#6B778C]">
                            No evidence records linked yet. Attach supporting or clarifying sources
                            below.
                          </p>
                        ) : (
                          <div className="space-y-1.5">
                            {draftEvidenceIds.map((evId) => {
                              const ev =
                                evidenceById.get(evId) ??
                                selectedFinding.supportingEvidence.find((e) => e.id === evId);
                              return (
                                <div
                                  key={evId}
                                  className="flex items-center justify-between gap-2 rounded-[4px] border border-[#1E2532] bg-[#0B0E13] px-2.5 py-1.5"
                                >
                                  <div className="flex items-center gap-2 min-w-0">
                                    <FileSearch className="h-3.5 w-3.5 text-[#8CB2F8] shrink-0" />
                                    <span className="truncate text-[#E6EAF0]">
                                      {ev?.title ?? evId}
                                    </span>
                                    {ev && (
                                      <Badge tone="neutral" mono>
                                        {formatCategoryLabel(ev.evidenceType)}
                                      </Badge>
                                    )}
                                  </div>
                                  <button
                                    type="button"
                                    aria-label={`Remove evidence ${ev?.title ?? evId}`}
                                    onClick={() =>
                                      setDraftEvidenceIds((prev) => prev.filter((id) => id !== evId))
                                    }
                                    className="rounded p-1 text-[#738096] hover:text-[#EF8B94] cursor-pointer"
                                  >
                                    <X className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              );
                            })}
                          </div>
                        )}

                        <div className="flex items-center gap-2">
                          <div className="flex-1">
                            <Select
                              aria-label="Link related evidence to discrepancy"
                              value={linkEvidencePick}
                              options={linkableEvidenceOptions}
                              onChange={setLinkEvidencePick}
                            />
                          </div>
                          <Button
                            variant="secondary"
                            size="sm"
                            disabled={!linkEvidencePick}
                            onClick={() => {
                              if (!linkEvidencePick) return;
                              setDraftEvidenceIds((prev) =>
                                prev.includes(linkEvidencePick) ? prev : [...prev, linkEvidencePick],
                              );
                              setLinkEvidencePick('');
                            }}
                          >
                            Link Evidence
                          </Button>
                        </div>
                      </div>

                      {/* 6. Investigator Triage & Review Form */}
                      <div className="space-y-3 border-t border-[#1A202C] pt-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="font-mono text-[10px] uppercase tracking-wider text-[#647084]">
                            Investigator Assessment &amp; Triage
                          </p>
                          {selectedFinding.reviewedAt && (
                            <span className="font-mono text-[10.5px] text-[#7D8BA1]">
                              Reviewed by {selectedFinding.reviewedByName ?? 'Investigator'} ·{' '}
                              {formatRelativeTime(selectedFinding.reviewedAt)}
                            </span>
                          )}
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                          <button
                            type="button"
                            onClick={() => setDraftStatus('confirmed')}
                            className={`flex items-center justify-center gap-1.5 rounded-[5px] border px-3 py-2 text-xs font-medium transition-colors cursor-pointer ${
                              draftStatus === 'confirmed'
                                ? 'border-[#3FA87B] bg-[#3FA87B]/15 text-[#7AD8AE]'
                                : 'border-[#232D40] bg-[#0B0E13] text-[#8E9AB0] hover:border-[#3FA87B]/50'
                            }`}
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            <span>Confirm Discrepancy</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setDraftStatus('dismissed')}
                            className={`flex items-center justify-center gap-1.5 rounded-[5px] border px-3 py-2 text-xs font-medium transition-colors cursor-pointer ${
                              draftStatus === 'dismissed'
                                ? 'border-[#647084] bg-[#647084]/20 text-[#E6EAF0]'
                                : 'border-[#232D40] bg-[#0B0E13] text-[#8E9AB0] hover:border-[#647084]/60'
                            }`}
                          >
                            <XCircle className="h-3.5 w-3.5" />
                            <span>Dismiss False Positive</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setDraftStatus('unresolved')}
                            className={`flex items-center justify-center gap-1.5 rounded-[5px] border px-3 py-2 text-xs font-medium transition-colors cursor-pointer ${
                              draftStatus === 'unresolved'
                                ? 'border-[#D99B43] bg-[#D99B43]/15 text-[#E8BC76]'
                                : 'border-[#232D40] bg-[#0B0E13] text-[#8E9AB0] hover:border-[#D99B43]/50'
                            }`}
                          >
                            <AlertTriangle className="h-3.5 w-3.5" />
                            <span>Mark Unresolved</span>
                          </button>
                        </div>

                        <Textarea
                          aria-label="Analyst review explanation"
                          rows={3}
                          value={draftNotes}
                          onChange={(e) => setDraftNotes(e.target.value)}
                          placeholder="Record your analytical rationale, verification steps, or why this discrepancy was confirmed or dismissed…"
                        />

                        <div className="flex justify-end">
                          <Button
                            variant="primary"
                            size="sm"
                            loading={savingReview}
                            onClick={() => void handleSaveReview()}
                          >
                            Save Review Decision
                          </Button>
                        </div>
                      </div>
                    </div>
                  </Panel>
                </div>
              )}
            </div>
          )}
        </>
      )}

      {/* SUB-TAB 2: BUILT-IN & CUSTOM DETECTION RULES */}
      {subTab === 'rules' && (
        <div className="space-y-4">
          <Panel
            title={`Investigator-Defined Custom Rules (${payload.customRules.length})`}
            subtitle="Structured declarative rules scoped to this investigation. Re-run analysis after editing rules."
            actions={
              <Button
                variant="primary"
                size="xs"
                leftIcon={<Plus className="h-3.5 w-3.5" />}
                onClick={() => {
                  setEditingRule(null);
                  setRuleModalOpen(true);
                }}
              >
                Create Custom Rule
              </Button>
            }
          >
            {payload.customRules.length === 0 ? (
              <EmptyState
                icon={<SlidersHorizontal className="h-5 w-5" />}
                title="No custom rules defined"
                description="Create case-specific rules to check required entity attributes, competing claim keywords, or expected incident date windows."
              />
            ) : (
              <div className="space-y-2.5">
                {payload.customRules.map((rule) => (
                  <div
                    key={rule.id}
                    className="rounded-[5px] border border-[#1E2532] bg-[#0B0E13] p-3.5 flex flex-wrap items-start justify-between gap-3"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-semibold text-[#E6EAF0]">{rule.name}</span>
                        <Badge tone={severityTone(rule.severity)} mono>
                          {rule.severity}
                        </Badge>
                        <Badge tone={rule.enabled ? 'success' : 'neutral'} mono>
                          {rule.enabled ? 'enabled' : 'disabled'}
                        </Badge>
                        <Badge tone="violet" mono>
                          {formatCategoryLabel(rule.ruleKind)}
                        </Badge>
                      </div>
                      <p className="text-xs text-[#9AA7BC]">{rule.description}</p>
                      <p className="font-mono text-[10.5px] text-[#6D7A90]">
                        Config: {JSON.stringify(rule.config)}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <Button
                        variant="secondary"
                        size="xs"
                        disabled={busyRule}
                        onClick={() => void handleToggleRule(rule)}
                      >
                        {rule.enabled ? 'Disable' : 'Enable'}
                      </Button>
                      <Button
                        variant="ghost"
                        size="xs"
                        aria-label={`Edit rule ${rule.name}`}
                        onClick={() => {
                          setEditingRule(rule);
                          setRuleModalOpen(true);
                        }}
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="xs"
                        aria-label={`Delete rule ${rule.name}`}
                        onClick={() => setDeletingRule(rule)}
                      >
                        <Trash2 className="h-3.5 w-3.5 text-[#EF8B94]" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Panel>

          <Panel
            title={`Built-In Deterministic Rules (${payload.builtInRules.length})`}
            subtitle="Auditable core contradiction engine rules in @obscura/core/contradiction-engine."
          >
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {payload.builtInRules.map((rule) => (
                <div
                  key={rule.id}
                  className="rounded-[5px] border border-[#1E2532] bg-[#0B0E13] p-3.5 space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#E6EAF0]">{rule.name}</span>
                    <div className="flex items-center gap-1.5">
                      <Badge tone={severityTone(rule.defaultSeverity)} mono>
                        {rule.defaultSeverity}
                      </Badge>
                      <Badge tone="neutral" mono>
                        {formatCategoryLabel(rule.category)}
                      </Badge>
                    </div>
                  </div>
                  <p className="font-mono text-[10px] text-[#667387]">{rule.id}</p>
                  <p className="text-[11.5px] leading-relaxed text-[#A3AFC2]">{rule.description}</p>
                  <div>
                    <p className="font-mono text-[9.5px] uppercase text-[#647084]">
                      Input Requirements
                    </p>
                    <ul className="mt-1 list-disc list-inside text-[11px] text-[#8E9AB0] space-y-0.5">
                      {rule.inputRequirements.map((req, idx) => (
                        <li key={idx}>{req}</li>
                      ))}
                    </ul>
                  </div>
                  <p className="text-[11px] text-[#C5B38D] border-t border-[#181F2C] pt-2">
                    <strong className="font-medium text-[#E8BC76]">FP note:</strong>{' '}
                    {rule.falsePositiveConsiderations}
                  </p>
                </div>
              ))}
            </div>
          </Panel>
        </div>
      )}

      <CustomRuleModal
        open={ruleModalOpen}
        onClose={() => setRuleModalOpen(false)}
        investigationId={investigationId}
        existing={editingRule}
        onSaved={() => void load()}
      />

      <ConfirmDialog
        open={Boolean(deletingRule)}
        onClose={() => setDeletingRule(null)}
        onConfirm={handleDeleteRule}
        loading={busyRule}
        title="Delete Custom Detection Rule"
        description={`Remove custom rule "${deletingRule?.name ?? ''}" from this investigation? Previously confirmed findings will remain in the audit log.`}
        confirmLabel="Delete Rule"
      />
    </div>
  );
}
