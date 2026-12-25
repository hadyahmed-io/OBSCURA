import type { FastifyInstance } from 'fastify';
import {
  createInvestigationSchema,
  createNoteSchema,
  deleteInvestigationSchema,
  duplicateInvestigationSchema,
  listAuditQuerySchema,
  listInvestigationsQuerySchema,
  updateInvestigationSchema,
  updateNoteSchema,
  uuidSchema,
} from '@obscura/shared';
import type { DatabaseDriver } from '@obscura/database';
import type { AuditService } from '../services/audit-service.js';
import type { InvestigationService } from '../services/investigation-service.js';

export function registerInvestigationRoutes(
  app: FastifyInstance,
  investigationService: InvestigationService,
  auditService: AuditService,
  driver: DatabaseDriver,
  startedAtMs: number,
  requireAuth: (req: any, reply: any) => Promise<void>,
): void {
  app.get('/api/v1/dashboard', { preHandler: requireAuth }, async (request) => {
    return investigationService.getCommandCenter(
      request.authSession!.user.id,
      driver,
      startedAtMs,
    );
  });

  app.get('/api/v1/audit', { preHandler: requireAuth }, async (request) => {
    const query = listAuditQuerySchema.parse(request.query);
    return auditService.listForUser(request.authSession!.user.id, query);
  });

  app.get('/api/v1/investigations', { preHandler: requireAuth }, async (request) => {
    const query = listInvestigationsQuerySchema.parse(request.query);
    return investigationService.list(request.authSession!.user.id, query);
  });

  app.post('/api/v1/investigations', { preHandler: requireAuth }, async (request, reply) => {
    const input = createInvestigationSchema.parse(request.body);
    const created = await investigationService.create(request.authSession!.user.id, input);
    return reply.status(201).send(created);
  });

  app.get('/api/v1/investigations/:id', { preHandler: requireAuth }, async (request) => {
    const params = request.params as { id: string };
    const id = uuidSchema.parse(params.id);
    return investigationService.getById(request.authSession!.user.id, id);
  });

  app.patch('/api/v1/investigations/:id', { preHandler: requireAuth }, async (request) => {
    const params = request.params as { id: string };
    const id = uuidSchema.parse(params.id);
    const input = updateInvestigationSchema.parse(request.body);
    return investigationService.update(request.authSession!.user.id, id, input);
  });

  app.post('/api/v1/investigations/:id/archive', { preHandler: requireAuth }, async (request) => {
    const params = request.params as { id: string };
    const id = uuidSchema.parse(params.id);
    return investigationService.archive(request.authSession!.user.id, id);
  });

  app.post('/api/v1/investigations/:id/reopen', { preHandler: requireAuth }, async (request) => {
    const params = request.params as { id: string };
    const id = uuidSchema.parse(params.id);
    return investigationService.reopen(request.authSession!.user.id, id);
  });

  app.post(
    '/api/v1/investigations/:id/duplicate',
    { preHandler: requireAuth },
    async (request, reply) => {
      const params = request.params as { id: string };
      const id = uuidSchema.parse(params.id);
      const input = duplicateInvestigationSchema.parse(request.body ?? {});
      const duplicated = await investigationService.duplicate(
        request.authSession!.user.id,
        id,
        input,
      );
      return reply.status(201).send(duplicated);
    },
  );

  app.delete('/api/v1/investigations/:id', { preHandler: requireAuth }, async (request) => {
    const params = request.params as { id: string };
    const id = uuidSchema.parse(params.id);
    const input = deleteInvestigationSchema.parse(request.body);
    await investigationService.remove(request.authSession!.user.id, id, input.confirmTitle);
    return { ok: true };
  });

  app.post(
    '/api/v1/investigations/:id/notes',
    { preHandler: requireAuth },
    async (request, reply) => {
      const params = request.params as { id: string };
      const id = uuidSchema.parse(params.id);
      const input = createNoteSchema.parse(request.body);
      const note = await investigationService.createNote(request.authSession!.user.id, id, input);
      return reply.status(201).send(note);
    },
  );

  app.patch(
    '/api/v1/investigations/:id/notes/:noteId',
    { preHandler: requireAuth },
    async (request) => {
      const params = request.params as { id: string; noteId: string };
      const id = uuidSchema.parse(params.id);
      const noteId = uuidSchema.parse(params.noteId);
      const input = updateNoteSchema.parse(request.body);
      return investigationService.updateNote(request.authSession!.user.id, id, noteId, input);
    },
  );

  app.delete(
    '/api/v1/investigations/:id/notes/:noteId',
    { preHandler: requireAuth },
    async (request) => {
      const params = request.params as { id: string; noteId: string };
      const id = uuidSchema.parse(params.id);
      const noteId = uuidSchema.parse(params.noteId);
      await investigationService.deleteNote(request.authSession!.user.id, id, noteId);
      return { ok: true };
    },
  );
}
