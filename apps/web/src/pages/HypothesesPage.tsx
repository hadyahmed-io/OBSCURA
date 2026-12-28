import { CaseSection } from '../components/CaseSection.js';
import { HypothesesWorkspaceView } from '../components/hypotheses/HypothesesWorkspaceView.js';

export function HypothesesPage() {
  return (
    <CaseSection
      title="Theories"
      description="The possible explanations, what each one takes for granted, and the evidence for and against it."
    >
      {(caseId) => <HypothesesWorkspaceView key={caseId} investigationId={caseId} />}
    </CaseSection>
  );
}
