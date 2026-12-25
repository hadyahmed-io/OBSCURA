import { useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { PageHeader } from '@obscura/ui';
import { EvidenceRepositoryView } from '../components/evidence/EvidenceRepositoryView.js';
import { useUiStore } from '../stores/ui-store.js';

export function EvidenceRepositoryPage() {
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
        title="Evidence Repository"
        scope={initialInvestigationId ? 'case' : 'global'}
        scopeLabel={initialInvestigationId ? 'Filtered to Case' : 'All Investigations'}
        description="Import, verify SHA-256 integrity, inspect derived extracts, and link digital evidence. Original uploaded bytes are preserved immutably separately from parsed text and analyst notes."
      />

      <EvidenceRepositoryView initialInvestigationId={initialInvestigationId} />
    </div>
  );
}
