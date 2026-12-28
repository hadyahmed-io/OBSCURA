import crypto from 'node:crypto';
import type { Readable } from 'node:stream';
import zlib from 'node:zlib';
import { EvidenceProcessingPipeline } from '@obscura/core';
import {
  and,
  asc,
  auditEvents,
  count,
  desc,
  entities,
  eq,
  events,
  evidence,
  evidenceEntities,
  evidenceEvents,
  evidenceTags,
  evidenceVersions,
  extractedContents,
  hypothesisEvidence,
  ilike,
  inArray,
  investigations,
  ne,
  or,
  sql,
  tags,
  users,
  type ObscuraDatabase,
} from '@obscura/database';
import {
  computeTotalPages,
  deduplicateTags,
  deterministicTagColor,
  normalizeTagName,
  sanitizeFilename,
  type AuditActionType,
  type AuditEventRecord,
  type AuditTargetType,
  type CreateManualEvidenceInput,
  type DuplicateHashRef,
  type EntityType,
  type EvidenceDetail,
  type EvidenceIntegrityCheckResult,
  type EvidenceProcessingStatus,
  type EvidenceSummary,
  type EvidenceType,
  type EvidenceVersionRecord,
  type ExtractedContentRecord,
  type LinkedEntityRef,
  type LinkedEventRef,
  type LinkEvidenceEntityInput,
  type LinkEvidenceEventInput,
  type ListEvidenceQuery,
  type PaginatedResult,
  type TagRecord,
  type UpdateEvidenceInput,
  type UploadEvidenceMetaInput,
} from '@obscura/shared';
import {
  StorageSizeLimitError,
  type LocalEvidenceStorage,
} from '@obscura/storage';
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from '../errors/http-errors.js';
import { attachmentDisposition } from '../utils/http.js';
import { containsPattern, dropEvidenceReferences } from '../utils/sql.js';
import type { AuditService } from './audit-service.js';

type TransactionClient = Parameters<Parameters<ObscuraDatabase['db']['transaction']>[0]>[0];

const SAFE_INLINE_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'text/plain',
]);

function nodeInflate(buf: Uint8Array): Uint8Array {
  const out = zlib.inflateSync(buf);
  return new Uint8Array(out.buffer, out.byteOffset, out.byteLength);
}

export class EvidenceService {
  private readonly pipeline = new EvidenceProcessingPipeline();

  constructor(
    private readonly database: ObscuraDatabase,
    private readonly storage: LocalEvidenceStorage,
    private readonly auditService: AuditService,
    private readonly maxUploadBytes: number,
  ) {}

  private async requireOwnedInvestigation(userId: string, investigationId: string) {
    const [inv] = await this.database.db
      .select()
      .from(investigations)
      .where(eq(investigations.id, investigationId))
      .limit(1);
    if (!inv) {
      throw new NotFoundError('This case does not exist, or was deleted.');
    }
    if (inv.ownerId !== userId) {
      throw new ForbiddenError('You cannot open this case.');
    }
    return inv;
  }

  private async syncEvidenceTags(
    tx: TransactionClient,
    userId: string,
    investigationId: string,
    evidenceId: string,
    rawTagNames: string[],
  ): Promise<TagRecord[]> {
    const uniqueNames = deduplicateTags(rawTagNames);
    await tx.delete(evidenceTags).where(eq(evidenceTags.evidenceId, evidenceId));

    if (uniqueNames.length === 0) {
      return [];
    }

    const normalizedNames = uniqueNames.map(normalizeTagName);
    const existingRows = await tx
      .select()
      .from(tags)
      .where(
        and(
          eq(tags.ownerId, userId),
          eq(tags.investigationId, investigationId),
          inArray(tags.normalizedName, normalizedNames),
        ),
      );

    const byNorm = new Map(existingRows.map((row) => [row.normalizedName, row]));
    const resolved: TagRecord[] = [];

    for (const name of uniqueNames) {
      const norm = normalizeTagName(name);
      let tagRow = byNorm.get(norm);
      if (!tagRow) {
        const [inserted] = await tx
          .insert(tags)
          .values({
            ownerId: userId,
            investigationId,
            name,
            normalizedName: norm,
            color: deterministicTagColor(name),
          })
          .returning();
        tagRow = inserted!;
        byNorm.set(norm, tagRow);
      }

      await tx
        .insert(evidenceTags)
        .values({ evidenceId, tagId: tagRow.id })
        .onConflictDoNothing();

      resolved.push({
        id: tagRow.id,
        name: tagRow.name,
        color: tagRow.color,
      });
    }

    return resolved;
  }

  private async hydrateSummaries(
    rows: Array<{
      ev: typeof evidence.$inferSelect;
      investigationTitle: string;
      createdByName: string | null;
    }>,
  ): Promise<EvidenceSummary[]> {
    if (rows.length === 0) return [];
    const db = this.database.db;
    const evIds = rows.map((r) => r.ev.id);
    const hashes = Array.from(
      new Set(rows.map((r) => r.ev.sha256Hash).filter((h): h is string => Boolean(h))),
    );
    const invIds = Array.from(new Set(rows.map((r) => r.ev.investigationId)));

    const [tagRows, entRows, evtRows, extRows, hashRows] = await Promise.all([
      db
        .select({
          evidenceId: evidenceTags.evidenceId,
          id: tags.id,
          name: tags.name,
          color: tags.color,
        })
        .from(evidenceTags)
        .innerJoin(tags, eq(evidenceTags.tagId, tags.id))
        .where(inArray(evidenceTags.evidenceId, evIds)),
      db
        .select({ evidenceId: evidenceEntities.evidenceId, total: count() })
        .from(evidenceEntities)
        .where(inArray(evidenceEntities.evidenceId, evIds))
        .groupBy(evidenceEntities.evidenceId),
      db
        .select({ evidenceId: evidenceEvents.evidenceId, total: count() })
        .from(evidenceEvents)
        .where(inArray(evidenceEvents.evidenceId, evIds))
        .groupBy(evidenceEvents.evidenceId),
      db
        .select({ evidenceId: extractedContents.evidenceId, total: count() })
        .from(extractedContents)
        .where(inArray(extractedContents.evidenceId, evIds))
        .groupBy(extractedContents.evidenceId),
      hashes.length > 0
        ? db
            .select({
              investigationId: evidence.investigationId,
              sha256Hash: evidence.sha256Hash,
              total: count(),
            })
            .from(evidence)
            .where(
              and(
                inArray(evidence.investigationId, invIds),
                inArray(evidence.sha256Hash, hashes),
              ),
            )
            .groupBy(evidence.investigationId, evidence.sha256Hash)
        : Promise.resolve([]),
    ]);

    const tagsByEv = new Map<string, TagRecord[]>();
    for (const r of tagRows) {
      const list = tagsByEv.get(r.evidenceId) ?? [];
      list.push({ id: r.id, name: r.name, color: r.color });
      tagsByEv.set(r.evidenceId, list);
    }

    const toMap = (list: Array<{ evidenceId: string; total: number }>) =>
      new Map(list.map((r) => [r.evidenceId, Number(r.total)]));

    const entMap = toMap(entRows);
    const evtMap = toMap(evtRows);
    const extMap = toMap(extRows);

    const dupMap = new Map<string, number>();
    for (const r of hashRows) {
      if (r.sha256Hash) {
        dupMap.set(`${r.investigationId}:${r.sha256Hash}`, Math.max(0, Number(r.total) - 1));
      }
    }

    return rows.map(({ ev, investigationTitle, createdByName }) => ({
      id: ev.id,
      investigationId: ev.investigationId,
      investigationTitle,
      createdBy: ev.createdBy,
      createdByName,
      evidenceType: ev.evidenceType as EvidenceType,
      title: ev.title,
      description: ev.description,
      source: ev.source,
      originalFilename: ev.originalFilename,
      hasFile: Boolean(ev.storageKey),
      fileSize: ev.fileSize,
      mimeType: ev.mimeType,
      sha256Hash: ev.sha256Hash,
      notes: ev.notes,
      provenance: ev.provenance ?? {},
      processingStatus: ev.processingStatus as EvidenceProcessingStatus,
      processingError: ev.processingError,
      tags: (tagsByEv.get(ev.id) ?? []).sort((a, b) => a.name.localeCompare(b.name)),
      relatedEntityCount: entMap.get(ev.id) ?? 0,
      relatedEventCount: evtMap.get(ev.id) ?? 0,
      extractedCount: extMap.get(ev.id) ?? 0,
      duplicateCount: ev.sha256Hash
        ? (dupMap.get(`${ev.investigationId}:${ev.sha256Hash}`) ?? 0)
        : 0,
      importedAt: ev.importedAt.toISOString(),
      createdAt: ev.createdAt.toISOString(),
      updatedAt: ev.updatedAt.toISOString(),
    }));
  }

  async list(
    userId: string,
    query: ListEvidenceQuery,
  ): Promise<PaginatedResult<EvidenceSummary>> {
    const db = this.database.db;

    const conditions = [eq(investigations.ownerId, userId)];

    if (query.investigationId) {
      await this.requireOwnedInvestigation(userId, query.investigationId);
      conditions.push(eq(evidence.investigationId, query.investigationId));
    }

    if (query.evidenceType !== 'all') {
      conditions.push(eq(evidence.evidenceType, query.evidenceType));
    }

    if (query.processingStatus !== 'all') {
      conditions.push(eq(evidence.processingStatus, query.processingStatus));
    }

    if (query.tag && query.tag.trim().length > 0) {
      const norm = normalizeTagName(query.tag);
      const tagged = await db
        .select({ evidenceId: evidenceTags.evidenceId })
        .from(evidenceTags)
        .innerJoin(tags, eq(evidenceTags.tagId, tags.id))
        .where(and(eq(tags.ownerId, userId), eq(tags.normalizedName, norm)));
      const ids = tagged.map((r) => r.evidenceId);
      if (ids.length === 0) {
        return {
          items: [],
          total: 0,
          page: query.page,
          pageSize: query.pageSize,
          totalPages: 1,
        };
      }
      conditions.push(inArray(evidence.id, ids));
    }

    if (query.search && query.search.trim().length > 0) {
      const pattern = containsPattern(query.search);
      const clauses = [
        ilike(evidence.title, pattern),
        ilike(evidence.description, pattern),
        ilike(evidence.source, pattern),
        ilike(evidence.originalFilename, pattern),
        ilike(evidence.notes, pattern),
        ilike(evidence.sha256Hash, pattern),
        inArray(
          evidence.id,
          db
            .select({ evidenceId: extractedContents.evidenceId })
            .from(extractedContents)
            .where(ilike(extractedContents.extractedText, pattern)),
        ),
      ];
      conditions.push(or(...clauses)!);
    }

    const whereClause = and(...conditions);

    const [totalRow] = await db
      .select({ total: count() })
      .from(evidence)
      .innerJoin(investigations, eq(evidence.investigationId, investigations.id))
      .where(whereClause);

    const total = Number(totalRow?.total ?? 0);
    const offset = (query.page - 1) * query.pageSize;

    const dir = query.sortOrder === 'asc' ? asc : desc;
    let orderExpr;
    switch (query.sortBy) {
      case 'title':
        orderExpr = dir(evidence.title);
        break;
      case 'updatedAt':
        orderExpr = dir(evidence.updatedAt);
        break;
      case 'fileSize':
        orderExpr = dir(sql`COALESCE(${evidence.fileSize}, 0)`);
        break;
      default:
        orderExpr = dir(evidence.importedAt);
        break;
    }

    const rows = await db
      .select({
        ev: evidence,
        investigationTitle: investigations.title,
        createdByName: users.displayName,
      })
      .from(evidence)
      .innerJoin(investigations, eq(evidence.investigationId, investigations.id))
      .leftJoin(users, eq(evidence.createdBy, users.id))
      .where(whereClause)
      .orderBy(orderExpr, desc(evidence.createdAt))
      .limit(query.pageSize)
      .offset(offset);

    const items = await this.hydrateSummaries(rows);
    return {
      items,
      total,
      page: query.page,
      pageSize: query.pageSize,
      totalPages: computeTotalPages(total, query.pageSize),
    };
  }

  async assertInvestigationAccess(userId: string, investigationId: string): Promise<void> {
    await this.requireOwnedInvestigation(userId, investigationId);
  }

  async storeUploadedStream(
    investigationId: string,
    stream: Readable,
  ): Promise<import('@obscura/storage').StoredBlobResult> {
    try {
      return await this.storage.storeStream(investigationId, stream, this.maxUploadBytes);
    } catch (error) {
      if (error instanceof StorageSizeLimitError) {
        throw new BadRequestError(
          `File exceeds maximum upload limit of ${Math.round(error.maxBytes / (1024 * 1024))} MB.`,
        );
      }
      throw error;
    }
  }

  async discardStoredBlob(storageKey: string): Promise<void> {
    await this.storage.deleteBlob(storageKey).catch(() => {});
  }

  async uploadFile(
    userId: string,
    investigationId: string,
    params: {
      filename: string;
      declaredMime: string | null;
      stream?: Readable;
      stored?: import('@obscura/storage').StoredBlobResult;
      meta: UploadEvidenceMetaInput;
    },
  ): Promise<EvidenceDetail> {
    const inv = await this.requireOwnedInvestigation(userId, investigationId);
    const safeFilename = sanitizeFilename(params.filename);

    let stored = params.stored;
    if (!stored) {
      if (!params.stream) {
        throw new BadRequestError('Choose a file first.');
      }
      stored = await this.storeUploadedStream(investigationId, params.stream);
    }

    if (params.meta.clientSha256 && params.meta.clientSha256 !== stored.sha256Hash) {
      await this.storage.deleteBlob(stored.storageKey).catch(() => {});
      throw new BadRequestError(
        'Upload integrity mismatch: server-computed SHA-256 differs from client-computed digest. Please re-upload the file.',
        {
          clientSha256: params.meta.clientSha256,
          serverSha256: stored.sha256Hash,
        },
      );
    }

    try {
      const bytes = await this.storage.readBuffer(stored.storageKey);
      const pipelineOut = await this.pipeline.run({
        bytes,
        filename: safeFilename,
        declaredMime: params.declaredMime,
        precomputedSha256: stored.sha256Hash,
        inflate: nodeInflate,
      });

      const title =
        params.meta.title && params.meta.title.trim().length > 0
          ? params.meta.title.trim()
          : safeFilename;
      const evidenceType = params.meta.evidenceType ?? pipelineOut.signature.suggestedEvidenceType;
      const provenance: Record<string, unknown> = {
        ...params.meta.provenance,
        detectedSignature: pipelineOut.signature.signatureName,
        detectedMime: pipelineOut.signature.detectedMime,
        declaredMime: params.declaredMime,
        mimeMismatch: pipelineOut.signature.mimeMismatch,
        clientHashVerified: Boolean(params.meta.clientSha256),
      };

      const createdId = await this.database.db.transaction(async (tx) => {
        const now = new Date();
        const [inserted] = await tx
          .insert(evidence)
          .values({
            investigationId,
            createdBy: userId,
            evidenceType,
            title,
            description: params.meta.description,
            source: params.meta.source,
            originalFilename: safeFilename,
            storageKey: stored.storageKey,
            fileSize: stored.byteLength,
            mimeType: pipelineOut.signature.detectedMime,
            sha256Hash: stored.sha256Hash,
            notes: params.meta.notes,
            provenance,
            processingStatus: pipelineOut.overallStatus,
            processingError: pipelineOut.processingError,
            importedAt: now,
          })
          .returning();

        await tx.insert(evidenceVersions).values({
          evidenceId: inserted!.id,
          versionNumber: 1,
          sha256Hash: stored.sha256Hash,
          storageKey: stored.storageKey,
          fileSize: stored.byteLength,
          mimeType: pipelineOut.signature.detectedMime,
          changeReason: 'Initial immutable import',
          createdBy: userId,
        });

        if (pipelineOut.results.length > 0) {
          await tx.insert(extractedContents).values(
            pipelineOut.results.map((res) => ({
              evidenceId: inserted!.id,
              processorName: res.processorName,
              contentType: res.contentType,
              extractedText: res.extractedText,
              metadata: { ...res.metadata, durationMs: res.durationMs },
              status: res.status,
              errorMessage: res.errorMessage,
            })),
          );
        }

        const syncedTags = await this.syncEvidenceTags(
          tx,
          userId,
          investigationId,
          inserted!.id,
          params.meta.tags,
        );

        await tx
          .update(investigations)
          .set({ updatedAt: now })
          .where(eq(investigations.id, investigationId));

        await this.auditService.record(
          {
            investigationId,
            actorId: userId,
            actionType: 'evidence.imported',
            targetType: 'evidence',
            targetId: inserted!.id,
            afterState: {
              title: inserted!.title,
              evidenceType: inserted!.evidenceType,
              originalFilename: safeFilename,
              fileSize: stored.byteLength,
              mimeType: pipelineOut.signature.detectedMime,
              sha256Hash: stored.sha256Hash,
              processingStatus: pipelineOut.overallStatus,
              tags: syncedTags.map((t) => t.name),
            },
            metadata: {
              investigationTitle: inv.title,
              processorsRun: pipelineOut.results.map((r) => r.processorName),
              mimeMismatch: pipelineOut.signature.mimeMismatch,
            },
          },
          tx,
        );

        return inserted!.id;
      });

      return this.getById(userId, investigationId, createdId);
    } catch (error) {
      await this.storage.deleteBlob(stored.storageKey).catch(() => {});
      throw error;
    }
  }

  async createManual(
    userId: string,
    investigationId: string,
    input: CreateManualEvidenceInput,
  ): Promise<EvidenceDetail> {
    const inv = await this.requireOwnedInvestigation(userId, investigationId);

    const contentText = input.contentText ?? '';
    const hasContent = contentText.length > 0;
    const bytes = hasContent ? new TextEncoder().encode(contentText) : null;
    const sha256 = bytes ? crypto.createHash('sha256').update(bytes).digest('hex') : null;

    const pipelineOut = bytes
      ? await this.pipeline.run({
          bytes,
          filename: null,
          declaredMime: 'text/plain',
          precomputedSha256: sha256!,
        })
      : null;

    const createdId = await this.database.db.transaction(async (tx) => {
      const now = new Date();
      const [inserted] = await tx
        .insert(evidence)
        .values({
          investigationId,
          createdBy: userId,
          evidenceType: input.evidenceType,
          title: input.title,
          description: input.description,
          source: input.source,
          originalFilename: null,
          storageKey: null,
          fileSize: bytes ? bytes.byteLength : null,
          mimeType: bytes ? (pipelineOut?.signature.detectedMime ?? 'text/plain') : null,
          sha256Hash: sha256,
          notes: input.notes,
          provenance: {
            ...input.provenance,
            importMode: 'manual_entry',
          },
          processingStatus: pipelineOut ? pipelineOut.overallStatus : 'completed',
          processingError: pipelineOut?.processingError ?? null,
          importedAt: now,
        })
        .returning();

      await tx.insert(evidenceVersions).values({
        evidenceId: inserted!.id,
        versionNumber: 1,
        sha256Hash: sha256,
        storageKey: null,
        fileSize: bytes ? bytes.byteLength : null,
        mimeType: bytes ? 'text/plain' : null,
        changeReason: 'Manual evidence record created',
        createdBy: userId,
      });

      if (pipelineOut && pipelineOut.results.length > 0) {
        await tx.insert(extractedContents).values(
          pipelineOut.results.map((res) => ({
            evidenceId: inserted!.id,
            processorName: res.processorName,
            contentType: res.contentType,
            extractedText: res.extractedText,
            metadata: { ...res.metadata, durationMs: res.durationMs },
            status: res.status,
            errorMessage: res.errorMessage,
          })),
        );
      }

      const syncedTags = await this.syncEvidenceTags(
        tx,
        userId,
        investigationId,
        inserted!.id,
        input.tags,
      );

      await tx
        .update(investigations)
        .set({ updatedAt: now })
        .where(eq(investigations.id, investigationId));

      await this.auditService.record(
        {
          investigationId,
          actorId: userId,
          actionType: 'evidence.imported',
          targetType: 'evidence',
          targetId: inserted!.id,
          afterState: {
            title: inserted!.title,
            evidenceType: inserted!.evidenceType,
            sha256Hash: sha256,
            tags: syncedTags.map((t) => t.name),
          },
          metadata: {
            investigationTitle: inv.title,
            importMode: 'manual_entry',
          },
        },
        tx,
      );

      return inserted!.id;
    });

    return this.getById(userId, investigationId, createdId);
  }

  async getById(
    userId: string,
    investigationId: string,
    evidenceId: string,
  ): Promise<EvidenceDetail> {
    await this.requireOwnedInvestigation(userId, investigationId);
    const db = this.database.db;

    const [row] = await db
      .select({
        ev: evidence,
        investigationTitle: investigations.title,
        createdByName: users.displayName,
      })
      .from(evidence)
      .innerJoin(investigations, eq(evidence.investigationId, investigations.id))
      .leftJoin(users, eq(evidence.createdBy, users.id))
      .where(and(eq(evidence.id, evidenceId), eq(evidence.investigationId, investigationId)))
      .limit(1);

    if (!row) {
      throw new NotFoundError('This evidence no longer exists.');
    }

    const [summary] = await this.hydrateSummaries([row]);

    const [versionRows, extractRows, entityRows, eventRows, dupRows, auditRows] = await Promise.all([
      db
        .select({
          v: evidenceVersions,
          createdByName: users.displayName,
        })
        .from(evidenceVersions)
        .leftJoin(users, eq(evidenceVersions.createdBy, users.id))
        .where(eq(evidenceVersions.evidenceId, evidenceId))
        .orderBy(asc(evidenceVersions.versionNumber)),
      db
        .select()
        .from(extractedContents)
        .where(eq(extractedContents.evidenceId, evidenceId))
        .orderBy(asc(extractedContents.extractedAt)),
      db
        .select({
          id: entities.id,
          entityType: entities.entityType,
          name: entities.name,
          description: entities.description,
        })
        .from(evidenceEntities)
        .innerJoin(entities, eq(evidenceEntities.entityId, entities.id))
        .where(eq(evidenceEntities.evidenceId, evidenceId))
        .orderBy(asc(entities.name)),
      db
        .select({
          id: events.id,
          title: events.title,
          category: events.category,
          startTimestamp: events.startTimestamp,
          rawDateText: events.rawDateText,
        })
        .from(evidenceEvents)
        .innerJoin(events, eq(evidenceEvents.eventId, events.id))
        .where(eq(evidenceEvents.evidenceId, evidenceId))
        .orderBy(desc(events.createdAt)),
      row.ev.sha256Hash
        ? db
            .select({
              id: evidence.id,
              title: evidence.title,
              originalFilename: evidence.originalFilename,
              importedAt: evidence.importedAt,
            })
            .from(evidence)
            .where(
              and(
                eq(evidence.investigationId, investigationId),
                eq(evidence.sha256Hash, row.ev.sha256Hash),
                ne(evidence.id, evidenceId),
              ),
            )
            .orderBy(desc(evidence.importedAt))
        : Promise.resolve([]),
      db
        .select({
          ae: auditEvents,
          actorName: users.displayName,
        })
        .from(auditEvents)
        .leftJoin(users, eq(auditEvents.actorId, users.id))
        .where(and(eq(auditEvents.targetType, 'evidence'), eq(auditEvents.targetId, evidenceId)))
        .orderBy(desc(auditEvents.createdAt))
        .limit(30),
    ]);

    const versions: EvidenceVersionRecord[] = versionRows.map(({ v, createdByName }) => ({
      id: v.id,
      evidenceId: v.evidenceId,
      versionNumber: v.versionNumber,
      sha256Hash: v.sha256Hash,
      fileSize: v.fileSize,
      mimeType: v.mimeType,
      changeReason: v.changeReason,
      createdBy: v.createdBy,
      createdByName,
      createdAt: v.createdAt.toISOString(),
    }));

    const extracted: ExtractedContentRecord[] = extractRows.map((r) => ({
      id: r.id,
      evidenceId: r.evidenceId,
      processorName: r.processorName,
      contentType: r.contentType,
      extractedText: r.extractedText,
      metadata: r.metadata ?? {},
      status: r.status as 'completed' | 'failed' | 'skipped',
      errorMessage: r.errorMessage,
      extractedAt: r.extractedAt.toISOString(),
    }));

    const relatedEntities: LinkedEntityRef[] = entityRows.map((e) => ({
      id: e.id,
      entityType: e.entityType as EntityType,
      name: e.name,
      description: e.description,
    }));

    const relatedEvents: LinkedEventRef[] = eventRows.map((e) => ({
      id: e.id,
      title: e.title,
      category: e.category,
      startTimestamp: e.startTimestamp ? e.startTimestamp.toISOString() : null,
      rawDateText: e.rawDateText,
    }));

    const duplicateMatches: DuplicateHashRef[] = dupRows.map((d) => ({
      id: d.id,
      title: d.title,
      originalFilename: d.originalFilename,
      importedAt: d.importedAt.toISOString(),
    }));

    const auditHistory: AuditEventRecord[] = auditRows.map(({ ae, actorName }) => ({
      id: ae.id,
      investigationId: ae.investigationId,
      investigationTitle: row.investigationTitle,
      actorId: ae.actorId,
      actorName,
      actionType: ae.actionType as AuditActionType,
      targetType: ae.targetType as AuditTargetType,
      targetId: ae.targetId,
      beforeState: ae.beforeState,
      afterState: ae.afterState,
      metadata: ae.metadata ?? {},
      createdAt: ae.createdAt.toISOString(),
    }));

    return {
      ...summary!,
      versions,
      extractedContents: extracted,
      relatedEntities,
      relatedEvents,
      duplicateMatches,
      auditHistory,
    };
  }

  async updateMetadata(
    userId: string,
    investigationId: string,
    evidenceId: string,
    input: UpdateEvidenceInput,
  ): Promise<EvidenceDetail> {
    const current = await this.getById(userId, investigationId, evidenceId);

    await this.database.db.transaction(async (tx) => {
      const now = new Date();
      const mergedProvenance = input.provenance
        ? { ...current.provenance, ...input.provenance }
        : current.provenance;

      await tx
        .update(evidence)
        .set({
          ...(input.title !== undefined ? { title: input.title } : {}),
          ...(input.evidenceType !== undefined ? { evidenceType: input.evidenceType } : {}),
          ...(input.description !== undefined ? { description: input.description } : {}),
          ...(input.source !== undefined ? { source: input.source } : {}),
          ...(input.notes !== undefined ? { notes: input.notes } : {}),
          ...(input.provenance !== undefined ? { provenance: mergedProvenance } : {}),
          updatedAt: now,
        })
        .where(and(eq(evidence.id, evidenceId), eq(evidence.investigationId, investigationId)));

      const nextTags =
        input.tags !== undefined
          ? await this.syncEvidenceTags(tx, userId, investigationId, evidenceId, input.tags)
          : current.tags;

      await tx
        .update(investigations)
        .set({ updatedAt: now })
        .where(eq(investigations.id, investigationId));

      await this.auditService.record(
        {
          investigationId,
          actorId: userId,
          actionType: 'evidence.updated',
          targetType: 'evidence',
          targetId: evidenceId,
          beforeState: {
            title: current.title,
            evidenceType: current.evidenceType,
            description: current.description,
            source: current.source,
            notes: current.notes,
            tags: current.tags.map((t) => t.name),
          },
          afterState: {
            title: input.title ?? current.title,
            evidenceType: input.evidenceType ?? current.evidenceType,
            description: input.description ?? current.description,
            source: input.source ?? current.source,
            notes: input.notes ?? current.notes,
            tags: nextTags.map((t) => t.name),
          },
          metadata: { investigationTitle: current.investigationTitle },
        },
        tx,
      );
    });

    return this.getById(userId, investigationId, evidenceId);
  }

  async verifyIntegrity(
    userId: string,
    investigationId: string,
    evidenceId: string,
  ): Promise<EvidenceIntegrityCheckResult> {
    const inv = await this.requireOwnedInvestigation(userId, investigationId);
    const [row] = await this.database.db
      .select()
      .from(evidence)
      .where(and(eq(evidence.id, evidenceId), eq(evidence.investigationId, investigationId)))
      .limit(1);

    if (!row) {
      throw new NotFoundError('This evidence no longer exists.');
    }

    const checkedAt = new Date().toISOString();

    if (!row.storageKey) {
      return {
        evidenceId,
        hasFile: false,
        fileExists: false,
        expectedHash: row.sha256Hash,
        actualHash: null,
        verified: false,
        checkedAt,
        note: row.provenance?.restoredFromBackup
          ? 'This record came from a backup, and backups do not contain the original files. There is nothing to check against the recorded fingerprint.'
          : 'This record was typed in and has no file, so there is nothing to check.',
      };
    }

    const fileExists = await this.storage.exists(row.storageKey);
    const actualHash = fileExists ? await this.storage.computeFileSha256(row.storageKey) : null;
    const verified = Boolean(fileExists && row.sha256Hash && actualHash === row.sha256Hash);

    await this.auditService.record({
      investigationId,
      actorId: userId,
      actionType: 'evidence.verified',
      targetType: 'evidence',
      targetId: evidenceId,
      afterState: {
        verified,
        fileExists,
        expectedHash: row.sha256Hash,
        actualHash,
      },
      metadata: { investigationTitle: inv.title },
    });

    return {
      evidenceId,
      hasFile: true,
      fileExists,
      expectedHash: row.sha256Hash,
      actualHash,
      verified,
      checkedAt,
      note: verified
        ? 'SHA-256 digest matches the immutable stored file byte-for-byte. Note: a matching hash establishes content equivalence, not independent authenticity or origin.'
        : fileExists
          ? 'INTEGRITY ALERT: Stored file bytes no longer match the recorded import SHA-256 digest.'
          : 'INTEGRITY ALERT: Original stored file could not be located in isolated storage.',
    };
  }

  async reprocess(
    userId: string,
    investigationId: string,
    evidenceId: string,
  ): Promise<EvidenceDetail> {
    const inv = await this.requireOwnedInvestigation(userId, investigationId);
    const [row] = await this.database.db
      .select()
      .from(evidence)
      .where(and(eq(evidence.id, evidenceId), eq(evidence.investigationId, investigationId)))
      .limit(1);

    if (!row) {
      throw new NotFoundError('This evidence no longer exists.');
    }
    if (!row.storageKey) {
      throw new BadRequestError('This evidence has no file to read again.');
    }

    const bytes = await this.storage.readBuffer(row.storageKey);
    const declaredMime =
      typeof row.provenance?.declaredMime === 'string' ? row.provenance.declaredMime : row.mimeType;

    const pipelineOut = await this.pipeline.run({
      bytes,
      filename: row.originalFilename,
      declaredMime,
      precomputedSha256: row.sha256Hash ?? undefined,
      inflate: nodeInflate,
    });

    await this.database.db.transaction(async (tx) => {
      const now = new Date();
      await tx.delete(extractedContents).where(eq(extractedContents.evidenceId, evidenceId));

      if (pipelineOut.results.length > 0) {
        await tx.insert(extractedContents).values(
          pipelineOut.results.map((res) => ({
            evidenceId,
            processorName: res.processorName,
            contentType: res.contentType,
            extractedText: res.extractedText,
            metadata: { ...res.metadata, durationMs: res.durationMs },
            status: res.status,
            errorMessage: res.errorMessage,
          })),
        );
      }

      await tx
        .update(evidence)
        .set({
          processingStatus: pipelineOut.overallStatus,
          processingError: pipelineOut.processingError,
          updatedAt: now,
        })
        .where(eq(evidence.id, evidenceId));

      await this.auditService.record(
        {
          investigationId,
          actorId: userId,
          actionType: 'evidence.reprocessed',
          targetType: 'evidence',
          targetId: evidenceId,
          afterState: {
            processingStatus: pipelineOut.overallStatus,
            processorsRun: pipelineOut.results.map((r) => r.processorName),
          },
          metadata: { investigationTitle: inv.title },
        },
        tx,
      );
    });

    return this.getById(userId, investigationId, evidenceId);
  }

  async getFileDownload(
    userId: string,
    investigationId: string,
    evidenceId: string,
    wantInline: boolean,
  ) {
    await this.requireOwnedInvestigation(userId, investigationId);
    const [row] = await this.database.db
      .select()
      .from(evidence)
      .where(and(eq(evidence.id, evidenceId), eq(evidence.investigationId, investigationId)))
      .limit(1);

    if (!row || !row.storageKey) {
      throw new NotFoundError('This evidence has no file.');
    }

    const exists = await this.storage.exists(row.storageKey);
    if (!exists) {
      throw new NotFoundError('The file is missing from storage.');
    }

    const mime = row.mimeType ?? 'application/octet-stream';
    const allowInline = wantInline && SAFE_INLINE_MIMES.has(mime);
    const filename = sanitizeFilename(row.originalFilename ?? `${row.id}.bin`);

    return {
      stream: this.storage.createReadStream(row.storageKey),
      mimeType: allowInline ? mime : 'application/octet-stream',
      disposition: attachmentDisposition(filename, allowInline),
      fileSize: row.fileSize,
    };
  }

  async remove(userId: string, investigationId: string, evidenceId: string): Promise<void> {
    const current = await this.getById(userId, investigationId, evidenceId);
    const [row] = await this.database.db
      .select({ storageKey: evidence.storageKey })
      .from(evidence)
      .where(eq(evidence.id, evidenceId))
      .limit(1);

    const linkedHyp = await this.database.db
      .select({ hypothesisId: hypothesisEvidence.hypothesisId })
      .from(hypothesisEvidence)
      .where(eq(hypothesisEvidence.evidenceId, evidenceId))
      .limit(1);

    if (linkedHyp.length > 0) {
      throw new ConflictError(
        'A theory relies on this evidence. Unlink it there first.',
      );
    }

    await this.database.db.transaction(async (tx) => {
      await dropEvidenceReferences(tx, investigationId, evidenceId);
      await tx
        .delete(evidence)
        .where(and(eq(evidence.id, evidenceId), eq(evidence.investigationId, investigationId)));

      await tx
        .update(investigations)
        .set({ updatedAt: new Date() })
        .where(eq(investigations.id, investigationId));

      await this.auditService.record(
        {
          investigationId,
          actorId: userId,
          actionType: 'evidence.deleted',
          targetType: 'evidence',
          targetId: evidenceId,
          beforeState: {
            title: current.title,
            originalFilename: current.originalFilename,
            sha256Hash: current.sha256Hash,
          },
          metadata: { investigationTitle: current.investigationTitle },
        },
        tx,
      );
    });

    if (row?.storageKey) {
      await this.storage.deleteBlob(row.storageKey).catch(() => {});
    }
  }

  async listLinkTargets(userId: string, investigationId: string) {
    await this.requireOwnedInvestigation(userId, investigationId);
    const db = this.database.db;

    const [entityRows, eventRows] = await Promise.all([
      db
        .select({
          id: entities.id,
          entityType: entities.entityType,
          name: entities.name,
          description: entities.description,
        })
        .from(entities)
        .where(eq(entities.investigationId, investigationId))
        .orderBy(asc(entities.name)),
      db
        .select({
          id: events.id,
          title: events.title,
          category: events.category,
          startTimestamp: events.startTimestamp,
          rawDateText: events.rawDateText,
        })
        .from(events)
        .where(eq(events.investigationId, investigationId))
        .orderBy(desc(events.createdAt)),
    ]);

    return {
      entities: entityRows.map((e) => ({
        id: e.id,
        entityType: e.entityType as EntityType,
        name: e.name,
        description: e.description,
      })),
      events: eventRows.map((e) => ({
        id: e.id,
        title: e.title,
        category: e.category,
        startTimestamp: e.startTimestamp ? e.startTimestamp.toISOString() : null,
        rawDateText: e.rawDateText,
      })),
    };
  }

  async linkEntity(
    userId: string,
    investigationId: string,
    evidenceId: string,
    input: LinkEvidenceEntityInput,
  ): Promise<EvidenceDetail> {
    const current = await this.getById(userId, investigationId, evidenceId);

    await this.database.db.transaction(async (tx) => {
      let entityId: string;
      let entityName: string;

      if ('entityId' in input) {
        const [ent] = await tx
          .select()
          .from(entities)
          .where(and(eq(entities.id, input.entityId), eq(entities.investigationId, investigationId)))
          .limit(1);
        if (!ent) {
          throw new NotFoundError('This person or thing is not in this case.');
        }
        entityId = ent.id;
        entityName = ent.name;
      } else {
        const [created] = await tx
          .insert(entities)
          .values({
            investigationId,
            entityType: input.createEntity.entityType,
            name: input.createEntity.name,
            description: input.createEntity.description,
            createdBy: userId,
          })
          .returning();
        entityId = created!.id;
        entityName = created!.name;

        await this.auditService.record(
          {
            investigationId,
            actorId: userId,
            actionType: 'entity.created',
            targetType: 'entity',
            targetId: entityId,
            afterState: {
              name: created!.name,
              entityType: created!.entityType,
            },
            metadata: { investigationTitle: current.investigationTitle },
          },
          tx,
        );
      }

      await tx
        .insert(evidenceEntities)
        .values({ evidenceId, entityId })
        .onConflictDoNothing();

      await this.auditService.record(
        {
          investigationId,
          actorId: userId,
          actionType: 'evidence.linked',
          targetType: 'evidence',
          targetId: evidenceId,
          afterState: { linkedEntityId: entityId, linkedEntityName: entityName },
          metadata: { investigationTitle: current.investigationTitle, linkKind: 'entity' },
        },
        tx,
      );
    });

    return this.getById(userId, investigationId, evidenceId);
  }

  async unlinkEntity(
    userId: string,
    investigationId: string,
    evidenceId: string,
    entityId: string,
  ): Promise<EvidenceDetail> {
    const current = await this.getById(userId, investigationId, evidenceId);

    await this.database.db.transaction(async (tx) => {
      await tx
        .delete(evidenceEntities)
        .where(
          and(eq(evidenceEntities.evidenceId, evidenceId), eq(evidenceEntities.entityId, entityId)),
        );

      await this.auditService.record(
        {
          investigationId,
          actorId: userId,
          actionType: 'evidence.unlinked',
          targetType: 'evidence',
          targetId: evidenceId,
          beforeState: { linkedEntityId: entityId },
          metadata: { investigationTitle: current.investigationTitle, linkKind: 'entity' },
        },
        tx,
      );
    });

    return this.getById(userId, investigationId, evidenceId);
  }

  async linkEvent(
    userId: string,
    investigationId: string,
    evidenceId: string,
    input: LinkEvidenceEventInput,
  ): Promise<EvidenceDetail> {
    const current = await this.getById(userId, investigationId, evidenceId);

    await this.database.db.transaction(async (tx) => {
      let eventId: string;
      let eventTitle: string;

      if ('eventId' in input) {
        const [evt] = await tx
          .select()
          .from(events)
          .where(and(eq(events.id, input.eventId), eq(events.investigationId, investigationId)))
          .limit(1);
        if (!evt) {
          throw new NotFoundError('This event is not in this case.');
        }
        eventId = evt.id;
        eventTitle = evt.title;
      } else {
        const startTs = input.createEvent.startTimestamp
          ? new Date(input.createEvent.startTimestamp)
          : null;
        const [created] = await tx
          .insert(events)
          .values({
            investigationId,
            title: input.createEvent.title,
            category: input.createEvent.category,
            description: input.createEvent.description,
            rawDateText: input.createEvent.rawDateText ?? null,
            startTimestamp: startTs,
            timestampPrecision: startTs
              ? 'exact'
              : input.createEvent.rawDateText
                ? 'approximate'
                : 'unknown',
            supportingEvidenceIds: [evidenceId],
            createdBy: userId,
          })
          .returning();
        eventId = created!.id;
        eventTitle = created!.title;

        await this.auditService.record(
          {
            investigationId,
            actorId: userId,
            actionType: 'event.created',
            targetType: 'event',
            targetId: eventId,
            afterState: {
              title: created!.title,
              category: created!.category,
              rawDateText: created!.rawDateText,
            },
            metadata: { investigationTitle: current.investigationTitle },
          },
          tx,
        );
      }

      await tx.insert(evidenceEvents).values({ evidenceId, eventId }).onConflictDoNothing();

      await this.auditService.record(
        {
          investigationId,
          actorId: userId,
          actionType: 'evidence.linked',
          targetType: 'evidence',
          targetId: evidenceId,
          afterState: { linkedEventId: eventId, linkedEventTitle: eventTitle },
          metadata: { investigationTitle: current.investigationTitle, linkKind: 'event' },
        },
        tx,
      );
    });

    return this.getById(userId, investigationId, evidenceId);
  }

  async unlinkEvent(
    userId: string,
    investigationId: string,
    evidenceId: string,
    eventId: string,
  ): Promise<EvidenceDetail> {
    const current = await this.getById(userId, investigationId, evidenceId);

    await this.database.db.transaction(async (tx) => {
      await tx
        .delete(evidenceEvents)
        .where(
          and(eq(evidenceEvents.evidenceId, evidenceId), eq(evidenceEvents.eventId, eventId)),
        );
      await tx
        .update(events)
        .set({ supportingEvidenceIds: sql`${events.supportingEvidenceIds} - ${evidenceId}::text` })
        .where(and(eq(events.id, eventId), eq(events.investigationId, investigationId)));

      await this.auditService.record(
        {
          investigationId,
          actorId: userId,
          actionType: 'evidence.unlinked',
          targetType: 'evidence',
          targetId: evidenceId,
          beforeState: { linkedEventId: eventId },
          metadata: { investigationTitle: current.investigationTitle, linkKind: 'event' },
        },
        tx,
      );
    });

    return this.getById(userId, investigationId, evidenceId);
  }
}
