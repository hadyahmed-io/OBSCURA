import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  Compass,
  Download,
  FileCode2,
  FileText,
  Info,
  Plus,
  RefreshCw,
  Upload,
} from 'lucide-react';
import {
  EPISTEMIC_LABELS,
  formatCategoryLabel,
  type InvestigationReportDocument,
  type InvestigationSummary,
  type ReportSectionSelection,
} from '@obscura/shared';
import {
  Badge,
  Button,
  Checkbox,
  CopyableHash,
  EmptyState,
  EpistemicBadge,
  NoticeBanner,
  PageHeader,
  Panel,
  Select,
  type SelectOption,
} from '@obscura/ui';
import { api, ApiClientError } from '../api/client.js';
import { formatUtcTimestamp } from '../lib/presenters.js';
import { useTourStore } from '../stores/tour-store.js';
import { useToastStore, useUiStore } from '../stores/ui-store.js';

const SECTION_LABELS: Array<{ key: keyof ReportSectionSelection; label: string }> = [
  { key: 'includeEvidenceInventory', label: 'Evidence Inventory' },
  { key: 'includeEntities', label: 'Important Entities' },
  { key: 'includeRelationships', label: 'Relationships' },
  { key: 'includeTimeline', label: 'Timeline' },
  { key: 'includeInconsistencies', label: 'Inconsistencies' },
  { key: 'includeHypotheses', label: 'Hypotheses & ACH' },
  { key: 'includeAnalystNotes', label: 'Analyst Notes' },
  { key: 'includeAuditSummary', label: 'Audit Summary' },
];

export function ReportsPage() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const pushToast = useToastStore((s) => s.push);
  const setCreateOpen = useUiStore((s) => s.setCreateInvestigationOpen);
  const setActiveContext = useUiStore((s) => s.setActiveInvestigationContext);
  const startTour = useTourStore((s) => s.startTour);

  const [investigations, setInvestigations] = useState<InvestigationSummary[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [report, setReport] = useState<InvestigationReportDocument | null>(null);
  const [loadingReport, setLoadingReport] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [exportingPdf, setExportingPdf] = useState(false);
  const [exportingJson, setExportingJson] = useState(false);
  const [exportingBackup, setExportingBackup] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [seedingDemo, setSeedingDemo] = useState(false);
  const restoreInputRef = useRef<HTMLInputElement | null>(null);

  const [sections, setSections] = useState<ReportSectionSelection>({
    includeEvidenceInventory: true,
    includeEntities: true,
    includeRelationships: true,
    includeTimeline: true,
    includeInconsistencies: true,
    includeHypotheses: true,
    includeAnalystNotes: true,
    includeAuditSummary: true,
  });

  const selectedInvId = params.get('investigationId') ?? investigations[0]?.id ?? '';

  const invOptions = useMemo<SelectOption[]>(
    () =>
      investigations.map((i) => ({
        value: i.id,
        label: i.isDemo ? `[FICTIONAL DEMO] ${i.title}` : i.title,
      })),
    [investigations],
  );

  const loadInvestigations = useCallback(async () => {
    setLoadingList(true);
    try {
      const res = await api.investigations.list({ status: 'all', pageSize: 100 });
      setInvestigations(res.items);
    } finally {
      setLoadingList(false);
    }
  }, []);

  useEffect(() => {
    void loadInvestigations();
  }, [loadInvestigations]);

  useEffect(() => {
    const active = investigations.find((i) => i.id === selectedInvId);
    if (active) setActiveContext({ id: active.id, title: active.title });
    else setActiveContext(null);
  }, [investigations, selectedInvId, setActiveContext]);

  const loadPreview = useCallback(async () => {
    if (!selectedInvId) {
      setReport(null);
      return;
    }
    setLoadingReport(true);
    setError(null);
    try {
      const doc = await api.reports.preview(selectedInvId);
      setReport(doc);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to generate report preview.');
    } finally {
      setLoadingReport(false);
    }
  }, [selectedInvId]);

  useEffect(() => {
    void loadPreview();
  }, [loadPreview]);

  const handleExportPdf = async () => {
    if (!selectedInvId) return;
    setExportingPdf(true);
    try {
      const res = await api.reports.downloadPdf(selectedInvId, sections);
      pushToast({
        tone: 'success',
        title: 'PDF dossier exported',
        description: `${res.filename} (${Math.round(res.byteLength / 1024)} KB) — logged in audit trail.`,
      });
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'PDF export failed',
        description: err instanceof ApiClientError ? err.message : 'Unable to export PDF.',
      });
    } finally {
      setExportingPdf(false);
    }
  };

  const handleExportJson = async () => {
    if (!selectedInvId) return;
    setExportingJson(true);
    try {
      const res = await api.reports.downloadJson(selectedInvId);
      pushToast({
        tone: 'success',
        title: 'Structured JSON report exported',
        description: `${res.filename} — logged in audit trail.`,
      });
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'JSON export failed',
        description: err instanceof ApiClientError ? err.message : 'Unable to export JSON.',
      });
    } finally {
      setExportingJson(false);
    }
  };

  const handleExportBackup = async () => {
    if (!selectedInvId) return;
    setExportingBackup(true);
    try {
      const res = await api.reports.downloadBackup(selectedInvId);
      pushToast({
        tone: 'success',
        title: 'Verified backup archive downloaded',
        description: `${res.filename} includes SHA-256 payload integrity checksum.`,
      });
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'Backup failed',
        description: err instanceof ApiClientError ? err.message : 'Unable to export backup.',
      });
    } finally {
      setExportingBackup(false);
    }
  };

  const handleRestoreFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setRestoring(true);
    try {
      const rawText = await file.text();
      const parsed = JSON.parse(rawText) as Record<string, unknown>;
      const restored = await api.reports.restoreBackup(parsed);
      await loadInvestigations();
      setParams({ investigationId: restored.id });
      pushToast({
        tone: 'success',
        title: 'Investigation restored cleanly',
        description: `Verified SHA-256 checksum and restored "${restored.title}" with isolated UUIDs.`,
      });
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'Backup restore rejected',
        description:
          err instanceof ApiClientError
            ? err.message
            : 'File is not a valid checksummed OBSCURA backup archive.',
      });
    } finally {
      setRestoring(false);
    }
  };

  const handleLaunchDemo = async () => {
    setSeedingDemo(true);
    try {
      const res = await api.demo.seed();
      await loadInvestigations();
      startTour(res.investigationId);
      navigate(`/investigations/${res.investigationId}`);
      pushToast({
        tone: 'info',
        title: 'Fictional demonstration case ready',
        description: `${res.counts.evidence} evidence records, ${res.counts.events} events, ${res.counts.hypotheses} hypotheses.`,
      });
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'Demo initialization failed',
        description: err instanceof ApiClientError ? err.message : 'Unable to seed demo case.',
      });
    } finally {
      setSeedingDemo(false);
    }
  };

  return (
    <div className="space-y-5 max-w-[1440px] mx-auto">
      <PageHeader
        title="Investigation Reports"
        scope="case"
        scopeLabel="Dossier & Verified Backups"
        description="Assemble source-cited PDF or JSON dossiers separating immutable records, automated signals, and analyst interpretation, or create SHA-256 checksummed backups."
        actions={
          <>
            {investigations.length > 0 && (
              <div className="w-64 sm:w-80">
                <Select
                  aria-label="Select investigation for report"
                  value={selectedInvId}
                  options={invOptions}
                  onChange={(val) => setParams({ investigationId: val })}
                />
              </div>
            )}
            <input
              ref={restoreInputRef}
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={(e) => void handleRestoreFile(e)}
            />
            <Button
              variant="secondary"
              size="sm"
              leftIcon={<Upload className="h-3.5 w-3.5" />}
              loading={restoring}
              onClick={() => restoreInputRef.current?.click()}
            >
              Restore Backup
            </Button>
            {selectedInvId && (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => navigate(`/investigations/${selectedInvId}`)}
              >
                Open Workspace
              </Button>
            )}
          </>
        }
      />

      {loadingList ? (
        <p className="text-xs text-[#8492A8]">Loading investigations…</p>
      ) : !selectedInvId ? (
        <Panel>
          <EmptyState
            compact
            icon={<FileText className="h-5 w-5" />}
            title="No investigation available for reporting"
            description="Create an investigation, restore a checksummed backup archive, or launch the isolated fictional demo to generate PDF & JSON dossiers."
            action={
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="primary"
                  size="sm"
                  leftIcon={<Plus className="h-3.5 w-3.5" />}
                  onClick={() => setCreateOpen(true)}
                >
                  Create Investigation
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  leftIcon={<Compass className="h-3.5 w-3.5" />}
                  loading={seedingDemo}
                  onClick={() => void handleLaunchDemo()}
                >
                  Launch Fictional Demo
                </Button>
              </div>
            }
          />
        </Panel>
      ) : (
        <>
          {/* Export & Section Configuration Bar */}
          <Panel
            variant="elevated"
            title="Report Sections & Export"
            subtitle="Select sections for PDF output, or export the full structured JSON dossier and checksummed backup archive."
            actions={
              <Button
                variant="ghost"
                size="xs"
                leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
                loading={loadingReport}
                onClick={() => void loadPreview()}
              >
                Refresh Preview
              </Button>
            }
          >
            <div className="space-y-4">
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
                {SECTION_LABELS.map(({ key, label }) => (
                  <div
                    key={key}
                    title={label}
                    className="rounded-[7px] border border-[#252A36] bg-[#0B0E14] px-3 py-2 text-xs text-[#C8CFDC] hover:border-[#374054] transition-colors"
                  >
                    <Checkbox
                      checked={sections[key]}
                      onChange={(checked) =>
                        setSections((prev) => ({ ...prev, [key]: checked }))
                      }
                      label={<span className="block truncate">{label}</span>}
                      className="w-full"
                    />
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[#1F2736]">
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    variant="primary"
                    size="sm"
                    leftIcon={<Download className="h-3.5 w-3.5" />}
                    loading={exportingPdf}
                    disabled={!report}
                    onClick={() => void handleExportPdf()}
                  >
                    Export PDF Dossier
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    leftIcon={<FileCode2 className="h-3.5 w-3.5" />}
                    loading={exportingJson}
                    disabled={!report}
                    onClick={() => void handleExportJson()}
                  >
                    Export JSON Report
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    leftIcon={<Archive className="h-3.5 w-3.5" />}
                    loading={exportingBackup}
                    disabled={!report}
                    onClick={() => void handleExportBackup()}
                  >
                    Download Verified Backup
                  </Button>
                </div>
                <p className="text-[11px] text-[#8492A8]">
                  Backups include a SHA-256 payload checksum verified on restore to detect file
                  modification or corruption.
                </p>
              </div>
            </div>
          </Panel>

          {error && (
            <NoticeBanner tone="danger" role="alert">
              {error}
            </NoticeBanner>
          )}

          {loadingReport && !report && (
            <Panel>
              <p className="text-xs text-[#8492A8]">Assembling structured investigation dossier…</p>
            </Panel>
          )}

          {report && (
            <div className="space-y-4">
              {/* Fictional Demo Banner */}
              {report.fictionalDemoNotice && (
                <NoticeBanner
                  tone="warning"
                  title="Fictional Demonstration Data"
                  icon={<AlertTriangle className="h-4 w-4" />}
                >
                  {report.fictionalDemoNotice}
                </NoticeBanner>
              )}

              {/* Epistemic Notice */}
              <NoticeBanner
                tone="epistemic"
                title="Epistemic Provenance Boundary"
                icon={<Info className="h-4 w-4" />}
              >
                {report.epistemicClassificationNotice}
              </NoticeBanner>

              {/* 1. Investigation Summary & Scope */}
              <Panel
                title={`1. Investigation Summary & Scope — ${report.summary.title}`}
                subtitle={`Report ID: ${report.reportId.slice(0, 8)} · Prepared by ${report.generatedBy.displayName} · ${formatUtcTimestamp(report.generatedAt)}`}
              >
                <div className="space-y-4 text-xs">
                  <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 divide-y sm:divide-y-0 sm:divide-x divide-[#1E2635] rounded-[7px] border border-[#232C3D] bg-[#0D1118] overflow-hidden">
                    {[
                      { label: 'Evidence', val: report.summary.counts.evidence },
                      { label: 'Entities', val: report.summary.counts.entities },
                      { label: 'Edges', val: report.summary.counts.relationships },
                      { label: 'Events', val: report.summary.counts.events },
                      { label: 'Flags', val: report.summary.counts.inconsistencies },
                      { label: 'Hypotheses', val: report.summary.counts.hypotheses },
                      { label: 'Notes', val: report.summary.counts.notes },
                      { label: 'Audit Log', val: report.summary.counts.auditEvents },
                    ].map((c) => (
                      <div key={c.label} className="px-3 py-2.5">
                        <p className="text-[11px] text-[#8492A8]">{c.label}</p>
                        <p className="mt-0.5 font-mono text-[17px] font-semibold text-[#F1F3F6] tabular-nums">
                          {c.val}
                        </p>
                      </div>
                    ))}
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="rounded-[6px] border border-[#1E2635] bg-[#0D1118] p-3.5">
                      <p className="text-[11px] font-medium text-[#8492A8] mb-1.5">
                        Case Scope &amp; Description
                      </p>
                      <p dir="auto" className="leading-relaxed text-[#C6D0DF] whitespace-pre-wrap">
                        {report.scopeAndObjectives.description}
                      </p>
                    </div>
                    <div className="rounded-[6px] border border-[#1E2635] bg-[#0D1118] p-3.5">
                      <p className="text-[11px] font-medium text-[#8492A8] mb-1.5">
                        Investigative Objectives
                      </p>
                      <p dir="auto" className="leading-relaxed text-[#C6D0DF] whitespace-pre-wrap">
                        {report.scopeAndObjectives.objectives}
                      </p>
                    </div>
                  </div>
                </div>
              </Panel>

              {/* 2. Evidence Inventory */}
              {sections.includeEvidenceInventory && (
                <Panel
                  title={`2. Evidence Inventory (${report.sourcedRecords.evidenceInventory.length})`}
                  subtitle="SOURCED RECORDS — Traceable [EV-###] identifiers and SHA-256 digests."
                  noPadding
                >
                  {report.sourcedRecords.evidenceInventory.length === 0 ? (
                    <p className="p-4 text-xs text-[#6B778C]">No evidence imported.</p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="border-b border-[#1A202C] bg-[#0B0E13] font-mono text-[10px] uppercase text-[#667387]">
                            <th className="py-2 px-3">Ref</th>
                            <th className="py-2 px-3">Title &amp; Source</th>
                            <th className="py-2 px-3">Type</th>
                            <th className="py-2 px-3">SHA-256 Digest</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#171D28]">
                          {report.sourcedRecords.evidenceInventory.map((ev) => (
                            <tr key={ev.id} className="hover:bg-[#121721]">
                              <td className="py-2.5 px-3 font-mono text-[11px] text-[#8CB2F8] whitespace-nowrap">
                                [{ev.refCode}]
                              </td>
                              <td className="py-2.5 px-3">
                                <p dir="auto" className="font-medium text-[#F1F3F6]">
                                  {ev.title}
                                </p>
                                <p dir="auto" className="text-[11px] text-[#8492A8]">
                                  Source: {ev.source}
                                  {ev.originalFilename ? ` · ${ev.originalFilename}` : ''}
                                </p>
                              </td>
                              <td className="py-2.5 px-3 whitespace-nowrap">
                                <Badge tone="neutral">{formatCategoryLabel(ev.evidenceType)}</Badge>
                              </td>
                              <td className="py-2.5 px-3">
                                {ev.sha256Hash ? (
                                  <CopyableHash hash={ev.sha256Hash} truncate={10} />
                                ) : (
                                  <span className="font-mono text-[11px] text-[#7D8BA1]">N/A</span>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </Panel>
              )}

              {/* 3 & 4. Important Entities & Relationship Analysis */}
              {(sections.includeEntities || sections.includeRelationships) && (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  {sections.includeEntities && (
                    <Panel
                      title={`3. Important Entities (${report.sourcedRecords.entities.length})`}
                      subtitle="Ranked by graph degree and Brandes betweenness centrality."
                      noPadding
                    >
                      {report.sourcedRecords.entities.length === 0 ? (
                        <p className="p-4 text-xs text-[#6B778C]">No entities recorded.</p>
                      ) : (
                        <div className="divide-y divide-[#171D28] max-h-96 overflow-y-auto">
                          {report.sourcedRecords.entities.map((ent) => (
                            <div key={ent.id} className="px-4 py-2.5 text-xs">
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-2">
                                  <span className="font-semibold text-[#E6EAF0]">{ent.name}</span>
                                  <Badge tone="violet" mono>
                                    {formatCategoryLabel(ent.entityType)}
                                  </Badge>
                                </div>
                                <span className="font-mono text-[10.5px] text-[#8CB2F8]">
                                  deg {ent.degreeCentrality} · btw {ent.betweennessCentrality}
                                </span>
                              </div>
                              {ent.supportingEvidenceRefs.length > 0 && (
                                <p className="mt-1 font-mono text-[10px] text-[#7D8BA1]">
                                  Citations: {ent.supportingEvidenceRefs.join(', ')}
                                </p>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </Panel>
                  )}

                  {sections.includeRelationships && (
                    <Panel
                      title={`4. Relationship Analysis (${report.sourcedRecords.relationships.length})`}
                      subtitle={`Components: ${report.analyticalFindings.graphSummary.connectedComponents} · Cycles: ${report.analyticalFindings.graphSummary.cycleCount}`}
                      noPadding
                    >
                      {report.sourcedRecords.relationships.length === 0 ? (
                        <p className="p-4 text-xs text-[#6B778C]">No relationships recorded.</p>
                      ) : (
                        <div className="divide-y divide-[#171D28] max-h-96 overflow-y-auto">
                          {report.sourcedRecords.relationships.map((rel) => (
                            <div key={rel.id} className="px-4 py-2.5 text-xs">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-medium text-[#E6EAF0]">
                                  {rel.sourceEntityName}
                                </span>
                                <Badge tone="info" mono>
                                  {rel.relationshipType}
                                </Badge>
                                <span className="font-medium text-[#E6EAF0]">
                                  {rel.targetEntityName}
                                </span>
                              </div>
                              <p className="mt-1 font-mono text-[10px] text-[#7D8BA1]">
                                Assessment: {rel.assessmentStatus} · Citations:{' '}
                                {rel.supportingEvidenceRefs.join(', ') || 'None'}
                              </p>
                            </div>
                          ))}
                        </div>
                      )}
                    </Panel>
                  )}
                </div>
              )}

              {/* 5. Timeline Reconstruction */}
              {sections.includeTimeline && (
                <Panel
                  title={`5. Timeline Reconstruction (${report.sourcedRecords.timeline.events.length} events)`}
                  subtitle={`Established: ${report.sourcedRecords.timeline.establishedOrderCount} · Estimated: ${report.sourcedRecords.timeline.estimatedOrderCount} · Unanchored: ${report.sourcedRecords.timeline.unanchoredCount}`}
                  noPadding
                >
                  {report.sourcedRecords.timeline.events.length === 0 ? (
                    <p className="p-4 text-xs text-[#6B778C]">No timeline events recorded.</p>
                  ) : (
                    <div className="divide-y divide-[#171D28] max-h-96 overflow-y-auto">
                      {report.sourcedRecords.timeline.events.map((ev) => (
                        <div key={ev.id} className="px-4 py-2.5 text-xs">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-mono text-[11px] text-[#8CB2F8]">
                                {ev.displayTimestamp}
                              </span>
                              <Badge
                                tone={
                                  ev.orderingStatus === 'established'
                                    ? 'success'
                                    : ev.orderingStatus === 'estimated'
                                      ? 'warning'
                                      : 'neutral'
                                }
                                mono
                              >
                                {ev.orderingStatus}
                              </Badge>
                              <span className="font-semibold text-[#E6EAF0]">{ev.title}</span>
                            </div>
                            <span className="font-mono text-[10px] text-[#7D8BA1]">
                              {ev.supportingEvidenceRefs.join(', ') || 'No citations'}
                            </span>
                          </div>
                          {ev.description && (
                            <p className="mt-1 text-[11px] text-[#98A4B9]">{ev.description}</p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </Panel>
              )}

              {/* 6. Detected Inconsistencies */}
              {sections.includeInconsistencies && (
                <Panel
                  title={`6. Detected Inconsistencies (${report.analyticalFindings.inconsistencies.length})`}
                  subtitle="ANALYTICAL FINDINGS — Deterministic discrepancies requiring human triage."
                  noPadding
                >
                  {report.analyticalFindings.inconsistencies.length === 0 ? (
                    <p className="p-4 text-xs text-[#6B778C]">No discrepancies recorded.</p>
                  ) : (
                    <div className="divide-y divide-[#171D28]">
                      {report.analyticalFindings.inconsistencies.map((inc) => (
                        <div key={inc.id} className="px-4 py-3 text-xs space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Badge
                              tone={
                                inc.severity === 'high' || inc.severity === 'critical'
                                  ? 'danger'
                                  : inc.severity === 'medium'
                                    ? 'warning'
                                    : 'info'
                              }
                              mono
                            >
                              {inc.severity}
                            </Badge>
                            <Badge
                              tone={
                                inc.status === 'confirmed'
                                  ? 'success'
                                  : inc.status === 'dismissed'
                                    ? 'neutral'
                                    : 'warning'
                              }
                              mono
                            >
                              {inc.status}
                            </Badge>
                            <span className="font-semibold text-[#E6EAF0]">{inc.summary}</span>
                          </div>
                          <p className="text-[11px] text-[#A3AFC2]">{inc.explanation}</p>
                          <p className="font-mono text-[10px] text-[#7D8BA1]">
                            Rule: {inc.ruleName} · Evidence:{' '}
                            {inc.supportingEvidenceRefs.join(', ') || 'None'}
                            {inc.reviewNotes ? ` · Review: ${inc.reviewNotes}` : ''}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </Panel>
              )}

              {/* 7. Investigative Hypotheses */}
              {sections.includeHypotheses && (
                <Panel
                  title={`7. Competing Investigative Hypotheses (${report.analystInterpretations.hypotheses.length})`}
                  subtitle={`ANALYST INTERPRETATIONS — ACH Diagnostic Evidence Items: ${report.analystInterpretations.competingMatrixSummary.diagnosticEvidenceCount}`}
                  noPadding
                >
                  {report.analystInterpretations.hypotheses.length === 0 ? (
                    <p className="p-4 text-xs text-[#6B778C]">No hypotheses recorded.</p>
                  ) : (
                    <div className="divide-y divide-[#171D28]">
                      {report.analystInterpretations.hypotheses.map((h) => (
                        <div key={h.id} className="px-4 py-3 text-xs space-y-1.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <EpistemicBadge category={h.epistemicCategory} compact />
                            <Badge tone="neutral" mono>
                              {h.status.replace('_', ' ')}
                            </Badge>
                            <span dir="auto" className="font-semibold text-[#F1F3F6]">
                              {h.title}
                            </span>
                          </div>
                          <p dir="auto" className="text-[11.5px] text-[#B0BCCF]">
                            {h.description}
                          </p>
                          <div className="flex flex-wrap gap-3 font-mono text-[10.5px]">
                            <span className="text-[#6ECBA0]">
                              Supports:{' '}
                              {h.supportingEvidence.map((e) => `[${e.refCode}]`).join(', ') || 'None'}
                            </span>
                            <span className="text-[#EF8B94]">
                              Contradicts:{' '}
                              {h.contradictingEvidence.map((e) => `[${e.refCode}]`).join(', ') ||
                                'None'}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </Panel>
              )}

              {/* 8 & 9. Analyst Notes & Unresolved Questions */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {sections.includeAnalystNotes && (
                  <Panel
                    title="8. Analyst Notes (Segregated by Epistemic Class)"
                    subtitle="Distinguishes source reports from observations, assumptions, and inferences."
                  >
                    <div className="space-y-3 text-xs">
                      {EPISTEMIC_LABELS.map((label) => {
                        const notes = report.analystInterpretations.notesByEpistemicLabel[label];
                        if (!notes || notes.length === 0) return null;
                        return (
                          <div key={label} className="space-y-1.5">
                            <div className="flex items-center gap-2">
                              <EpistemicBadge category={label} />
                              <span className="font-mono text-[11px] text-[#8492A8]">
                                ({notes.length})
                              </span>
                            </div>
                            {notes.map((n) => (
                              <div
                                key={n.id}
                                className="rounded-[6px] border border-[#1E2635] bg-[#0D1118] p-3"
                              >
                                <p dir="auto" className="font-semibold text-[#F1F3F6]">
                                  {n.title}
                                </p>
                                <p
                                  dir="auto"
                                  className="mt-1 text-[11.5px] text-[#B0BCCF] whitespace-pre-wrap"
                                >
                                  {n.content}
                                </p>
                              </div>
                            ))}
                          </div>
                        );
                      })}
                      {report.summary.counts.notes === 0 && (
                        <p className="text-[#6B778C]">No analyst notes recorded.</p>
                      )}
                    </div>
                  </Panel>
                )}

                <Panel
                  title={`9. Unresolved Questions & Open Leads (${report.unresolvedQuestions.length})`}
                  subtitle="Aggregated across open hypothesis questions, untriaged flags, and unanchored events."
                >
                  {report.unresolvedQuestions.length === 0 ? (
                    <div className="flex items-center gap-2 text-xs text-[#6ECBA0]">
                      <CheckCircle2 className="h-4 w-4" />
                      <span>No unresolved questions remain open.</span>
                    </div>
                  ) : (
                    <ul className="space-y-2 text-xs">
                      {report.unresolvedQuestions.map((q, idx) => (
                        <li
                          key={idx}
                          className="rounded-[5px] border border-[#1E2532] bg-[#0B0E13] p-2.5"
                        >
                          <div className="flex items-center gap-1.5">
                            <Badge tone="warning" mono>
                              {q.source}
                            </Badge>
                            <span className="font-medium text-[#D6DCE6]">{q.sourceTitle}</span>
                          </div>
                          <p className="mt-1 text-[11px] text-[#A3AFC2]">{q.question}</p>
                        </li>
                      ))}
                    </ul>
                  )}
                </Panel>
              </div>

              {/* 10. Methodology & Limitations */}
              <Panel
                title="10. Methodology & Analytical Limitations"
                subtitle="Explicit scope boundaries documented on every exported dossier."
              >
                <ul className="space-y-2 text-xs text-[#A3AFC2] list-disc list-inside leading-relaxed">
                  {report.methodologyAndLimitations.map((line, idx) => (
                    <li key={idx}>{line}</li>
                  ))}
                </ul>
              </Panel>
            </div>
          )}
        </>
      )}
    </div>
  );
}
