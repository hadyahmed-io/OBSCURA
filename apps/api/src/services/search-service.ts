import { InvertedSearchIndex } from '@obscura/core';
import {
  count,
  entities,
  entityTags,
  eq,
  events,
  evidence,
  evidenceTags,
  extractedContents,
  hypotheses,
  inArray,
  investigationNotes,
  investigations,
  relationships,
  sql,
  tags,
  type ObscuraDatabase,
} from '@obscura/database';
import type {
  EntityType,
  EpistemicLabel,
  EventCategory,
  EvidenceType,
  GlobalSearchQuery,
  GlobalSearchResponse,
  HypothesisStatus,
  InvestigationSummary,
  RankedSearchHit,
  RelationshipType,
  SearchRecordType,
  SearchSuggestionResponse,
} from '@obscura/shared';
import type { AuditService } from './audit-service.js';
import type { InvestigationService } from './investigation-service.js';

interface IndexedRecordMeta {
  recordType: SearchRecordType;
  recordId: string;
  investigationId: string;
  investigationTitle: string;
  title: string;
  subtitle: string;
  timestamp: string;
  entityType?: EntityType;
  aliases?: string[];
  evidenceType?: EvidenceType;
  originalFilename?: string | null;
  eventCategory?: EventCategory;
  startTimestamp?: string | null;
  rawDateText?: string | null;
  location?: string | null;
  relationshipType?: RelationshipType;
  sourceEntityName?: string;
  targetEntityName?: string;
  hypothesisStatus?: HypothesisStatus;
  epistemicLabel?: EpistemicLabel;
}

interface UserSearchCache {
  watermark: string;
  index: InvertedSearchIndex<IndexedRecordMeta>;
  investigationsById: Map<string, InvestigationSummary>;
}

function flattenAttributes(attrs: Record<string, unknown> | null | undefined): string {
  if (!attrs) return '';
  return Object.entries(attrs)
    .filter(([, v]) => v !== null && v !== undefined && String(v).trim().length > 0)
    .map(([k, v]) => `${k}: ${String(v)}`)
    .join(' · ');
}

export class SearchService {
  private readonly caches = new Map<string, UserSearchCache>();

  constructor(
    private readonly database: ObscuraDatabase,
    private readonly investigationService: InvestigationService,
    private readonly auditService: AuditService,
  ) {}

  invalidateUser(userId: string): void {
    this.caches.delete(userId);
  }

  private async computeWatermark(userId: string): Promise<string> {
    const db = this.database.db;
    const ownedInvs = await db
      .select({ id: investigations.id, updatedAt: investigations.updatedAt })
      .from(investigations)
      .where(eq(investigations.ownerId, userId));

    if (ownedInvs.length === 0) return 'empty';
    const invIds = ownedInvs.map((i) => i.id);
    const invStamp = ownedInvs
      .map((i) => `${i.id}:${i.updatedAt.getTime()}`)
      .sort()
      .join(',');

    const [evAgg, entAgg, evtAgg, relAgg, noteAgg, hypAgg, extAgg] = await Promise.all([
      db
        .select({
          c: count(),
          m: sql<string>`COALESCE(MAX(${evidence.updatedAt})::text, '')`,
        })
        .from(evidence)
        .where(inArray(evidence.investigationId, invIds)),
      db
        .select({
          c: count(),
          m: sql<string>`COALESCE(MAX(${entities.updatedAt})::text, '')`,
        })
        .from(entities)
        .where(inArray(entities.investigationId, invIds)),
      db
        .select({
          c: count(),
          m: sql<string>`COALESCE(MAX(${events.updatedAt})::text, '')`,
        })
        .from(events)
        .where(inArray(events.investigationId, invIds)),
      db
        .select({
          c: count(),
          m: sql<string>`COALESCE(MAX(${relationships.updatedAt})::text, '')`,
        })
        .from(relationships)
        .where(inArray(relationships.investigationId, invIds)),
      db
        .select({
          c: count(),
          m: sql<string>`COALESCE(MAX(${investigationNotes.updatedAt})::text, '')`,
        })
        .from(investigationNotes)
        .where(inArray(investigationNotes.investigationId, invIds)),
      db
        .select({
          c: count(),
          m: sql<string>`COALESCE(MAX(${hypotheses.updatedAt})::text, '')`,
        })
        .from(hypotheses)
        .where(inArray(hypotheses.investigationId, invIds)),
      db
        .select({ c: count() })
        .from(extractedContents)
        .innerJoin(evidence, eq(extractedContents.evidenceId, evidence.id))
        .where(inArray(evidence.investigationId, invIds)),
    ]);

    return [
      invStamp,
      `ev:${evAgg[0]?.c ?? 0}:${evAgg[0]?.m ?? ''}`,
      `ent:${entAgg[0]?.c ?? 0}:${entAgg[0]?.m ?? ''}`,
      `evt:${evtAgg[0]?.c ?? 0}:${evtAgg[0]?.m ?? ''}`,
      `rel:${relAgg[0]?.c ?? 0}:${relAgg[0]?.m ?? ''}`,
      `note:${noteAgg[0]?.c ?? 0}:${noteAgg[0]?.m ?? ''}`,
      `hyp:${hypAgg[0]?.c ?? 0}:${hypAgg[0]?.m ?? ''}`,
      `ext:${extAgg[0]?.c ?? 0}`,
    ].join('|');
  }

  private async ensureUserIndex(userId: string): Promise<UserSearchCache> {
    const watermark = await this.computeWatermark(userId);
    const existing = this.caches.get(userId);
    if (existing && existing.watermark === watermark) {
      return existing;
    }

    const index = existing ? existing.index : new InvertedSearchIndex<IndexedRecordMeta>();
    const activeDocIds = new Set<string>();

    const invPage = await this.investigationService.list(userId, {
      status: 'all',
      category: 'all',
      priority: 'all',
      sortBy: 'updatedAt',
      sortOrder: 'desc',
      page: 1,
      pageSize: 100,
    });

    const investigationsById = new Map<string, InvestigationSummary>(
      invPage.items.map((inv) => [inv.id, inv]),
    );
    const invIds = invPage.items.map((inv) => inv.id);

    if (invIds.length === 0) {
      index.clear();
      const emptyCache: UserSearchCache = { watermark, index, investigationsById };
      this.caches.set(userId, emptyCache);
      return emptyCache;
    }

    const db = this.database.db;

    const [evRows, entRows, evtRows, relRows, noteRows, hypRows, extRows, evTagRows, entTagRows] =
      await Promise.all([
        db.select().from(evidence).where(inArray(evidence.investigationId, invIds)),
        db.select().from(entities).where(inArray(entities.investigationId, invIds)),
        db.select().from(events).where(inArray(events.investigationId, invIds)),
        db.select().from(relationships).where(inArray(relationships.investigationId, invIds)),
        db
          .select()
          .from(investigationNotes)
          .where(inArray(investigationNotes.investigationId, invIds)),
        db.select().from(hypotheses).where(inArray(hypotheses.investigationId, invIds)),
        db
          .select({
            evidenceId: extractedContents.evidenceId,
            extractedText: extractedContents.extractedText,
          })
          .from(extractedContents)
          .innerJoin(evidence, eq(extractedContents.evidenceId, evidence.id))
          .where(inArray(evidence.investigationId, invIds)),
        db
          .select({ evidenceId: evidenceTags.evidenceId, tagName: tags.name })
          .from(evidenceTags)
          .innerJoin(tags, eq(evidenceTags.tagId, tags.id))
          .innerJoin(evidence, eq(evidenceTags.evidenceId, evidence.id))
          .where(inArray(evidence.investigationId, invIds)),
        db
          .select({ entityId: entityTags.entityId, tagName: tags.name })
          .from(entityTags)
          .innerJoin(tags, eq(entityTags.tagId, tags.id))
          .innerJoin(entities, eq(entityTags.entityId, entities.id))
          .where(inArray(entities.investigationId, invIds)),
      ]);

    const extByEvidence = new Map<string, string[]>();
    for (const row of extRows) {
      if (!row.extractedText) continue;
      const list = extByEvidence.get(row.evidenceId) ?? [];
      list.push(row.extractedText);
      extByEvidence.set(row.evidenceId, list);
    }

    const tagsByEvidence = new Map<string, string[]>();
    for (const row of evTagRows) {
      const list = tagsByEvidence.get(row.evidenceId) ?? [];
      list.push(row.tagName);
      tagsByEvidence.set(row.evidenceId, list);
    }

    const tagsByEntity = new Map<string, string[]>();
    for (const row of entTagRows) {
      const list = tagsByEntity.get(row.entityId) ?? [];
      list.push(row.tagName);
      tagsByEntity.set(row.entityId, list);
    }

    const entityNameById = new Map<string, string>(entRows.map((e) => [e.id, e.name]));

    // Reset and upsert current user documents cleanly
    index.clear();

    // 1. Investigations
    for (const inv of invPage.items) {
      const docId = `investigation:${inv.id}`;
      activeDocIds.add(docId);
      index.upsertDocument({
        id: docId,
        fields: {
          title: inv.title,
          description: inv.description,
          objectives: inv.objectives,
          tags: inv.tags.map((t) => t.name).join(' '),
        },
        metadata: {
          recordType: 'investigation',
          recordId: inv.id,
          investigationId: inv.id,
          investigationTitle: inv.title,
          title: inv.title,
          subtitle: `${inv.category} · ${inv.status}`,
          timestamp: inv.updatedAt,
        },
      });
    }

    // 2. Evidence + extracted text
    for (const ev of evRows) {
      const invTitle = investigationsById.get(ev.investigationId)?.title ?? 'Investigation';
      const extractedText = (extByEvidence.get(ev.id) ?? []).join('\n\n').slice(0, 60_000);
      const evTags = (tagsByEvidence.get(ev.id) ?? []).join(' ');
      const docId = `evidence:${ev.id}`;
      activeDocIds.add(docId);
      index.upsertDocument({
        id: docId,
        fields: {
          title: ev.title,
          description: ev.description,
          source: ev.source,
          filename: ev.originalFilename ?? '',
          notes: ev.notes,
          tags: evTags,
          extractedText,
          sha256: ev.sha256Hash ?? '',
        },
        metadata: {
          recordType: 'evidence',
          recordId: ev.id,
          investigationId: ev.investigationId,
          investigationTitle: invTitle,
          title: ev.title,
          subtitle: ev.originalFilename ?? ev.evidenceType,
          evidenceType: ev.evidenceType as EvidenceType,
          originalFilename: ev.originalFilename,
          timestamp: ev.importedAt.toISOString(),
        },
      });
    }

    // 3. Entities + aliases + attributes
    for (const ent of entRows) {
      const invTitle = investigationsById.get(ent.investigationId)?.title ?? 'Investigation';
      const aliasList = ent.aliases ?? [];
      const docId = `entity:${ent.id}`;
      activeDocIds.add(docId);
      index.upsertDocument({
        id: docId,
        fields: {
          name: ent.name,
          aliases: aliasList.join(', '),
          description: ent.description,
          attributes: flattenAttributes(ent.attributes),
          tags: (tagsByEntity.get(ent.id) ?? []).join(' '),
        },
        metadata: {
          recordType: 'entity',
          recordId: ent.id,
          investigationId: ent.investigationId,
          investigationTitle: invTitle,
          title: ent.name,
          subtitle: aliasList.length > 0 ? `Aliases: ${aliasList.join(', ')}` : ent.entityType,
          entityType: ent.entityType as EntityType,
          aliases: aliasList,
          timestamp: ent.updatedAt.toISOString(),
        },
      });
    }

    // 4. Timeline Events
    for (const evt of evtRows) {
      const invTitle = investigationsById.get(evt.investigationId)?.title ?? 'Investigation';
      const docId = `event:${evt.id}`;
      activeDocIds.add(docId);
      index.upsertDocument({
        id: docId,
        fields: {
          title: evt.title,
          description: evt.description,
          location: evt.location ?? '',
          notes: evt.notes,
          rawDate: evt.rawDateText ?? '',
        },
        metadata: {
          recordType: 'event',
          recordId: evt.id,
          investigationId: evt.investigationId,
          investigationTitle: invTitle,
          title: evt.title,
          subtitle: evt.location || evt.rawDateText || evt.category,
          eventCategory: evt.category as EventCategory,
          startTimestamp: evt.startTimestamp ? evt.startTimestamp.toISOString() : null,
          rawDateText: evt.rawDateText,
          location: evt.location,
          timestamp: evt.updatedAt.toISOString(),
        },
      });
    }

    // 5. Relationships
    for (const rel of relRows) {
      const invTitle = investigationsById.get(rel.investigationId)?.title ?? 'Investigation';
      const srcName = entityNameById.get(rel.sourceEntityId) ?? 'Unknown';
      const tgtName = entityNameById.get(rel.targetEntityId) ?? 'Unknown';
      const title = `${srcName} ${rel.relationshipType} ${tgtName}`;
      const docId = `relationship:${rel.id}`;
      activeDocIds.add(docId);
      index.upsertDocument({
        id: docId,
        fields: {
          title,
          description: rel.description,
          notes: rel.notes,
        },
        metadata: {
          recordType: 'relationship',
          recordId: rel.id,
          investigationId: rel.investigationId,
          investigationTitle: invTitle,
          title,
          subtitle: rel.assessmentStatus,
          relationshipType: rel.relationshipType as RelationshipType,
          sourceEntityName: srcName,
          targetEntityName: tgtName,
          timestamp: rel.updatedAt.toISOString(),
        },
      });
    }

    // 6. Hypotheses
    for (const hyp of hypRows) {
      const invTitle = investigationsById.get(hyp.investigationId)?.title ?? 'Investigation';
      const docId = `hypothesis:${hyp.id}`;
      activeDocIds.add(docId);
      index.upsertDocument({
        id: docId,
        fields: {
          title: hyp.title,
          description: hyp.description,
          notes: [
            hyp.investigatorAssessment,
            ...(hyp.assumptions ?? []),
            ...(hyp.unresolvedQuestions ?? []),
          ]
            .filter(Boolean)
            .join(' · '),
          tags: `${hyp.status} ${hyp.epistemicCategory}`,
        },
        metadata: {
          recordType: 'hypothesis',
          recordId: hyp.id,
          investigationId: hyp.investigationId,
          investigationTitle: invTitle,
          title: hyp.title,
          subtitle: `${hyp.status} · ${hyp.epistemicCategory}`,
          hypothesisStatus: hyp.status as HypothesisStatus,
          epistemicLabel: hyp.epistemicCategory as EpistemicLabel,
          timestamp: hyp.updatedAt.toISOString(),
        },
      });
    }

    // 7. Analyst Notes
    for (const note of noteRows) {
      const invTitle = investigationsById.get(note.investigationId)?.title ?? 'Investigation';
      const docId = `note:${note.id}`;
      activeDocIds.add(docId);
      index.upsertDocument({
        id: docId,
        fields: {
          title: note.title,
          content: note.content,
          tags: note.epistemicLabel,
        },
        metadata: {
          recordType: 'note',
          recordId: note.id,
          investigationId: note.investigationId,
          investigationTitle: invTitle,
          title: note.title,
          subtitle: note.epistemicLabel,
          epistemicLabel: note.epistemicLabel as EpistemicLabel,
          timestamp: note.updatedAt.toISOString(),
        },
      });
    }

    const nextCache: UserSearchCache = { watermark, index, investigationsById };
    this.caches.set(userId, nextCache);
    return nextCache;
  }

  async suggest(userId: string, query: { prefix: string; limit: number }): Promise<SearchSuggestionResponse> {
    const cache = await this.ensureUserIndex(userId);
    const suggestions = cache.index.suggest(query.prefix, query.limit);
    return {
      prefix: query.prefix,
      suggestions,
    };
  }

  async search(userId: string, query: GlobalSearchQuery): Promise<GlobalSearchResponse> {
    const startMs = performance.now();
    const cache = await this.ensureUserIndex(userId);

    const execResult = cache.index.search(query.q, {
      fuzzy: query.fuzzy,
      limit: query.limit,
      filter: (meta) => {
        if (query.investigationId && meta.investigationId !== query.investigationId) {
          return false;
        }
        if (query.recordType !== 'all' && meta.recordType !== query.recordType) {
          return false;
        }
        if (query.entityType !== 'all') {
          if (meta.recordType !== 'entity' || meta.entityType !== query.entityType) {
            return false;
          }
        }
        return true;
      },
    });

    const rankedResults: RankedSearchHit[] = [];
    const matchedInvs: InvestigationSummary[] = [];
    const matchedEvidence: GlobalSearchResponse['evidence'] = [];
    const matchedEntities: GlobalSearchResponse['entities'] = [];
    const matchedEvents: GlobalSearchResponse['events'] = [];
    const matchedRelationships: GlobalSearchResponse['relationships'] = [];
    const matchedHypotheses: GlobalSearchResponse['hypotheses'] = [];
    const matchedNotes: GlobalSearchResponse['notes'] = [];

    for (const hit of execResult.hits) {
      const m = hit.metadata;
      const highlights = hit.highlights.map((h) => ({ text: h.text, matched: h.matched }));
      const excerpt = hit.excerpt || m.subtitle || m.title;

      rankedResults.push({
        id: m.recordId,
        recordType: m.recordType,
        investigationId: m.investigationId,
        investigationTitle: m.investigationTitle,
        title: m.title,
        subtitle: m.subtitle,
        ...(m.entityType ? { entityType: m.entityType } : {}),
        ...(m.evidenceType ? { evidenceType: m.evidenceType } : {}),
        ...(m.eventCategory ? { eventCategory: m.eventCategory } : {}),
        ...(m.epistemicLabel ? { epistemicLabel: m.epistemicLabel } : {}),
        score: hit.score,
        matchKind: hit.matchKind,
        matchedTerms: [...hit.matchedTerms],
        matchedFields: [...hit.matchedFields],
        excerpt,
        highlights,
        timestamp: m.timestamp,
      });

      switch (m.recordType) {
        case 'investigation': {
          const inv = cache.investigationsById.get(m.recordId);
          if (inv) matchedInvs.push(inv);
          break;
        }
        case 'evidence': {
          matchedEvidence.push({
            id: m.recordId,
            investigationId: m.investigationId,
            investigationTitle: m.investigationTitle,
            title: m.title,
            evidenceType: m.evidenceType ?? 'manual_record',
            originalFilename: m.originalFilename ?? null,
            excerpt,
            score: hit.score,
            matchKind: hit.matchKind,
            highlights,
            importedAt: m.timestamp,
          });
          break;
        }
        case 'entity': {
          matchedEntities.push({
            id: m.recordId,
            investigationId: m.investigationId,
            investigationTitle: m.investigationTitle,
            entityType: m.entityType ?? 'person',
            name: m.title,
            aliases: m.aliases ?? [],
            excerpt,
            score: hit.score,
            matchKind: hit.matchKind,
            highlights,
            updatedAt: m.timestamp,
          });
          break;
        }
        case 'event': {
          matchedEvents.push({
            id: m.recordId,
            investigationId: m.investigationId,
            investigationTitle: m.investigationTitle,
            title: m.title,
            category: m.eventCategory ?? 'general',
            startTimestamp: m.startTimestamp ?? null,
            rawDateText: m.rawDateText ?? null,
            location: m.location ?? null,
            excerpt,
            score: hit.score,
            matchKind: hit.matchKind,
            highlights,
            updatedAt: m.timestamp,
          });
          break;
        }
        case 'relationship': {
          matchedRelationships.push({
            id: m.recordId,
            investigationId: m.investigationId,
            investigationTitle: m.investigationTitle,
            relationshipType: m.relationshipType ?? 'CONNECTED_TO',
            sourceEntityName: m.sourceEntityName ?? '',
            targetEntityName: m.targetEntityName ?? '',
            excerpt,
            score: hit.score,
            matchKind: hit.matchKind,
            highlights,
            updatedAt: m.timestamp,
          });
          break;
        }
        case 'hypothesis': {
          matchedHypotheses.push({
            id: m.recordId,
            investigationId: m.investigationId,
            investigationTitle: m.investigationTitle,
            title: m.title,
            status: m.hypothesisStatus ?? 'proposed',
            epistemicCategory: m.epistemicLabel ?? 'hypothesis',
            excerpt,
            score: hit.score,
            matchKind: hit.matchKind,
            highlights,
            updatedAt: m.timestamp,
          });
          break;
        }
        case 'note': {
          matchedNotes.push({
            id: m.recordId,
            investigationId: m.investigationId,
            investigationTitle: m.investigationTitle,
            title: m.title,
            excerpt,
            epistemicLabel: m.epistemicLabel ?? 'observation',
            score: hit.score,
            matchKind: hit.matchKind,
            highlights,
            updatedAt: m.timestamp,
          });
          break;
        }
      }
    }

    // Include matching recent audit entries only when recordType === 'all' and entityType === 'all'
    let matchedAudit: GlobalSearchResponse['auditEvents'] = [];
    if (query.recordType === 'all' && query.entityType === 'all') {
      const auditPage = await this.auditService.listForUser(userId, {
        investigationId: query.investigationId,
        page: 1,
        pageSize: 40,
      });
      const qLower = execResult.parsedQuery.normalized;
      matchedAudit = auditPage.items
        .filter(
          (evt) =>
            evt.actionType.toLowerCase().includes(qLower) ||
            (evt.investigationTitle?.toLowerCase().includes(qLower) ?? false) ||
            JSON.stringify(evt.afterState ?? {}).toLowerCase().includes(qLower),
        )
        .slice(0, Math.min(10, query.limit));
    }

    const lastToken =
      execResult.parsedQuery.terms[execResult.parsedQuery.terms.length - 1] ??
      execResult.parsedQuery.normalized;
    const suggestions = cache.index
      .suggest(lastToken, 6)
      .map((s) => s.term)
      .filter((t) => t !== lastToken);

    const queryTimeMs = Number((performance.now() - startMs).toFixed(2));

    return {
      query: query.q,
      normalizedQuery: execResult.parsedQuery.normalized,
      fuzzyEnabled: query.fuzzy,
      stats: {
        totalHits: execResult.totalHits,
        indexedDocuments: execResult.indexedDocuments,
        queryTimeMs,
        fuzzyHitCount: execResult.fuzzyHitCount,
        phraseMatchCount: execResult.phraseMatchCount,
      },
      suggestions,
      rankedResults,
      investigations: matchedInvs,
      evidence: matchedEvidence,
      entities: matchedEntities,
      events: matchedEvents,
      relationships: matchedRelationships,
      hypotheses: matchedHypotheses,
      notes: matchedNotes,
      auditEvents: matchedAudit,
    };
  }
}
