import { describe, expect, it } from 'vitest';
import { computeAuditDiff, prepareAuditEntry, sanitizeAuditSnapshot } from './index.js';

describe('@obscura/core audit-engine', () => {
  it('redacts sensitive credential keys recursively', () => {
    const sanitized = sanitizeAuditSnapshot({
      email: 'lead@obscura.local',
      passwordHash: 'scrypt$secret',
      nested: {
        csrfToken: 'raw-token',
        role: 'investigator',
      },
    });
    expect(sanitized).toEqual({
      email: 'lead@obscura.local',
      passwordHash: '[REDACTED]',
      nested: {
        csrfToken: '[REDACTED]',
        role: 'investigator',
      },
    });
  });

  it('computes deterministic sorted field diffs', () => {
    const diff = computeAuditDiff(
      { title: 'Old Title', status: 'draft', tags: ['a', 'b'] },
      { title: 'New Title', status: 'draft', tags: ['a', 'c'], priority: 'high' },
    );
    expect(diff).toEqual([
      { field: 'priority', before: null, after: 'high' },
      { field: 'tags', before: ['a', 'b'], after: ['a', 'c'] },
      { field: 'title', before: 'Old Title', after: 'New Title' },
    ]);
  });

  it('prepares canonical audit entries with changedFields metadata', () => {
    const entry = prepareAuditEntry({
      investigationId: 'inv-1',
      actorId: 'user-1',
      actionType: 'investigation.updated',
      targetType: 'investigation',
      targetId: 'inv-1',
      beforeState: { progress: 10, status: 'active' },
      afterState: { progress: 45, status: 'active' },
      metadata: { reason: 'milestone', apiKey: 'should-redact' },
    });

    expect(entry.changedFields).toEqual(['progress']);
    expect(entry.metadata).toEqual({
      reason: 'milestone',
      apiKey: '[REDACTED]',
      changedFields: ['progress'],
    });
  });
});
