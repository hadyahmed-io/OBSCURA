import type { AffectedRecordRef, SearchRecordType } from '@obscura/shared';

/** The address that opens one record inside its case. */
export function recordLink(
  type: AffectedRecordRef['recordType'] | SearchRecordType,
  caseId: string,
  id: string,
): string {
  switch (type) {
    case 'investigation':
      return `/investigations/${caseId}`;
    case 'evidence':
      return `/evidence?investigationId=${caseId}&evidenceId=${id}`;
    case 'entity':
      return `/entities?investigationId=${caseId}&entityId=${id}`;
    case 'event':
      return `/timeline?investigationId=${caseId}&eventId=${id}`;
    case 'relationship':
      return `/graph?investigationId=${caseId}&connection=${id}`;
    case 'hypothesis':
      return `/hypotheses?investigationId=${caseId}&theory=${id}`;
    default:
      return `/investigations/${caseId}?tab=notes`;
  }
}
