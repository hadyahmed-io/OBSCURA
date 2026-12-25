import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { GitFork, Plus } from 'lucide-react';
import type { InvestigationSummary } from '@obscura/shared';
import { Button, EmptyState, PageHeader, Select, type SelectOption } from '@obscura/ui';
import { api } from '../api/client.js';
import { GraphExplorerView } from '../components/graph/GraphExplorerView.js';
import { useUiStore } from '../stores/ui-store.js';

export function RelationshipGraphPage() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const setCreateOpen = useUiStore((s) => s.setCreateInvestigationOpen);
  const setActiveContext = useUiStore((s) => s.setActiveInvestigationContext);

  const [investigations, setInvestigations] = useState<InvestigationSummary[]>([]);
  const [loading, setLoading] = useState(true);

  const selectedInvId = params.get('investigationId') ?? investigations[0]?.id ?? '';
  const focusEntityId = params.get('focus');

  const invOptions = useMemo<SelectOption[]>(
    () =>
      investigations.map((i) => ({
        value: i.id,
        label: i.isDemo ? `[Demo] ${i.title}` : i.title,
      })),
    [investigations],
  );

  useEffect(() => {
    setLoading(true);
    api.investigations
      .list({ status: 'non_archived', pageSize: 100 })
      .then((res) => {
        setInvestigations(res.items);
      })
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    const active = investigations.find((i) => i.id === selectedInvId);
    if (active) {
      setActiveContext({ id: active.id, title: active.title });
    } else {
      setActiveContext(null);
    }
  }, [investigations, selectedInvId, setActiveContext]);

  return (
    <div className="space-y-5 max-w-[1440px] mx-auto">
      <PageHeader
        title="Relationship Graph"
        scope="case"
        scopeLabel="Interactive Network Canvas"
        description="Explore typed entities, evidence-backed vs. unverified connections, shortest paths, Brandes betweenness centrality, cycles, and connected components."
        actions={
          investigations.length > 0 ? (
            <>
              <div className="w-72">
                <Select
                  aria-label="Select investigation graph"
                  value={selectedInvId}
                  options={invOptions}
                  onChange={(val) => setParams({ investigationId: val })}
                />
              </div>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => navigate(`/investigations/${selectedInvId}`)}
              >
                Open Workspace
              </Button>
            </>
          ) : undefined
        }
      />

      {loading ? (
        <p className="text-xs text-[#808DA3]">Loading investigations…</p>
      ) : !selectedInvId ? (
        <EmptyState
          compact
          icon={<GitFork className="h-5 w-5" />}
          title="No investigation available for graph mapping"
          description="Create an investigation first to map people, organizations, accounts, and evidence-backed relationships."
          action={
            <Button
              variant="primary"
              size="sm"
              leftIcon={<Plus className="h-3.5 w-3.5" />}
              onClick={() => setCreateOpen(true)}
            >
              Create Investigation
            </Button>
          }
        />
      ) : (
        <GraphExplorerView
          key={selectedInvId}
          investigationId={selectedInvId}
          initialFocusEntityId={focusEntityId}
        />
      )}
    </div>
  );
}
