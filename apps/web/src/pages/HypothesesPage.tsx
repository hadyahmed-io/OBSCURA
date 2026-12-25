import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Plus, Scale } from 'lucide-react';
import type { InvestigationSummary } from '@obscura/shared';
import { Button, EmptyState, PageHeader, Select, type SelectOption } from '@obscura/ui';
import { api } from '../api/client.js';
import { HypothesesWorkspaceView } from '../components/hypotheses/HypothesesWorkspaceView.js';
import { useUiStore } from '../stores/ui-store.js';

export function HypothesesPage() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const setCreateOpen = useUiStore((s) => s.setCreateInvestigationOpen);
  const setActiveContext = useUiStore((s) => s.setActiveInvestigationContext);

  const [investigations, setInvestigations] = useState<InvestigationSummary[]>([]);
  const [loading, setLoading] = useState(true);

  const selectedInvId = params.get('investigationId') ?? investigations[0]?.id ?? '';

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
      .then((res) => setInvestigations(res.items))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    const active = investigations.find((i) => i.id === selectedInvId);
    if (active) setActiveContext({ id: active.id, title: active.title });
    else setActiveContext(null);
  }, [investigations, selectedInvId, setActiveContext]);

  return (
    <div className="space-y-5 max-w-[1440px] mx-auto">
      <PageHeader
        title="Hypotheses"
        scope="case"
        scopeLabel="Structured ACH Evaluation"
        description="Formulate competing explanations with explicit assumptions, open questions, and revision history, and evaluate diagnostic evidence without fabricated probability scores."
        actions={
          investigations.length > 0 ? (
            <>
              <div className="w-72">
                <Select
                  aria-label="Select investigation hypotheses"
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
          icon={<Scale className="h-5 w-5" />}
          title="No investigation available for hypothesis evaluation"
          description="Create an investigation first to record hypotheses and compare competing explanations across diagnostic evidence."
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
        <HypothesesWorkspaceView key={selectedInvId} investigationId={selectedInvId} />
      )}
    </div>
  );
}
