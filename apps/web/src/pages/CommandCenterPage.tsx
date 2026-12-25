import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  BarChart3,
  Calendar,
  CheckCircle2,
  Compass,
  Crosshair,
  Database,
  FileSearch,
  FolderKanban,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Users,
} from 'lucide-react';
import {
  formatActionLabel,
  formatCategoryLabel,
  formatFileSize,
  type CommandCenterSummary,
} from '@obscura/shared';
import { Badge, Button, ConfirmDialog, EmptyState, NoticeBanner, ProgressBar } from '@obscura/ui';
import { api, ApiClientError } from '../api/client.js';
import {
  NoirHeroReticle,
  NoirIntegritySeal,
  NoirWorldCartography,
} from '../components/NoirBrandMarks.js';
import { formatRelativeTime, statusTone } from '../lib/presenters.js';
import { useTourStore } from '../stores/tour-store.js';
import { useToastStore, useUiStore } from '../stores/ui-store.js';

type AnalysisSubTab = 'overview' | 'timeline' | 'entities' | 'findings';

function activityDotColor(actionType: string): string {
  if (actionType.includes('delete') || actionType.includes('inconsistency')) return 'bg-[#C6283D]';
  if (actionType.startsWith('evidence.') || actionType.includes('verify')) return 'bg-[#35B99A]';
  if (actionType.startsWith('entity.') || actionType.startsWith('relationship.'))
    return 'bg-[#658DDB]';
  if (actionType.startsWith('hypothesis.') || actionType.startsWith('analysis.'))
    return 'bg-[#9874D9]';
  return 'bg-[#D9A34B]';
}

function TelemetrySpark({ color, hasData }: { color: string; hasData: boolean }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 48 20" fill="none" className="h-5 w-12 shrink-0">
      <path
        d={hasData ? 'M2 16 L11 14 L19 15 L27 10 L35 11 L46 4' : 'M2 15 L46 15'}
        stroke={color}
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeOpacity={hasData ? 0.9 : 0.35}
      />
      {hasData && (
        <path
          d="M2 16 L11 14 L19 15 L27 10 L35 11 L46 4 L46 20 L2 20 Z"
          fill={color}
          fillOpacity="0.11"
        />
      )}
    </svg>
  );
}

export function CommandCenterPage() {
  const navigate = useNavigate();
  const setCreateOpen = useUiStore((s) => s.setCreateInvestigationOpen);
  const setActiveContext = useUiStore((s) => s.setActiveInvestigationContext);
  const pushToast = useToastStore((s) => s.push);
  const startTour = useTourStore((s) => s.startTour);

  const [data, setData] = useState<CommandCenterSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [analysisTab, setAnalysisTab] = useState<AnalysisSubTab>('overview');
  const [demoBusy, setDemoBusy] = useState(false);
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.dashboard.get();
      setData(res);
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : 'Failed to load command center metrics.',
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    setActiveContext(null);
    void load();
  }, [load, setActiveContext]);

  const existingDemo = data?.recentInvestigations.find((i) => i.isDemo) ?? null;
  const primaryCase =
    data?.recentInvestigations.find((i) => !i.isDemo && i.status === 'active') ??
    data?.recentInvestigations.find((i) => !i.isDemo) ??
    data?.recentInvestigations[0] ??
    null;

  const secondaryCases = (data?.recentInvestigations ?? [])
    .filter((inv) => inv.id !== primaryCase?.id)
    .slice(0, 2);

  const casesWithOpenFlags = (data?.recentInvestigations ?? []).filter(
    (inv) => inv.unresolvedInconsistencyCount > 0,
  );

  // Real data ratios for the Analysis overview donut (zero fabricated percentages!)
  const totalInv = data?.metrics.totalInvestigations ?? 0;
  const activeInv = data?.metrics.activeInvestigations ?? 0;
  const totalEv = data?.metrics.totalEvidence ?? 0;
  const totalEnt = data?.metrics.totalEntities ?? 0;
  const openFlags = data?.metrics.unresolvedInconsistencies ?? 0;
  const pendingReviews = data?.metrics.pendingReviews ?? 0;
  const totalTrackedSignals = activeInv + totalEv + totalEnt + openFlags;

  const activeCoveragePct =
    totalInv > 0 ? Math.round((activeInv / totalInv) * 100) : null;
  const ringCircumference = 2 * Math.PI * 42;
  const ringOffset =
    activeCoveragePct !== null
      ? ringCircumference * (1 - Math.max(0, Math.min(100, activeCoveragePct)) / 100)
      : ringCircumference;

  const handleLaunchDemoTour = async () => {
    setDemoBusy(true);
    try {
      const res = await api.demo.seed();
      startTour(res.investigationId);
      pushToast({
        tone: 'info',
        title: res.alreadyExisted
          ? 'Guided Demo Tour resumed'
          : 'Fictional demonstration case seeded',
        description: `${res.counts.evidence} evidence items, ${res.counts.events} timeline events, ${res.counts.inconsistencies} reviewable signals, ${res.counts.hypotheses} hypotheses.`,
      });
      navigate(`/investigations/${res.investigationId}`);
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'Unable to launch demo case',
        description: err instanceof ApiClientError ? err.message : 'Request failed.',
      });
    } finally {
      setDemoBusy(false);
    }
  };

  const handleResetDemo = async () => {
    setDemoBusy(true);
    try {
      const res = await api.demo.reset();
      setResetConfirmOpen(false);
      await load();
      startTour(res.investigationId);
      pushToast({
        tone: 'success',
        title: 'Fictional demonstration case reset',
        description:
          'Restored original fictional records without modifying your real investigations.',
      });
      navigate(`/investigations/${res.investigationId}`);
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'Demo reset failed',
        description: err instanceof ApiClientError ? err.message : 'Request failed.',
      });
    } finally {
      setDemoBusy(false);
    }
  };

  return (
    <div className="space-y-4 max-w-[1440px] mx-auto">
      {/* =====================================================================
          1. CINEMATIC NOIR HERO BANNER + 4 REAL TELEMETRY MODULES
         ===================================================================== */}
      <section className="relative overflow-hidden rounded-[11px] border border-[#232834] bg-[#07090E] shadow-[0_14px_40px_rgba(0,0,0,0.62)]">
        {/* Atmospheric nocturnal harbor architecture backdrop */}
        <img
          src="/images/noir-command-hero.jpg"
          alt=""
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 h-full w-full object-cover object-[center_40%] opacity-62 select-none"
        />
        {/* Deep obsidian editorial legibility vignette */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              'linear-gradient(90deg, rgba(5,6,9,0.94) 0%, rgba(5,6,9,0.75) 40%, rgba(5,6,9,0.34) 72%, rgba(5,6,9,0.78) 100%), linear-gradient(180deg, rgba(5,6,9,0.24) 0%, rgba(5,6,9,0.55) 58%, rgba(5,6,9,0.95) 100%)',
          }}
        />
        {/* Subtle crimson optical reticle centered in hero */}
        <NoirHeroReticle className="absolute left-[46%] -top-10 -translate-x-1/2 h-56 w-56 opacity-85 hidden md:block" />

        <div className="relative z-10 px-5 sm:px-6 pt-4 pb-4 space-y-4">
          {/* Masthead Row */}
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <span aria-hidden="true" className="h-[2px] w-4 rounded-full bg-[#C6283D]" />
                <span className="font-mono text-[10px] font-medium uppercase tracking-[0.18em] text-[#D84558]">
                  Investigation Command
                </span>
              </div>
              <h1 className="text-[26px] sm:text-[29px] tracking-[-0.025em] leading-tight">
                <span className="font-semibold text-[#E8EAF0]">Command</span>{' '}
                <span className="font-normal text-[#9DA5B8]">Center</span>
              </h1>
              <p className="text-[12.5px] text-[#A2AAB9]">
                Analyze. Connect. Uncover the truth.
              </p>
            </div>

            <div className="flex items-center gap-4">
              <p className="text-xs italic text-[#B9C0CE] sm:text-right leading-relaxed max-w-[230px]">
                &ldquo;Facts first.
                <br />
                Interpretation always separate.&rdquo;
              </p>
              <button
                type="button"
                onClick={() => void load()}
                disabled={loading}
                aria-label="Refresh workspace telemetry"
                title="Refresh workspace telemetry"
                className="flex h-7 w-7 items-center justify-center rounded-[6px] border border-[#252A36] bg-[#0D1017]/80 text-[#9299A8] hover:border-[#394154] hover:text-[#E8EAF0] transition-colors cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              </button>
            </div>
          </div>

          {/* 4 Overlaid Obsidian Noir Telemetry Modules (100% Real PostgreSQL Counts) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {[
              {
                label: 'Investigations',
                sub: data ? `Active Cases: ${activeInv}` : 'Active Cases: —',
                value: data ? (totalInv > 0 ? String(totalInv) : '0') : '—',
                to: '/investigations',
                color: '#658DDB',
                icon: FolderKanban,
                hasData: totalInv > 0,
              },
              {
                label: 'Evidence',
                sub: data
                  ? `${totalEv === 1 ? '1 vault record' : `${totalEv} vault records`}`
                  : 'Immutable vault',
                value: data ? String(totalEv) : '—',
                to: '/evidence',
                color: '#35B99A',
                icon: Database,
                hasData: totalEv > 0,
              },
              {
                label: 'Entities',
                sub: data ? 'Tracked entities' : 'Tracked records',
                value: data ? String(totalEnt) : '—',
                to: '/entities',
                color: '#9874D9',
                icon: Users,
                hasData: totalEnt > 0,
              },
              {
                label: 'Open Discrepancies',
                sub: data
                  ? openFlags > 0
                    ? 'Signals to review'
                    : 'No open signals'
                  : 'Review queue',
                value: data ? String(openFlags) : '—',
                to: '/analysis',
                color: '#C6283D',
                icon: AlertTriangle,
                hasData: openFlags > 0,
              },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <Link
                  key={item.label}
                  to={item.to}
                  className="obscura-noir-card group flex items-center justify-between gap-2 rounded-[9px] px-3.5 py-2.5 transition-all duration-150 hover:border-[#394154] hover:bg-[#151923]"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[7px] border border-white/[0.06]"
                      style={{ backgroundColor: `${item.color}18`, color: item.color }}
                    >
                      <Icon className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-[11.5px] font-medium text-[#A4ACBC] group-hover:text-[#E8EAF0] transition-colors truncate">
                        {item.label}
                      </p>
                      <p className="mt-0.5 font-mono text-[20px] font-semibold leading-none text-[#E8EAF0] tabular-nums">
                        {item.value}
                      </p>
                      <p className="mt-1 text-[10.5px] text-[#788194] truncate">{item.sub}</p>
                    </div>
                  </div>
                  <TelemetrySpark color={item.color} hasData={item.hasData} />
                </Link>
              );
            })}
          </div>
        </div>
      </section>

      {error && (
        <NoticeBanner tone="danger" title="Unable to refresh workspace metrics" role="alert">
          {error}
        </NoticeBanner>
      )}

      {/* =====================================================================
          2. MIDDLE ASYMMETRIC ROW: ACTIVE INVESTIGATION (5) + EVIDENCE ANALYSIS (7)
         ===================================================================== */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        {/* LEFT: Active Investigation Dossier Spotlight */}
        <section className="xl:col-span-5 relative overflow-hidden rounded-[10px] border border-[#252A36] bg-[#10131B] shadow-[0_8px_28px_rgba(0,0,0,0.48)] flex flex-col">
          <span
            aria-hidden="true"
            className="pointer-events-none absolute left-0 top-3 bottom-3 w-[2.5px] rounded-r-full bg-[#C6283D]"
          />
          <header className="flex items-center justify-between gap-2 border-b border-[#1D222E] px-4 py-3">
            <div className="flex items-center gap-2 min-w-0">
              <Crosshair className="h-4 w-4 text-[#C6283D] shrink-0" />
              <h2 className="text-[13.5px] font-semibold text-[#E8EAF0] truncate">
                Active Investigation
              </h2>
            </div>
            <Link
              to={primaryCase ? `/investigations/${primaryCase.id}` : '/investigations'}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#9299A8] hover:text-[#E8EAF0] transition-colors shrink-0"
            >
              <span>View Details</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </header>

          <div className="p-4 flex-1 flex flex-col justify-between gap-3">
            {loading && !data ? (
              <p className="text-xs text-[#878F9E]">Loading active dossier…</p>
            ) : !primaryCase ? (
              <EmptyState
                compact
                icon={<FolderKanban className="h-5 w-5" />}
                title="No active investigation dossier"
                description="Create a real investigation workspace to collect evidence, link entities, and build timelines—or launch the isolated Operation Glass Harbor demo below."
                action={
                  <Button
                    variant="crimson"
                    size="sm"
                    leftIcon={<Plus className="h-3.5 w-3.5" />}
                    onClick={() => setCreateOpen(true)}
                  >
                    Create Case
                  </Button>
                }
              />
            ) : (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-stretch">
                  {/* Framed Nocturnal Dossier Visual */}
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => navigate(`/investigations/${primaryCase.id}`)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        navigate(`/investigations/${primaryCase.id}`);
                      }
                    }}
                    className="sm:col-span-5 relative min-h-[136px] rounded-[7px] overflow-hidden border border-[#2A303E] bg-[#07090D] cursor-pointer group"
                  >
                    <img
                      src="/images/noir-command-hero.jpg"
                      alt=""
                      aria-hidden="true"
                      className="absolute inset-0 h-full w-full object-cover object-right opacity-80 group-hover:scale-105 transition-transform duration-300"
                    />
                    <div
                      aria-hidden="true"
                      className="absolute inset-0 bg-gradient-to-t from-[#050609]/90 via-transparent to-[#050609]/30"
                    />
                    {/* Restrained crimson forensic target bracket */}
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-3 border border-[#C6283D]/55 rounded-[3px]"
                    >
                      <span className="absolute -top-0.5 -left-0.5 h-2 w-2 border-t-2 border-l-2 border-[#C6283D]" />
                      <span className="absolute -bottom-0.5 -right-0.5 h-2 w-2 border-b-2 border-r-2 border-[#C6283D]" />
                    </div>
                    <span className="absolute bottom-2 left-2.5 font-mono text-[9.5px] uppercase tracking-wider text-[#D0D5E0] bg-[#050609]/80 px-1.5 py-0.5 rounded-[3px] border border-[#252A36]">
                      {formatCategoryLabel(primaryCase.category)}
                    </span>
                  </div>

                  {/* Real Case Metadata */}
                  <div className="sm:col-span-7 flex flex-col justify-between min-w-0 space-y-2.5">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {primaryCase.isDemo && (
                          <Badge tone="violet" dot>
                            DEMO
                          </Badge>
                        )}
                        <span className="font-mono text-[10.5px] text-[#7D8596]">
                          Case #{primaryCase.id.slice(0, 8).toUpperCase()}
                        </span>
                      </div>
                      <Link
                        to={`/investigations/${primaryCase.id}`}
                        dir="auto"
                        className="block text-[16px] font-semibold text-[#E8EAF0] hover:text-[#EE7686] transition-colors leading-snug"
                      >
                        {primaryCase.title}
                      </Link>
                      <p
                        dir="auto"
                        className="text-xs leading-relaxed text-[#9299A8] line-clamp-3"
                      >
                        {primaryCase.description ||
                          'Isolated digital investigation dossier tracking evidence, entities, events, and structured hypotheses.'}
                      </p>
                    </div>

                    <div className="space-y-1.5">
                      <ProgressBar value={primaryCase.progress} />
                      <p className="font-mono text-[10.5px] text-[#848C9C]">
                        {primaryCase.evidenceCount} evidence · {primaryCase.entityCount} entities ·{' '}
                        {primaryCase.noteCount} notes
                      </p>
                    </div>
                  </div>
                </div>

                {/* Dossier Footer Status Bar */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-[#1D222E] text-xs">
                  <div className="flex items-center gap-2 text-[#8E96A6]">
                    <Calendar className="h-3.5 w-3.5 text-[#757E90]" />
                    <span>Updated {formatRelativeTime(primaryCase.updatedAt)}</span>
                    {secondaryCases.length > 0 && (
                      <Link
                        to="/investigations"
                        className="font-mono text-[10.5px] text-[#7D8596] hover:text-[#E8EAF0]"
                      >
                        · +{secondaryCases.length} more
                      </Link>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge tone={statusTone(primaryCase.status)} dot>
                      {primaryCase.status.replace('_', ' ')}
                    </Badge>
                    {primaryCase.unresolvedInconsistencyCount > 0 && (
                      <Badge tone="crimson" mono>
                        {primaryCase.unresolvedInconsistencyCount} flag
                        {primaryCase.unresolvedInconsistencyCount === 1 ? '' : 's'}
                      </Badge>
                    )}
                  </div>
                </div>
              </>
            )}
          </div>
        </section>

        {/* RIGHT: Evidence Analysis Panel with Real Donut + Cartography + Sub-Tabs */}
        <section className="xl:col-span-7 relative overflow-hidden rounded-[10px] border border-[#252A36] bg-[#10131B] shadow-[0_8px_28px_rgba(0,0,0,0.48)] flex flex-col">
          <span
            aria-hidden="true"
            className="pointer-events-none absolute left-0 top-3 bottom-3 w-[2.5px] rounded-r-full bg-[#C6283D]"
          />
          <header className="flex items-center justify-between gap-2 border-b border-[#1D222E] px-4 py-3">
            <div className="flex items-center gap-2 min-w-0">
              <BarChart3 className="h-4 w-4 text-[#C6283D] shrink-0" />
              <h2 className="text-[13.5px] font-semibold text-[#E8EAF0] truncate">
                Evidence Analysis
              </h2>
            </div>
            <Link
              to={primaryCase ? `/analysis?investigationId=${primaryCase.id}` : '/analysis'}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#9299A8] hover:text-[#E8EAF0] transition-colors shrink-0"
            >
              <span>View Full Analysis</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </header>

          {/* Crimson-Underlined Sub-Tabs matching reference photo */}
          <div
            aria-label="Evidence analysis views"
            className="flex items-center gap-5 border-b border-[#1A1F2B] px-5 text-xs"
          >
            {(
              [
                { id: 'overview', label: 'Overview' },
                { id: 'timeline', label: 'Timeline' },
                { id: 'entities', label: 'Entities' },
                { id: 'findings', label: `Findings${openFlags > 0 ? ` (${openFlags})` : ''}` },
              ] as const
            ).map((tab) => {
              const active = analysisTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setAnalysisTab(tab.id)}
                  className={`relative py-2.5 font-medium transition-colors cursor-pointer ${
                    active ? 'text-[#E8EAF0]' : 'text-[#848C9C] hover:text-[#C5CBD7]'
                  }`}
                >
                  {tab.label}
                  {active && (
                    <span
                      aria-hidden="true"
                      className="absolute inset-x-0 bottom-0 h-[2px] rounded-t-full bg-[#C6283D]"
                    />
                  )}
                </button>
              );
            })}
          </div>

          <div className="p-4 flex-1">
            {analysisTab === 'overview' && (
              <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-center h-full">
                {/* Real Coverage Donut + Real Distribution Counts */}
                <div className="md:col-span-6 flex flex-wrap sm:flex-nowrap items-center gap-4">
                  <div className="relative h-28 w-28 shrink-0 flex items-center justify-center">
                    <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90">
                      <circle
                        cx="50"
                        cy="50"
                        r="42"
                        fill="none"
                        stroke="#1E2433"
                        strokeWidth="8.5"
                      />
                      {activeCoveragePct !== null && (
                        <circle
                          cx="50"
                          cy="50"
                          r="42"
                          fill="none"
                          stroke="#35B99A"
                          strokeWidth="8.5"
                          strokeLinecap="round"
                          strokeDasharray={ringCircumference}
                          strokeDashoffset={ringOffset}
                        />
                      )}
                    </svg>
                    <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                      <span className="font-mono text-[22px] font-semibold text-[#E8EAF0] tabular-nums leading-none">
                        {activeCoveragePct !== null ? `${activeCoveragePct}%` : '—'}
                      </span>
                      <span className="mt-1 text-[10.5px] text-[#8A92A3]">Active Ratio</span>
                    </div>
                  </div>

                  {/* Honest Real Breakdown List */}
                  <dl className="flex-1 min-w-[155px] space-y-2.5 text-xs">
                    {[
                      {
                        label: 'Active Cases',
                        val: data ? activeInv : null,
                        dot: 'bg-[#35B99A]',
                      },
                      {
                        label: 'Evidence Vault',
                        val: data ? totalEv : null,
                        dot: 'bg-[#658DDB]',
                      },
                      {
                        label: 'Pending / Draft',
                        val: data ? pendingReviews : null,
                        dot: 'bg-[#D9A34B]',
                      },
                      {
                        label: 'Open Signals',
                        val: data ? openFlags : null,
                        dot: 'bg-[#C6283D]',
                      },
                    ].map((row) => (
                      <div key={row.label} className="flex items-center justify-between gap-2">
                        <dt className="flex items-center gap-2 text-[#A8B0BF]">
                          <span
                            aria-hidden="true"
                            className={`h-2 w-2 rounded-full shrink-0 ${row.dot}`}
                          />
                          <span>{row.label}</span>
                        </dt>
                        <dd className="font-mono font-semibold text-[#E8EAF0] tabular-nums">
                          {row.val !== null ? row.val : '—'}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </div>

                {/* Atmospheric Obsidian World Cartography Backdrop */}
                <div className="md:col-span-6 relative h-36 rounded-[8px] border border-[#1E2330] bg-[#080A10] overflow-hidden p-1.5">
                  <NoirWorldCartography hasActiveCases={totalTrackedSignals > 0} />
                  <div className="absolute bottom-2 left-2.5 right-2.5 flex items-center justify-between text-[10px] font-mono text-[#7C8496]">
                    <span>
                      {totalTrackedSignals > 0
                        ? `${totalTrackedSignals} indexed records`
                        : 'Awaiting case records'}
                    </span>
                    <span>NO AUTOMATED VERDICTS</span>
                  </div>
                </div>
              </div>
            )}

            {analysisTab === 'timeline' && (
              <div>
                {!data || data.recentEvidence.length === 0 ? (
                  <EmptyState
                    compact
                    icon={<FileSearch className="h-4 w-4" />}
                    title="No recent evidence or timeline events"
                    description="Import evidence or reconstruct chronological events inside any active investigation."
                    action={
                      <Button
                        variant="secondary"
                        size="xs"
                        onClick={() =>
                          navigate(
                            primaryCase
                              ? `/timeline?investigationId=${primaryCase.id}`
                              : '/timeline',
                          )
                        }
                      >
                        Open Timeline
                      </Button>
                    }
                  />
                ) : (
                  <div className="divide-y divide-[#1C212D] max-h-56 overflow-y-auto">
                    {data.recentEvidence.slice(0, 6).map((item) => (
                      <Link
                        key={item.id}
                        to={`/evidence?investigationId=${item.investigationId}`}
                        className="flex items-center justify-between gap-3 py-2.5 px-1 hover:bg-[#161B26] rounded-[4px] transition-colors"
                      >
                        <div className="min-w-0">
                          <p dir="auto" className="text-xs font-medium text-[#E8EAF0] truncate">
                            {item.title}
                          </p>
                          <p className="text-[11px] text-[#848C9C] truncate">
                            <span dir="auto">{item.investigationTitle}</span> ·{' '}
                            {formatFileSize(item.fileSize)} · {formatRelativeTime(item.importedAt)}
                          </p>
                        </div>
                        <Badge tone="neutral">{formatCategoryLabel(item.evidenceType)}</Badge>
                      </Link>
                    ))}
                  </div>
                )}
              </div>
            )}

            {analysisTab === 'entities' && (
              <div>
                {!data || data.recentInvestigations.length === 0 ? (
                  <EmptyState
                    compact
                    icon={<Users className="h-4 w-4" />}
                    title="No tracked entities yet"
                    description="Open any investigation workspace to add people, organizations, vessels, locations, or devices."
                    action={
                      <Button variant="secondary" size="xs" onClick={() => navigate('/entities')}>
                        Entity Explorer
                      </Button>
                    }
                  />
                ) : (
                  <div className="divide-y divide-[#1C212D] max-h-56 overflow-y-auto">
                    {data.recentInvestigations.slice(0, 6).map((inv) => (
                      <Link
                        key={inv.id}
                        to={`/entities?investigationId=${inv.id}`}
                        className="flex items-center justify-between gap-3 py-2.5 px-1 hover:bg-[#161B26] rounded-[4px] transition-colors"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span dir="auto" className="text-xs font-medium text-[#E8EAF0] truncate">
                              {inv.title}
                            </span>
                            {inv.isDemo && (
                              <Badge tone="violet" mono>
                                DEMO
                              </Badge>
                            )}
                          </div>
                          <p className="font-mono text-[10.5px] text-[#7D8596]">
                            {inv.entityCount} entities · {inv.evidenceCount} evidence · {inv.noteCount}{' '}
                            notes
                          </p>
                        </div>
                        <Badge tone={statusTone(inv.status)} dot>
                          {inv.status.replace('_', ' ')}
                        </Badge>
                      </Link>
                    ))}
                  </div>
                )}
              </div>
            )}

            {analysisTab === 'findings' && (
              <div>
                {casesWithOpenFlags.length === 0 ? (
                  <div className="flex items-start gap-3 rounded-[7px] border border-[#1E3F37] bg-[#0C1815] px-4 py-3.5 text-xs">
                    <CheckCircle2 className="h-4 w-4 text-[#35B99A] shrink-0 mt-0.5" />
                    <div>
                      <p className="font-semibold text-[#6EE0C5]">No open discrepancy signals</p>
                      <p className="mt-0.5 text-[#92B5AA] leading-relaxed">
                        Run deterministic contradiction detection inside any active case to surface
                        reviewable date, location, attribute, or duplicate-hash discrepancies.
                      </p>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2 max-h-56 overflow-y-auto">
                    {casesWithOpenFlags.map((inv) => (
                      <button
                        key={inv.id}
                        type="button"
                        onClick={() => navigate(`/analysis?investigationId=${inv.id}`)}
                        className="w-full flex items-center justify-between gap-3 rounded-[7px] border border-[#4D1F28] bg-[#190D11] px-3.5 py-2.5 text-left hover:border-[#7B2B39] transition-colors cursor-pointer"
                      >
                        <div className="min-w-0">
                          <p dir="auto" className="text-xs font-semibold text-[#E8EAF0] truncate">
                            {inv.title}
                          </p>
                          <p className="text-[11px] text-[#CCA1A9]">
                            {inv.unresolvedInconsistencyCount} reviewable signal
                            {inv.unresolvedInconsistencyCount === 1 ? '' : 's'} — automated alert,
                            not proof
                          </p>
                        </div>
                        <span className="text-xs font-medium text-[#F2939F] shrink-0">
                          Review →
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </section>
      </div>

      {/* =====================================================================
          3. BOTTOM 3-COLUMN ROW: RECENT ACTIVITY | EVIDENCE INTEGRITY | DEMO ENVIRONMENT
         ===================================================================== */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Col 1: Recent Activity Stream */}
        <section className="lg:col-span-4 relative overflow-hidden rounded-[10px] border border-[#252A36] bg-[#10131B] shadow-[0_8px_28px_rgba(0,0,0,0.45)] flex flex-col">
          <span
            aria-hidden="true"
            className="pointer-events-none absolute left-0 top-3 bottom-3 w-[2.5px] rounded-r-full bg-[#C6283D]"
          />
          <header className="flex items-center justify-between gap-2 border-b border-[#1D222E] px-4 py-2.5">
            <div className="flex items-center gap-2">
              <Activity className="h-4 w-4 text-[#C6283D]" />
              <h2 className="text-[13.5px] font-semibold text-[#E8EAF0]">Recent Activity</h2>
            </div>
            <Link
              to="/activity"
              className="inline-flex items-center gap-1 text-xs text-[#9299A8] hover:text-[#E8EAF0]"
            >
              <span>View All</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </header>

          <div className="px-4 py-3 flex-1">
            {loading && !data ? (
              <p className="text-xs text-[#848C9C]">Loading audit ledger…</p>
            ) : !data || data.recentActivity.length === 0 ? (
              <div className="flex h-full items-center justify-center py-5 text-center">
                <div className="space-y-1">
                  <p className="font-mono text-sm text-[#6E7687]">—</p>
                  <p className="text-xs text-[#848C9C]">
                    No audit activity recorded yet. Mutations log chronologically here.
                  </p>
                </div>
              </div>
            ) : (
              <ol className="relative ml-2 border-l border-[#222733] space-y-2.5">
                {data.recentActivity.slice(0, 3).map((evt) => (
                  <li key={evt.id} className="relative pl-4">
                    <span
                      aria-hidden="true"
                      className={`absolute -left-[4.5px] top-1.5 h-2 w-2 rounded-full ring-4 ring-[#10131B] ${activityDotColor(evt.actionType)}`}
                    />
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-[#E8EAF0] truncate">
                          {formatActionLabel(evt.actionType)}
                        </p>
                        <p dir="auto" className="text-[11px] text-[#848C9C] truncate">
                          {evt.investigationTitle ?? `${evt.targetType}:${evt.targetId.slice(0, 8)}`}
                        </p>
                      </div>
                      <span className="font-mono text-[10.5px] text-[#757E90] shrink-0 whitespace-nowrap">
                        {formatRelativeTime(evt.createdAt)}
                      </span>
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </div>
        </section>

        {/* Col 2: Evidence Integrity Vault Module */}
        <section className="lg:col-span-4 relative overflow-hidden rounded-[10px] border border-[#252A36] bg-[#10131B] shadow-[0_8px_28px_rgba(0,0,0,0.45)] flex flex-col">
          <header className="flex items-center justify-between gap-2 border-b border-[#1D222E] px-4 py-2.5">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-[#35B99A]" />
              <h2 className="text-[13.5px] font-semibold text-[#E8EAF0]">Evidence Integrity</h2>
            </div>
            <Badge tone={totalEv > 0 ? 'success' : 'neutral'} mono>
              SHA-256
            </Badge>
          </header>

          <div className="px-4 py-3.5 flex-1 flex items-center justify-between gap-3">
            <div className="space-y-2.5 min-w-0">
              <div className="flex items-start gap-2.5">
                <div
                  className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full border ${
                    totalEv > 0
                      ? 'border-[#35B99A]/50 bg-[#35B99A]/15 text-[#35B99A]'
                      : 'border-[#2E3444] bg-[#161B26] text-[#8A92A3]'
                  }`}
                >
                  <CheckCircle2 className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <p
                    className={`text-[13.5px] font-semibold leading-snug ${
                      totalEv > 0 ? 'text-[#5ED4B7]' : 'text-[#E8EAF0]'
                    }`}
                  >
                    {totalEv > 0 ? 'Hashes Monitored' : 'Awaiting Evidence'}
                  </p>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-[#9299A8]">
                    {totalEv > 0
                      ? `${totalEv} immutable artifact${totalEv === 1 ? '' : 's'} tracked with SHA-256 byte-integrity digests.`
                      : 'Import files to compute Web Worker and server SHA-256 digests.'}
                  </p>
                </div>
              </div>

              <Button
                variant="secondary"
                size="xs"
                onClick={() => navigate('/evidence')}
              >
                View Details →
              </Button>
            </div>

            <NoirIntegritySeal active={totalEv > 0} className="hidden sm:block h-20 w-24" />
          </div>
        </section>

        {/* Col 3: Isolated Fictional DEMO ENVIRONMENT — Operation Glass Harbor */}
        <section
          aria-label="Isolated fictional demonstration environment"
          className="lg:col-span-4 relative overflow-hidden rounded-[10px] border border-[#9874D9]/55 bg-[#0C0A14] shadow-[0_8px_32px_rgba(152,116,217,0.14)] flex flex-col justify-between min-h-[164px]"
        >
          {/* Gothic misty maritime manor photo on right */}
          <img
            src="/images/noir-demo-harbor.jpg"
            alt=""
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 h-full w-full object-cover object-right opacity-75 select-none"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                'linear-gradient(90deg, rgba(11,9,18,0.97) 0%, rgba(11,9,18,0.88) 48%, rgba(20,14,34,0.38) 100%)',
            }}
          />

          <div className="relative z-10 px-4 py-3.5 flex flex-col justify-between h-full gap-3">
            <div className="space-y-1.5 max-w-[78%]">
              <span className="inline-flex items-center gap-1.5 rounded-[5px] border border-[#9874D9]/50 bg-[#9874D9]/20 px-2 py-0.5 font-mono text-[9.5px] font-semibold uppercase tracking-[0.12em] text-[#D1BEF9]">
                <Compass className="h-3 w-3" />
                Demo Environment
              </span>
              <h2 className="text-[17px] font-semibold tracking-[-0.015em] text-[#E8EAF0] leading-tight">
                Operation Glass Harbor
              </h2>
              <p className="text-[11.5px] text-[#B8B2CC] leading-snug">
                8-step guided walkthrough · Fictional &amp; isolated
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={demoBusy}
                aria-label={
                  existingDemo ? 'Resume Guided Demo Tour' : 'Launch Guided Demo Tour'
                }
                onClick={() => void handleLaunchDemoTour()}
                className="inline-flex items-center gap-2 rounded-[7px] border border-[#9874D9]/70 bg-[#1A132B]/90 px-3.5 py-1.5 text-xs font-semibold text-[#EFE9FC] hover:bg-[#261B40] hover:border-[#B69AE8] transition-colors cursor-pointer disabled:opacity-50"
              >
                <span>{existingDemo ? 'Resume Demo' : 'Start Demo'}</span>
                <Play className="h-3 w-3 fill-current" />
              </button>

              {existingDemo && (
                <button
                  type="button"
                  disabled={demoBusy}
                  onClick={() => setResetConfirmOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-[7px] border border-[#382F52] bg-[#0F0C18]/90 px-2.5 py-1.5 text-xs font-medium text-[#C2B7DF] hover:border-[#9874D9]/60 hover:text-[#E8EAF0] transition-colors cursor-pointer disabled:opacity-50"
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>Reset</span>
                </button>
              )}
            </div>
          </div>
        </section>
      </div>

      <ConfirmDialog
        open={resetConfirmOpen}
        onClose={() => setResetConfirmOpen(false)}
        onConfirm={handleResetDemo}
        loading={demoBusy}
        title="Reset Fictional Demonstration Case"
        description="This deletes your current fictional demonstration investigation and seeds a fresh original copy. Your real user investigations are never modified."
        confirmLabel="Reset Demo Case"
      />
    </div>
  );
}
