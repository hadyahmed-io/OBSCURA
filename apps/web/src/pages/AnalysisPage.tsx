import { AnalysisWorkspaceView } from '../components/analysis/AnalysisWorkspaceView.js';
import { CaseSection } from '../components/CaseSection.js';

export function AnalysisPage() {
  return (
    <CaseSection
      title="Conflicts"
      description="Records that disagree with each other. A conflict is a question to settle, not proof that either record is wrong."
    >
      {(caseId) => <AnalysisWorkspaceView key={caseId} investigationId={caseId} />}
    </CaseSection>
  );
}
