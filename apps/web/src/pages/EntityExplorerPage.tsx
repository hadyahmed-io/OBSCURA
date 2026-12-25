import { useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { PageHeader } from '@obscura/ui';
import { EntityExplorerView } from '../components/graph/EntityExplorerView.js';
import { useUiStore } from '../stores/ui-store.js';

export function EntityExplorerPage() {
  const [params] = useSearchParams();
  const initialInvestigationId = params.get('investigationId') ?? undefined;
  const setActiveContext = useUiStore((s) => s.setActiveInvestigationContext);

  useEffect(() => {
    if (!initialInvestigationId) {
      setActiveContext(null);
    }
  }, [initialInvestigationId, setActiveContext]);

  return (
    <div className="space-y-5 max-w-[1440px] mx-auto">
      <PageHeader
        title="Entity Explorer"
        scope={initialInvestigationId ? 'case' : 'global'}
        scopeLabel={initialInvestigationId ? 'Filtered to Case' : 'All Investigations'}
        description="Structured directory of people, organizations, locations, vehicles, devices, accounts, documents, and claims with aliases, provenance links, and graph focus."
      />

      <EntityExplorerView initialInvestigationId={initialInvestigationId} />
    </div>
  );
}
