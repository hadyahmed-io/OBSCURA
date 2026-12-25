import { useCallback, useEffect, useMemo, useState } from 'react';
import { History, Lock, RefreshCw, Search } from 'lucide-react';
import {
  AUDIT_ACTION_TYPES,
  formatActionLabel,
  type AuditEventRecord,
  type InvestigationSummary,
  type PaginatedResult,
} from '@obscura/shared';
import {
  Button,
  EmptyState,
  Input,
  NoticeBanner,
  PageHeader,
  Panel,
  Select,
  VirtualList,
  type SelectOption,
} from '@obscura/ui';
import { api, ApiClientError } from '../api/client.js';
import { AuditEventRow } from '../components/AuditEventRow.js';
import { useUiStore } from '../stores/ui-store.js';

export function ActivityLogPage() {
  const setActiveContext = useUiStore((s) => s.setActiveInvestigationContext);
  const [data, setData] = useState<PaginatedResult<AuditEventRecord> | null>(null);
  const [investigations, setInvestigations] = useState<InvestigationSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [investigationId, setInvestigationId] = useState('');
  const [actionType, setActionType] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  const invOptions = useMemo<SelectOption[]>(
    () => [
      { value: '', label: 'All Investigations' },
      ...investigations.map((i) => ({ value: i.id, label: i.title })),
    ],
    [investigations],
  );

  const actionOptions = useMemo<SelectOption[]>(
    () => [
      { value: '', label: 'All Action Types' },
      ...AUDIT_ACTION_TYPES.map((type) => ({
        value: type,
        label: formatActionLabel(type),
      })),
    ],
    [],
  );

  useEffect(() => {
    api.investigations
      .list({ status: 'all', pageSize: 100 })
      .then((res) => setInvestigations(res.items))
      .catch(() => {});
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.audit.list({
        investigationId: investigationId || undefined,
        actionType: actionType || undefined,
        search: search.trim() || undefined,
        page,
        pageSize: 25,
      });
      setData(res);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to load audit events.');
    } finally {
      setLoading(false);
    }
  }, [investigationId, actionType, search, page]);

  useEffect(() => {
    setActiveContext(null);
    void load();
  }, [load, setActiveContext]);

  useEffect(() => {
    const onMutated = () => void load();
    window.addEventListener('obscura:data-mutated', onMutated);
    return () => window.removeEventListener('obscura:data-mutated', onMutated);
  }, [load]);

  return (
    <div className="space-y-5 max-w-[1440px] mx-auto">
      <PageHeader
        title="Activity Log"
        scope="global"
        scopeLabel="Read-Only Audit Trail"
        description="Chronological append-only ledger of evidence imports, graph edits, analyses, and analyst interpretations across your workspace."
        actions={
          <Button
            variant="secondary"
            size="sm"
            leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
            loading={loading}
            onClick={() => void load()}
          >
            Refresh
          </Button>
        }
      />

      <NoticeBanner
        tone="info"
        title="Append-Only System History"
        icon={<Lock className="h-4 w-4" />}
      >
        Audit entries are recorded automatically by the server and cannot be edited or deleted in
        place. Editable investigator notes live inside each investigation workspace and are tracked
        separately from source evidence.
      </NoticeBanner>

      <Panel>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <div className="relative">
            <Search className="h-3.5 w-3.5 text-[#7F8CA2] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <Input
              value={search}
              onChange={(e) => {
                setPage(1);
                setSearch(e.target.value);
              }}
              placeholder="Search action, target ID, or diff metadata…"
              className="pl-8"
            />
          </div>
          <Select
            aria-label="Filter audit events by investigation"
            value={investigationId}
            options={invOptions}
            onChange={(val) => {
              setPage(1);
              setInvestigationId(val);
            }}
          />
          <Select
            aria-label="Filter by audit action type"
            value={actionType}
            options={actionOptions}
            onChange={(val) => {
              setPage(1);
              setActionType(val);
            }}
          />
        </div>
      </Panel>

      {error && (
        <NoticeBanner tone="danger" role="alert">
          {error}
        </NoticeBanner>
      )}

      <Panel
        title={data ? `Audit Events (${data.total})` : 'Audit Events'}
        subtitle="Expand any row with a chevron to inspect redacted before/after snapshots."
        noPadding
      >
        {loading && !data ? (
          <div className="p-6 text-xs text-[#8492A8]">Loading audit log…</div>
        ) : !data || data.items.length === 0 ? (
          <div className="p-5">
            <EmptyState
              compact
              icon={<History className="h-5 w-5" />}
              title="No matching audit records"
              description="Adjust your investigation, action type, or search filters to view recorded audit history."
            />
          </div>
        ) : (
          <>
            <VirtualList
              items={data.items}
              itemHeight={64}
              height={580}
              virtualizeAbove={30}
              aria-label="Audit trail events"
              getKey={(evt) => evt.id}
              renderItem={(evt) => <AuditEventRow event={evt} />}
            />
            {data.totalPages > 1 && (
              <div className="flex items-center justify-between border-t border-[#1E2635] bg-[#0D1118] px-4 py-2.5 text-xs text-[#94A1B6]">
                <span className="font-mono tabular-nums">
                  Page {data.page} of {data.totalPages} ({data.total} total)
                </span>
                <div className="flex items-center gap-2">
                  <Button
                    variant="secondary"
                    size="xs"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                  >
                    Previous
                  </Button>
                  <Button
                    variant="secondary"
                    size="xs"
                    disabled={page >= data.totalPages}
                    onClick={() => setPage((p) => p + 1)}
                  >
                    Next
                  </Button>
                </div>
              </div>
            )}
          </>
        )}
      </Panel>
    </div>
  );
}
