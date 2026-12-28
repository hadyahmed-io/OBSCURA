import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ChevronRight, Pencil } from 'lucide-react';
import { formatCategoryLabel, type InvestigationDetail } from '@obscura/shared';
import { Badge, Button, cn, EpistemicBadge, Panel, ProgressBar } from '@obscura/ui';
import { api, ApiClientError } from '../api/client.js';
import { AuditEventRow } from '../components/AuditEventRow.js';
import { useCaseActions } from '../components/CaseActions.js';
import { CaseNotes } from '../components/CaseNotes.js';
import { LoadError, LoadingLine } from '../components/CaseSection.js';
import { Tabs } from '../components/RecordList.js';
import {
  formatLocalTimestamp,
  formatRelativeTime,
  PRIORITY_LABELS,
  priorityTone,
  STATUS_LABELS,
  statusTone,
} from '../lib/presenters.js';
import { useUiStore } from '../stores/ui-store.js';

type Tab = 'overview' | 'notes' | 'history';

function Text({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="text-base font-semibold">{title}</h2>
      <p dir="auto" className="mt-1.5 max-w-[75ch] text-sm whitespace-pre-wrap">
        {children}
      </p>
    </section>
  );
}

function Contents({ detail }: { detail: InvestigationDetail }) {
  const rows: Array<[label: string, path: string, count: number | null]> = [
    ['Evidence', '/evidence', detail.evidenceCount],
    ['People and things', '/entities', detail.entityCount],
    ['Connections', '/graph', null],
    ['Timeline', '/timeline', detail.eventCount],
    ['Conflicts to settle', '/analysis', detail.unresolvedInconsistencyCount],
    ['Theories', '/hypotheses', detail.hypothesisCount],
    ['Report', '/reports', null],
  ];
  return (
    <Panel noPadding title="In this case">
      <ul>
        {rows.map(([label, path, count]) => (
          <li key={path} className="border-t border-line">
            <Link
              to={`${path}?investigationId=${detail.id}`}
              className="row-pad flex items-center gap-3 px-4 text-sm transition-colors hover:bg-ground sm:px-5"
            >
              <span className="flex-1 font-medium">{label}</span>
              {count !== null && (
                <span
                  className={cn(
                    'tabular-nums',
                    path === '/analysis' && count > 0 ? 'font-semibold text-bad' : 'text-soft',
                  )}
                >
                  {count}
                </span>
              )}
              <ChevronRight aria-hidden="true" className="h-4 w-4 text-faint" />
            </Link>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

export function InvestigationWorkspacePage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const setActive = useUiStore((s) => s.setActiveInvestigationContext);
  const [detail, setDetail] = useState<InvestigationDetail | null>(null);
  const [error, setError] = useState<ApiClientError | Error | null>(null);

  const asked = params.get('tab');
  const tab: Tab = asked === 'notes' || asked === 'history' ? asked : 'overview';
  const openTab = (next: Tab) => setParams(next === 'overview' ? {} : { tab: next });

  const load = useCallback(async () => {
    if (!id) return;
    try {
      const res = await api.investigations.get(id);
      setDetail(res);
      setError(null);
      setActive({ id: res.id, title: res.title });
    } catch (err) {
      setError(err instanceof Error ? err : new Error('Try again in a moment.'));
      if (err instanceof ApiClientError && err.status === 404) setActive(null);
    }
  }, [id, setActive]);

  useEffect(() => {
    setDetail(null);
    setError(null);
    void load();
  }, [load]);

  useEffect(() => {
    const onMutated = () => void load();
    window.addEventListener('obscura:data-mutated', onMutated);
    return () => window.removeEventListener('obscura:data-mutated', onMutated);
  }, [load]);

  const actions = useCaseActions({
    onChanged: () => void load(),
    onDeleted: () => navigate('/investigations'),
  });

  if (!detail) {
    if (!error) return <LoadingLine>Opening the case</LoadingLine>;
    if (error instanceof ApiClientError && error.status === 404) {
      return (
        <div className="mx-auto max-w-[1280px]">
          <h1 className="text-xl font-bold">This case is not here</h1>
          <p className="mt-2 text-sm text-soft">It may have been deleted, or the link is wrong.</p>
          <Button className="mt-4" onClick={() => navigate('/investigations')}>
            See all cases
          </Button>
        </div>
      );
    }
    return (
      <div className="mx-auto max-w-[1280px]">
        <LoadError message={error.message} onRetry={() => void load()} />
      </div>
    );
  }

  const tabs: Array<[Tab, string]> = [
    ['overview', 'Overview'],
    ['notes', detail.notes.length > 0 ? `Notes (${detail.notes.length})` : 'Notes'],
    ['history', 'History'],
  ];

  return (
    <div className="mx-auto max-w-[1280px] space-y-6">
      <header>
        <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
          <h1
            dir="auto"
            className="max-w-[34ch] min-w-0 text-2xl font-bold tracking-[-0.02em] break-words"
          >
            {detail.title}
          </h1>
          <div className="flex items-center gap-1.5">
            <Button
              size="sm"
              leftIcon={<Pencil className="h-4 w-4" />}
              onClick={() => actions.edit(detail)}
            >
              Edit details
            </Button>
            {actions.menu(detail, { includeEdit: false })}
          </div>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {detail.isDemo && <Badge tone="violet">Example, all made up</Badge>}
          <Badge tone={statusTone(detail.status)}>{STATUS_LABELS[detail.status]}</Badge>
          <Badge tone={priorityTone(detail.priority)}>{PRIORITY_LABELS[detail.priority]}</Badge>
          <Badge>{formatCategoryLabel(detail.category)}</Badge>
          <span className="text-xs text-soft">
            Started {formatLocalTimestamp(detail.createdAt)}, changed{' '}
            {formatRelativeTime(detail.updatedAt)}
          </span>
        </div>
      </header>

      <Tabs label="Case" panelId="case-tab" value={tab} tabs={tabs} onChange={openTab} />

      <div id="case-tab" role="tabpanel" aria-labelledby={`case-tab-${tab}`}>
        {/* Kept in place while hidden, so a half-written note survives a look at another tab. */}
        <div hidden={tab !== 'notes'}>
          <CaseNotes key={detail.id} detail={detail} onChanged={load} />
        </div>

        {tab === 'overview' && (
          <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
            <div className="space-y-7">
              <Text title="What happened">
                {detail.description || (
                  <span className="text-soft">
                    Nothing written yet. Use Edit details to say what this case is about.
                  </span>
                )}
              </Text>
              <Text title="What we want to find out">
                {detail.objectives || <span className="text-soft">Nothing written yet.</span>}
              </Text>
              {detail.notes.length > 0 && (
                <section>
                  <div className="flex items-center justify-between gap-3">
                    <h2 className="text-base font-semibold">Latest notes</h2>
                    <Button size="xs" variant="ghost" onClick={() => openTab('notes')}>
                      All notes
                    </Button>
                  </div>
                  <ul className="mt-1">
                    {detail.notes.slice(0, 3).map((note) => (
                      <li key={note.id} className="border-t border-line py-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h3 dir="auto" className="text-sm font-semibold">
                            {note.title}
                          </h3>
                          <EpistemicBadge category={note.epistemicLabel} />
                        </div>
                        <p dir="auto" className="mt-1 line-clamp-2 max-w-[75ch] text-sm text-soft">
                          {note.content}
                        </p>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </div>
            <div className="space-y-6">
              <Contents detail={detail} />
              <div>
                <h2 className="text-sm font-semibold">How far along</h2>
                <ProgressBar className="mt-2" label="How far along" value={detail.progress} />
              </div>
              {detail.tags.length > 0 && (
                <div>
                  <h2 className="text-sm font-semibold">Tags</h2>
                  <ul className="mt-2 flex flex-wrap gap-1.5">
                    {detail.tags.map((tag) => (
                      <li key={tag.id}>
                        <Link
                          to={`/investigations?tag=${encodeURIComponent(tag.name)}`}
                          className="inline-flex h-7 items-center rounded-md bg-raised px-2.5 text-xs text-soft hover:text-ink"
                        >
                          {tag.name}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </div>
        )}

        {tab === 'history' && (
          <Panel
            noPadding
            title="Latest changes"
            actions={
              <Link
                to={`/activity?investigationId=${detail.id}`}
                className="inline-flex h-8 items-center text-xs font-medium text-accent hover:underline"
              >
                See the full history
              </Link>
            }
          >
            <div className="border-t border-line">
              {detail.recentActivity.map((event) => (
                <AuditEventRow key={event.id} event={event} showCase={false} />
              ))}
            </div>
          </Panel>
        )}
      </div>

      {actions.dialogs}
    </div>
  );
}
