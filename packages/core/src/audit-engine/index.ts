import type { AuditActionType, AuditTargetType } from '@obscura/shared';

const SENSITIVE_KEY_PATTERNS = [
  'password',
  'passwordhash',
  'token',
  'tokenhash',
  'csrftoken',
  'secret',
  'apikey',
  'authorization',
  'cookie',
] as const;

export interface FieldChange {
  field: string;
  before: unknown;
  after: unknown;
}

export interface AuditEntryInput {
  investigationId?: string | null;
  actorId?: string | null;
  actionType: AuditActionType;
  targetType: AuditTargetType;
  targetId: string;
  beforeState?: Record<string, unknown> | null;
  afterState?: Record<string, unknown> | null;
  metadata?: Record<string, unknown>;
}

export interface PreparedAuditEntry {
  investigationId: string | null;
  actorId: string | null;
  actionType: AuditActionType;
  targetType: AuditTargetType;
  targetId: string;
  beforeState: Record<string, unknown> | null;
  afterState: Record<string, unknown> | null;
  metadata: Record<string, unknown>;
  changedFields: string[];
}

function isSensitiveKey(key: string): boolean {
  const normalized = key.toLowerCase().replace(/[^a-z0-9]/g, '');
  return SENSITIVE_KEY_PATTERNS.some((pattern) => normalized.includes(pattern));
}

function sanitizeValue(value: unknown, depth = 0): unknown {
  if (depth > 8) {
    return '[TRUNCATED]';
  }
  if (value === null || value === undefined) {
    return null;
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeValue(item, depth + 1));
  }
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const clean: Record<string, unknown> = {};
    for (const [key, nested] of Object.entries(record)) {
      if (isSensitiveKey(key)) {
        clean[key] = '[REDACTED]';
      } else {
        clean[key] = sanitizeValue(nested, depth + 1);
      }
    }
    return clean;
  }
  if (typeof value === 'bigint') {
    return value.toString();
  }
  return value;
}

export function sanitizeAuditSnapshot(
  snapshot: Record<string, unknown> | null | undefined,
): Record<string, unknown> | null {
  if (!snapshot) {
    return null;
  }
  return sanitizeValue(snapshot, 0) as Record<string, unknown>;
}

function deepEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) {
    return true;
  }
  if (typeof a !== typeof b || a === null || b === null) {
    return false;
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) {
      return false;
    }
    for (let i = 0; i < a.length; i += 1) {
      if (!deepEqual(a[i], b[i])) {
        return false;
      }
    }
    return true;
  }
  if (typeof a === 'object' && typeof b === 'object' && !Array.isArray(a) && !Array.isArray(b)) {
    const aKeys = Object.keys(a as Record<string, unknown>);
    const bKeys = Object.keys(b as Record<string, unknown>);
    if (aKeys.length !== bKeys.length) {
      return false;
    }
    for (const key of aKeys) {
      if (
        !Object.prototype.hasOwnProperty.call(b, key) ||
        !deepEqual((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key])
      ) {
        return false;
      }
    }
    return true;
  }
  return false;
}

/**
 * Computes field-level differences between two sanitized state snapshots.
 * Complexity: O(K) over total keys K (recursive on nested values).
 */
export function computeAuditDiff(
  beforeState: Record<string, unknown> | null | undefined,
  afterState: Record<string, unknown> | null | undefined,
): FieldChange[] {
  const cleanBefore = sanitizeAuditSnapshot(beforeState) ?? {};
  const cleanAfter = sanitizeAuditSnapshot(afterState) ?? {};
  const allKeys = new Set([...Object.keys(cleanBefore), ...Object.keys(cleanAfter)]);
  const changes: FieldChange[] = [];

  for (const field of Array.from(allKeys).sort()) {
    const before = cleanBefore[field] ?? null;
    const after = cleanAfter[field] ?? null;
    if (!deepEqual(before, after)) {
      changes.push({ field, before, after });
    }
  }
  return changes;
}

/**
 * Produces a canonical, redacted audit entry ready for immutable persistence.
 */
export function prepareAuditEntry(input: AuditEntryInput): PreparedAuditEntry {
  const beforeState = sanitizeAuditSnapshot(input.beforeState);
  const afterState = sanitizeAuditSnapshot(input.afterState);
  const diff = computeAuditDiff(beforeState, afterState);
  const sanitizedMetadata = sanitizeAuditSnapshot(input.metadata ?? {}) ?? {};

  return {
    investigationId: input.investigationId ?? null,
    actorId: input.actorId ?? null,
    actionType: input.actionType,
    targetType: input.targetType,
    targetId: input.targetId,
    beforeState,
    afterState,
    metadata: {
      ...sanitizedMetadata,
      changedFields: diff.map((d) => d.field),
    },
    changedFields: diff.map((d) => d.field),
  };
}
