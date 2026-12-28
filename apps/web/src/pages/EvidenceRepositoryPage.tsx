import { CaseSection } from '../components/CaseSection.js';
import { EvidenceRepositoryView } from '../components/evidence/EvidenceRepositoryView.js';

export function EvidenceRepositoryPage() {
  return (
    <CaseSection
      title="Evidence"
      description="Files and written records. Originals are kept exactly as they were added."
    >
      {(caseId) => <EvidenceRepositoryView key={caseId} investigationId={caseId} />}
    </CaseSection>
  );
}
