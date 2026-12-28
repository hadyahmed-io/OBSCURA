import { useSearchParams } from 'react-router-dom';
import { CaseSection } from '../components/CaseSection.js';
import { GraphExplorerView } from '../components/graph/GraphExplorerView.js';

export function RelationshipGraphPage() {
  const [params] = useSearchParams();
  return (
    <CaseSection
      title="Connections"
      description="How the people, places and things in this case are linked, and which evidence backs each link."
    >
      {(caseId) => (
        <GraphExplorerView
          key={caseId}
          investigationId={caseId}
          initialFocusEntityId={params.get('focus')}
          initialConnectionId={params.get('connection')}
        />
      )}
    </CaseSection>
  );
}
