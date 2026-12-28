import { CaseSection } from '../components/CaseSection.js';
import { EntityExplorerView } from '../components/graph/EntityExplorerView.js';

export function EntityExplorerPage() {
  return (
    <CaseSection
      title="People and things"
      description="Everyone and everything the case mentions: people, organisations, places, vehicles, devices and accounts."
    >
      {(caseId) => <EntityExplorerView key={caseId} investigationId={caseId} />}
    </CaseSection>
  );
}
