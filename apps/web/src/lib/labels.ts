export {
  ASSESSMENT_LABELS,
  CONFIDENCE_LABELS,
  DECISION_LABELS,
  RELATION_LABELS,
  RELIABILITY_LABELS,
  STANCE_LABELS,
  THEORY_STATUS_LABELS,
} from '@obscura/shared';

export const labelOptions = <K extends string>(labels: Record<K, string>) =>
  (Object.entries(labels) as Array<[K, string]>).map(([value, label]) => ({ value, label }));

/** For text typed as "one, two, three". */
export const splitList = (raw: string): string[] =>
  raw
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
