import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, Compass, Plus, RotateCcw } from 'lucide-react';
import {
  formatCategoryLabel,
  type CommandCenterSummary,
  type InconsistencyRecord,
} from '@obscura/shared';
import { Badge, Button, ConfirmDialog, Panel } from '@obscura/ui';
import { api, ApiClientError } from '../api/client.js';
import { AuditEventRow } from '../components/AuditEventRow.js';
import { CameraObscuraDrawing } from '../components/Brand.js';
import { LoadError, LoadingLine } from '../components/CaseSection.js';
import { MiniMap } from '../components/graph/MiniMap.js';
import { START_OVER_TEXT, useExampleCase } from '../lib/example-case.js';
import {
  formatRelativeTime,
  plural,
  SEVERITY_LABELS,
  severityTone,
  STATUS_LABELS,
  statusTone,
} from '../lib/presenters.js';
import { useUiStore } from '../stores/ui-store.js';

interface HomeData {
  summary: CommandCenterSummary;
  conflicts: InconsistencyRecord[];
}

const SEVERITY_ORDER = ['critical', 'high', 'medium', 'low'];

function Welcome({ onExample, busy }: { onExample: () => void; busy: boolean }) {
  const setCreateOpen = useUiStore((s) => s.setCreateInvestigationOpen);
  return (
    <section className="print-blue print-grid grid items-center gap-8 rounded-xl px-6 py-10 text-ink sm:px-10 lg:grid-cols-2">
      <div>
        <h1 className="text-2xl font-bold tracking-[-0.02em]">Start with a case</h1>
        <p className="mt-3 max-w-[52ch] text-base text-soft">
          A case holds the evidence you collect, the people and events in it, and what you make of
          it all. Obscura points out where the records disagree.
        </p>
        <div className="mt-6 flex flex-wrap gap-2.5">
          <Button
            variant="primary"
            leftIcon={<Plus className="h-4 w-4" />}
            onClick={() => setCreateOpen(true)}
          >
            Create a case
          </Button>
          <Button leftIcon={<Compass className="h-4 w-4" />} loading={busy} onClick={onExample}>
            Look around an example
          </Button>
        </div>
      </div>
      <CameraObscuraDrawing className="w-full" />
    </section>
  );
}

export function HomePage() {
  const navigate = useNavigate();
  const setCreateOpen = useUiStore((s) => s.setCreateInvestigationOpen);
  const example = useExampleCase();
  const [data, setData] = useState<HomeData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmStartOver, setConfirmStartOver] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      const [summary, conflicts] = await Promise.all([
        api.dashboard.get(),
        api.analysis.listInconsistencies({ status: 'unresolved' }),
      ]);
      conflicts.sort(
        (a, b) => SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity),
      );
      setData({ summary, conflicts });
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Try again in a moment.');
    }
  }, []);

  useEffect(() => {
    void load();
    const reload = () => void load();
    window.addEventListener('obscura:data-mutated', reload);
    return () => window.removeEventListener('obscura:data-mutated', reload);
  }, [load]);

  if (error) {
    return (
      <div className="mx-auto max-w-[1280px]">
        <h1 className="mb-4 text-xl font-bold">Home</h1>
        <LoadError message={error} onRetry={() => void load()} />
      </div>
    );
  }
  if (!data) return <LoadingLine>Opening your cases</LoadingLine>;

  const { summary, conflicts } = data;
  const cases = summary.recentInvestigations;
  const latest = cases.find((c) => !c.isDemo) ?? cases[0];
  const exampleCase = cases.find((c) => c.isDemo);

  if (!latest) {
    return (
      <div className="mx-auto max-w-[1280px]">
        <Welcome busy={example.busy} onExample={() => void example.open()} />
      </div>
    );
  }

  const others = cases.filter((c) => c.id !== latest.id);

  return (
    <div className="mx-auto max-w-[1280px] space-y-6">
      <section className="print-blue print-grid grid overflow-hidden rounded-xl text-ink lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
        <div className="flex flex-col px-6 py-7 sm:px-8 sm:py-8">
          <h1 dir="auto" className="text-2xl font-bold tracking-[-0.02em]">
            {latest.title}
          </h1>
          <p dir="auto" className="mt-3 line-clamp-4 max-w-[60ch] text-sm text-soft">
            {latest.objectives || latest.description || 'This case has no description yet.'}
          </p>
          <div className="mt-6 flex flex-wrap items-center gap-2.5">
            <Button variant="primary" onClick={() => navigate(`/investigations/${latest.id}`)}>
              Open case
            </Button>
            <Button
              onClick={() =>
                navigate(
                  latest.evidenceCount === 0
                    ? `/evidence?investigationId=${latest.id}`
                    : `/graph?investigationId=${latest.id}`,
                )
              }
            >
              {latest.evidenceCount === 0 ? 'Add evidence' : 'See connections'}
            </Button>
          </div>
          <p className="mt-auto pt-6 text-xs text-soft">
            Last changed {formatRelativeTime(latest.updatedAt)}
          </p>
        </div>
        <div className="flex min-h-40 items-center px-4 pb-5 lg:py-5 lg:pr-6">
          <MiniMap caseId={latest.id} className="h-auto w-full" />
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Panel
          noPadding
          title={conflicts.length > 0 ? 'Records that disagree' : 'No open conflicts'}
          actions={
            conflicts.length > 5 && (
              <span className="text-xs tabular-nums text-soft">
                Showing 5 of {conflicts.length}
              </span>
            )
          }
        >
          {conflicts.length === 0 ? (
            <p className="px-4 pb-5 text-xs text-soft sm:px-5">
              When records contradict each other, they are listed here for you to settle.
            </p>
          ) : (
            <ul>
              {conflicts.slice(0, 5).map((c) => (
                <li key={c.id} className="border-t border-line">
                  <Link
                    to={`/analysis?investigationId=${c.investigationId}&conflict=${c.id}`}
                    className="row-pad flex items-start gap-3 px-4 transition-colors hover:bg-ground sm:px-5"
                  >
                    <span className="min-w-0 flex-1">
                      <span dir="auto" className="line-clamp-2 text-sm font-medium">
                        {c.summary}
                      </span>
                      <span dir="auto" className="mt-0.5 block truncate text-xs text-soft">
                        {c.investigationTitle}
                      </span>
                    </span>
                    <Badge tone={severityTone(c.severity)}>{SEVERITY_LABELS[c.severity]}</Badge>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel noPadding title="Latest evidence">
          {summary.recentEvidence.length === 0 ? (
            <p className="px-4 pb-5 text-xs text-soft sm:px-5">
              Files and records appear here as you add them.
            </p>
          ) : (
            <ul>
              {summary.recentEvidence.slice(0, 5).map((e) => (
                <li key={e.id} className="border-t border-line">
                  <Link
                    to={`/evidence?investigationId=${e.investigationId}&evidenceId=${e.id}`}
                    className="row-pad block px-4 transition-colors hover:bg-ground sm:px-5"
                  >
                    <span dir="auto" className="block truncate text-sm font-medium">
                      {e.title}
                    </span>
                    <span className="block truncate text-xs text-soft">
                      {formatCategoryLabel(e.evidenceType)}, added{' '}
                      {formatRelativeTime(e.importedAt)}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel
          noPadding
          title="Other cases"
          actions={
            <Button
              size="xs"
              leftIcon={<Plus className="h-3.5 w-3.5" />}
              onClick={() => setCreateOpen(true)}
            >
              New case
            </Button>
          }
        >
          <ul>
            {others.map((c) => (
              <li key={c.id} className="border-t border-line">
                <Link
                  to={`/investigations/${c.id}`}
                  className="row-pad flex items-center gap-3 px-4 transition-colors hover:bg-ground sm:px-5"
                >
                  <span className="min-w-0 flex-1">
                    <span dir="auto" className="block truncate text-sm font-medium">
                      {c.title}
                    </span>
                    <span className="block truncate text-xs text-soft">
                      {plural(c.evidenceCount, 'item')} of evidence,{' '}
                      {plural(c.unresolvedInconsistencyCount, 'open conflict')}
                    </span>
                  </span>
                  <Badge tone={c.isDemo ? 'violet' : statusTone(c.status)}>
                    {c.isDemo ? 'Example' : STATUS_LABELS[c.status]}
                  </Badge>
                </Link>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap items-center gap-2 border-t border-line px-4 py-4 sm:px-5">
            <p className="mr-auto max-w-[46ch] text-xs text-soft">
              {exampleCase
                ? 'The example case has a short tour of what Obscura can do.'
                : 'New to Obscura? A made-up example case shows how it works.'}
            </p>
            <Button
              size="xs"
              leftIcon={<Compass className="h-3.5 w-3.5" />}
              loading={example.busy}
              onClick={() => void example.open()}
            >
              Take the tour
            </Button>
            {exampleCase && (
              <Button
                size="xs"
                variant="ghost"
                leftIcon={<RotateCcw className="h-3.5 w-3.5" />}
                disabled={example.busy}
                onClick={() => setConfirmStartOver(true)}
              >
                Start example over
              </Button>
            )}
          </div>
        </Panel>

        <Panel
          noPadding
          title="Recent activity"
          actions={
            <Link
              to="/activity"
              className="inline-flex h-8 items-center gap-1 text-xs font-medium text-accent hover:underline"
            >
              See all
              <ArrowRight aria-hidden="true" className="h-3.5 w-3.5" />
            </Link>
          }
        >
          <div className="border-t border-line">
            {summary.recentActivity.slice(0, 5).map((event) => (
              <AuditEventRow key={event.id} event={event} />
            ))}
          </div>
        </Panel>
      </div>

      <ConfirmDialog
        open={confirmStartOver}
        onClose={() => setConfirmStartOver(false)}
        onConfirm={async () => {
          if (await example.startOver()) setConfirmStartOver(false);
        }}
        loading={example.busy}
        title="Start the example over?"
        description={START_OVER_TEXT}
        confirmLabel="Start over"
      />
    </div>
  );
}
