import { describe, expect, it } from 'vitest';
import {
  buildExcerpt,
  createInvestigationSchema,
  deduplicateTags,
  deterministicTagColor,
  normalizeTagName,
  registerSchema,
  updateInvestigationSchema,
} from './index.js';

describe('@obscura/shared validators', () => {
  it('validates and normalizes registration inputs', () => {
    const parsed = registerSchema.parse({
      email: '  Analyst@Obscura.local ',
      displayName: '  Elena Vance  ',
      password: 'strong-passphrase-2026',
    });
    expect(parsed.email).toBe('analyst@obscura.local');
    expect(parsed.displayName).toBe('Elena Vance');
  });

  it('rejects weak passwords shorter than 10 characters', () => {
    const res = registerSchema.safeParse({
      email: 'analyst@obscura.local',
      displayName: 'Elena',
      password: 'short',
    });
    expect(res.success).toBe(false);
  });

  it('rejects empty update payloads for investigations', () => {
    const res = updateInvestigationSchema.safeParse({});
    expect(res.success).toBe(false);
  });

  it('applies defaults on investigation creation', () => {
    const parsed = createInvestigationSchema.parse({
      title: 'Operation Meridian',
    });
    expect(parsed.category).toBe('general');
    expect(parsed.status).toBe('active');
    expect(parsed.priority).toBe('medium');
    expect(parsed.progress).toBe(0);
    expect(parsed.tags).toEqual([]);
  });
});

describe('@obscura/shared utilities', () => {
  it('deduplicates tags case-insensitively while preserving first casing', () => {
    expect(deduplicateTags(['OSINT', ' osint ', 'Financial', 'financial'])).toEqual([
      'OSINT',
      'Financial',
    ]);
    expect(normalizeTagName('  Wire   Transfer ')).toBe('wire transfer');
  });

  it('assigns deterministic colors for equivalent tag names', () => {
    expect(deterministicTagColor('OSINT')).toBe(deterministicTagColor('  osint '));
  });

  it('builds query-centered excerpts for long text', () => {
    const text = `${'A'.repeat(120)} target_token ${'B'.repeat(120)}`;
    const excerpt = buildExcerpt(text, 'target_token', 60);
    expect(excerpt).toContain('target_token');
    expect(excerpt.startsWith('…')).toBe(true);
    expect(excerpt.endsWith('…')).toBe(true);
  });
});
