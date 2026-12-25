import type { FastifyInstance } from 'fastify';
import {
  createManualEvidenceSchema,
  linkEvidenceEntitySchema,
  linkEvidenceEventSchema,
  listEvidenceQuerySchema,
  updateEvidenceSchema,
  uploadEvidenceMetaSchema,
  uuidSchema,
} from '@obscura/shared';
import { BadRequestError } from '../errors/http-errors.js';
import type { EvidenceService } from '../services/evidence-service.js';

function parseMultipartFieldJson<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string' || raw.trim().length === 0) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function registerEvidenceRoutes(
  app: FastifyInstance,
  evidenceService: EvidenceService,
  requireAuth: (req: any, reply: any) => Promise<void>,
): void {
  app.get('/api/v1/evidence', { preHandler: requireAuth }, async (request) => {
    const query = listEvidenceQuerySchema.parse(request.query);
    return evidenceService.list(request.authSession!.user.id, query);
  });

  app.get('/api/v1/investigations/:id/evidence', { preHandler: requireAuth }, async (request) => {
    const params = request.params as { id: string };
    const id = uuidSchema.parse(params.id);
    const query = listEvidenceQuerySchema.parse({
      ...(request.query as Record<string, unknown>),
      investigationId: id,
    });
    return evidenceService.list(request.authSession!.user.id, query);
  });

  app.post(
    '/api/v1/investigations/:id/evidence/upload',
    { preHandler: requireAuth },
    async (request, reply) => {
      const params = request.params as { id: string };
      const id = uuidSchema.parse(params.id);
      const userId = request.authSession!.user.id;

      // Verify ownership before streaming untrusted multipart bytes to disk.
      await evidenceService.assertInvestigationAccess(userId, id);

      const fields: Record<string, string> = {};
      let storedBlob: import('@obscura/storage').StoredBlobResult | null = null;
      let originalFilename = 'evidence.bin';
      let declaredMime: string | null = null;
      let fileTruncated = false;

      try {
        // Consume every multipart part to EOF so request.raw reaches `complete === true`
        // before Fastify sends the JSON response (preventing premature TCP RST on Windows/proxies).
        for await (const part of request.parts()) {
          if (part.type === 'file') {
            if (!storedBlob) {
              originalFilename = part.filename || 'evidence.bin';
              declaredMime = part.mimetype || null;
              storedBlob = await evidenceService.storeUploadedStream(id, part.file);
              if (part.file.truncated) {
                fileTruncated = true;
              }
            } else {
              // Drain any unexpected extra file part cleanly
              for await (const _chunk of part.file) {
                // discard
              }
            }
          } else {
            fields[part.fieldname] =
              typeof part.value === 'string' ? part.value : String(part.value ?? '');
          }
        }
      } catch (err) {
        if (storedBlob) {
          await evidenceService.discardStoredBlob(storedBlob.storageKey);
        }
        throw err;
      }

      if (fileTruncated) {
        if (storedBlob) {
          await evidenceService.discardStoredBlob(storedBlob.storageKey);
        }
        throw new BadRequestError('Uploaded file exceeds maximum permitted upload size.');
      }

      if (!storedBlob) {
        throw new BadRequestError('A file upload part is required.');
      }

      const rawTags = fields.tags;
      let parsedTags: string[] = [];
      if (rawTags) {
        if (rawTags.trim().startsWith('[')) {
          parsedTags = parseMultipartFieldJson<string[]>(rawTags, []);
        } else {
          parsedTags = rawTags
            .split(',')
            .map((t) => t.trim())
            .filter(Boolean);
        }
      }

      let meta;
      try {
        meta = uploadEvidenceMetaSchema.parse({
          title: fields.title || undefined,
          evidenceType: fields.evidenceType || undefined,
          description: fields.description ?? '',
          source: fields.source ?? '',
          notes: fields.notes ?? '',
          clientSha256: fields.clientSha256 || undefined,
          tags: parsedTags,
          provenance: parseMultipartFieldJson<Record<string, unknown>>(fields.provenance, {}),
        });
      } catch (err) {
        await evidenceService.discardStoredBlob(storedBlob.storageKey);
        throw err;
      }

      const created = await evidenceService.uploadFile(userId, id, {
        filename: originalFilename,
        declaredMime,
        stored: storedBlob,
        meta,
      });

      return reply.status(201).send(created);
    },
  );

  app.post(
    '/api/v1/investigations/:id/evidence/manual',
    { preHandler: requireAuth },
    async (request, reply) => {
      const params = request.params as { id: string };
      const id = uuidSchema.parse(params.id);
      const input = createManualEvidenceSchema.parse(request.body);
      const created = await evidenceService.createManual(request.authSession!.user.id, id, input);
      return reply.status(201).send(created);
    },
  );

  app.get(
    '/api/v1/investigations/:id/evidence/:evidenceId',
    { preHandler: requireAuth },
    async (request) => {
      const params = request.params as { id: string; evidenceId: string };
      const id = uuidSchema.parse(params.id);
      const evidenceId = uuidSchema.parse(params.evidenceId);
      return evidenceService.getById(request.authSession!.user.id, id, evidenceId);
    },
  );

  app.patch(
    '/api/v1/investigations/:id/evidence/:evidenceId',
    { preHandler: requireAuth },
    async (request) => {
      const params = request.params as { id: string; evidenceId: string };
      const id = uuidSchema.parse(params.id);
      const evidenceId = uuidSchema.parse(params.evidenceId);
      const input = updateEvidenceSchema.parse(request.body);
      return evidenceService.updateMetadata(request.authSession!.user.id, id, evidenceId, input);
    },
  );

  app.post(
    '/api/v1/investigations/:id/evidence/:evidenceId/verify',
    { preHandler: requireAuth },
    async (request) => {
      const params = request.params as { id: string; evidenceId: string };
      const id = uuidSchema.parse(params.id);
      const evidenceId = uuidSchema.parse(params.evidenceId);
      return evidenceService.verifyIntegrity(request.authSession!.user.id, id, evidenceId);
    },
  );

  app.post(
    '/api/v1/investigations/:id/evidence/:evidenceId/reprocess',
    { preHandler: requireAuth },
    async (request) => {
      const params = request.params as { id: string; evidenceId: string };
      const id = uuidSchema.parse(params.id);
      const evidenceId = uuidSchema.parse(params.evidenceId);
      return evidenceService.reprocess(request.authSession!.user.id, id, evidenceId);
    },
  );

  app.get(
    '/api/v1/investigations/:id/evidence/:evidenceId/file',
    { preHandler: requireAuth },
    async (request, reply) => {
      const params = request.params as { id: string; evidenceId: string };
      const query = request.query as { disposition?: string };
      const id = uuidSchema.parse(params.id);
      const evidenceId = uuidSchema.parse(params.evidenceId);
      const wantInline = query.disposition === 'inline';

      const file = await evidenceService.getFileDownload(
        request.authSession!.user.id,
        id,
        evidenceId,
        wantInline,
      );

      reply.header('Content-Type', file.mimeType);
      reply.header('Content-Disposition', file.disposition);
      reply.header('X-Content-Type-Options', 'nosniff');
      reply.header('Content-Security-Policy', "default-src 'none'; sandbox");
      reply.header('Cache-Control', 'private, no-store');
      if (file.fileSize !== null) {
        reply.header('Content-Length', String(file.fileSize));
      }
      return reply.send(file.stream);
    },
  );

  app.delete(
    '/api/v1/investigations/:id/evidence/:evidenceId',
    { preHandler: requireAuth },
    async (request) => {
      const params = request.params as { id: string; evidenceId: string };
      const id = uuidSchema.parse(params.id);
      const evidenceId = uuidSchema.parse(params.evidenceId);
      await evidenceService.remove(request.authSession!.user.id, id, evidenceId);
      return { ok: true };
    },
  );

  app.get(
    '/api/v1/investigations/:id/link-targets',
    { preHandler: requireAuth },
    async (request) => {
      const params = request.params as { id: string };
      const id = uuidSchema.parse(params.id);
      return evidenceService.listLinkTargets(request.authSession!.user.id, id);
    },
  );

  app.post(
    '/api/v1/investigations/:id/evidence/:evidenceId/entities',
    { preHandler: requireAuth },
    async (request, reply) => {
      const params = request.params as { id: string; evidenceId: string };
      const id = uuidSchema.parse(params.id);
      const evidenceId = uuidSchema.parse(params.evidenceId);
      const input = linkEvidenceEntitySchema.parse(request.body);
      const updated = await evidenceService.linkEntity(
        request.authSession!.user.id,
        id,
        evidenceId,
        input,
      );
      return reply.status(201).send(updated);
    },
  );

  app.delete(
    '/api/v1/investigations/:id/evidence/:evidenceId/entities/:entityId',
    { preHandler: requireAuth },
    async (request) => {
      const params = request.params as { id: string; evidenceId: string; entityId: string };
      const id = uuidSchema.parse(params.id);
      const evidenceId = uuidSchema.parse(params.evidenceId);
      const entityId = uuidSchema.parse(params.entityId);
      return evidenceService.unlinkEntity(request.authSession!.user.id, id, evidenceId, entityId);
    },
  );

  app.post(
    '/api/v1/investigations/:id/evidence/:evidenceId/events',
    { preHandler: requireAuth },
    async (request, reply) => {
      const params = request.params as { id: string; evidenceId: string };
      const id = uuidSchema.parse(params.id);
      const evidenceId = uuidSchema.parse(params.evidenceId);
      const input = linkEvidenceEventSchema.parse(request.body);
      const updated = await evidenceService.linkEvent(
        request.authSession!.user.id,
        id,
        evidenceId,
        input,
      );
      return reply.status(201).send(updated);
    },
  );

  app.delete(
    '/api/v1/investigations/:id/evidence/:evidenceId/events/:eventId',
    { preHandler: requireAuth },
    async (request) => {
      const params = request.params as { id: string; evidenceId: string; eventId: string };
      const id = uuidSchema.parse(params.id);
      const evidenceId = uuidSchema.parse(params.evidenceId);
      const eventId = uuidSchema.parse(params.eventId);
      return evidenceService.unlinkEvent(request.authSession!.user.id, id, evidenceId, eventId);
    },
  );
}
