import type { EntityType, RelationshipType } from '@obscura/shared';

export interface EntityVisualSpec {
  readonly color: string;
  readonly bg: string;
  readonly code: string;
  readonly label: string;
}

export const ENTITY_VISUALS: Record<EntityType, EntityVisualSpec> = {
  person: { color: '#658DDB', bg: '#101828', code: 'PER', label: 'Person' },
  organization: { color: '#9874D9', bg: '#181226', code: 'ORG', label: 'Organization' },
  location: { color: '#35B99A', bg: '#0D1E1A', code: 'LOC', label: 'Location' },
  event: { color: '#D9A34B', bg: '#221A0E', code: 'EVT', label: 'Event' },
  document: { color: '#64A8C7', bg: '#101C24', code: 'DOC', label: 'Document' },
  evidence_item: { color: '#35B99A', bg: '#0D1E1D', code: 'EVI', label: 'Evidence' },
  communication: { color: '#7D9CF5', bg: '#13192B', code: 'COM', label: 'Communication' },
  account: { color: '#A78BFA', bg: '#1A142B', code: 'ACC', label: 'Account' },
  vehicle: { color: '#4E9F8B', bg: '#0E1E1B', code: 'VEH', label: 'Vehicle' },
  device: { color: '#9299A8', bg: '#161A24', code: 'DEV', label: 'Device' },
  claim: { color: '#E09152', bg: '#24180E', code: 'CLM', label: 'Claim' },
  hypothesis: { color: '#C6283D', bg: '#220E14', code: 'HYP', label: 'Hypothesis' },
};

export function edgeStrokeColor(type: RelationshipType): string {
  switch (type) {
    case 'SUPPORTS':
      return '#35B99A';
    case 'CONTRADICTS':
      return '#C6283D';
    case 'POSSIBLY_RELATED_TO':
      return '#D9A34B';
    case 'SENT_TO':
    case 'RECEIVED_FROM':
      return '#658DDB';
    case 'WORKED_FOR':
    case 'OWNED_BY':
      return '#9874D9';
    default:
      return '#525B6E';
  }
}

export function formatRelationshipLabel(type: RelationshipType): string {
  return type.replace(/_/g, ' ');
}
