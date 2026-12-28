import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AUDIT_ACTION_TYPES, type AuditEventRecord, type PaginatedResult } from '@obscura/shared';
import { PageHeader, Panel, Select } from '@obscura/ui';
import { api, ApiClientError } from '../api/client.js';
import { AuditEventRow } from '../components/AuditEventRow.js';
import { LoadError, LoadingLine } from '../components/CaseSection.js';
import { Pager } from '../components/Pager.js';
import { SearchBox } from '../components/RecordList.js';
import { ACTION_LABELS } from '../lib/presenters.js';
import { useCaseStore } from '../stores/case-store.js';

const ACTION_OPTIONS = [
  { value: '', label: 'Every kind of change' },
  ...AUDIT_ACTION_TYPES.map((value) => ({ value, label: ACTION_LABELS[value] })),
];

export function ActivityLogPage() {
  const [params, setParams] = useSearchParams();
  const caseId = params.get('investigationId') ?? '';
  const cases = useCaseStore((s) => s.cases);
  const [data, setData] = useState<PaginatedResult<AuditEventRecord> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [actionType, setActionType] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  const load = useCallback(async () => {
    try {
      const res = await api.audit.list({
        investigationId: caseId || undefined,
        actionType: actionType || undefined,
        search: search.trim() || undefined,
        page,
        pageSize: 25,
      });
      setData(res);
      setError(null);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Try again in a moment.');
    }
  }, [actionType, caseId, page, search]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 150);
    window.addEventListener('obscura:data-mutated', load);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('obscura:data-mutated', load);
    };
  }, [load]);

  return (
    <div className="mx-auto max-w-[1080px] space-y-5">
      <PageHeader
        title="Activity"
        description="Everything that was added, changed or deleted, newest first. This record cannot be edited."
      />
      <div className="grid gap-2 sm:grid-cols-3">
        <SearchBox
          label="Find in the activity"
          value={search}
          onChange={(value) => {
            setPage(1);
            setSearch(value);
          }}
        />
        <Select
          aria-label="Case"
          value={caseId}
          options={[
            { value: '', label: 'Every case' },
            ...cases.map((c) => ({ value: c.id, label: c.title })),
          ]}
          onChange={(value) => {
            setPage(1);
            setParams(value ? { investigationId: value } : {});
          }}
        />
        <Select
          aria-label="Kind of change"
          value={actionType}
          options={ACTION_OPTIONS}
          onChange={(value) => {
            setPage(1);
            setActionType(value);
          }}
        />
      </div>

      {error && <LoadError message={error} onRetry={() => void load()} />}
      {!data && !error && <LoadingLine>Loading activity</LoadingLine>}
      {data && data.items.length === 0 && (
        <p className="py-8 text-sm text-soft">Nothing matches these filters.</p>
      )}
      {data && data.items.length > 0 && (
        <Panel noPadding>
          {data.items.map((event) => (
            <AuditEventRow key={event.id} event={event} />
          ))}
          <Pager page={data.page} totalPages={data.totalPages} onPage={setPage} />
        </Panel>
      )}
    </div>
  );
}
