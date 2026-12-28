import { CaseSection } from '../components/CaseSection.js';
import { TimelineExplorerView } from '../components/timeline/TimelineExplorerView.js';

export function TimelinePage() {
  return (
    <CaseSection
      title="Timeline"
      description="Events from every source in one order, whatever time zone they were recorded in."
    >
      {(caseId) => <TimelineExplorerView key={caseId} investigationId={caseId} />}
    </CaseSection>
  );
}
