import type { FastifyInstance } from 'fastify';
import {
  createEntitySchema,
  createRelationshipSchema,
  listEntitiesQuerySchema,
  saveGraphLayoutSchema,
  updateEntitySchema,
  updateRelationshipSchema,
  uuidSchema,
} from '@obscura/shared';
import type { GraphService } from '../services/graph-service.js';

export function registerGraphRoutes(
  app: FastifyInstance,
  graphService: GraphService,
  requireAuth: (req: any, reply: any) => Promise<void>,
): void {
  app.get('/api/v1/entities', { preHandler: requireAuth }, async (request) => {
    const query = listEntitiesQuerySchema.parse(request.query);
    return graphService.listEntities(request.authSession!.user.id, query);
  });

  app.get('/api/v1/investigations/:id/entities', { preHandler: requireAuth }, async (request) => {
    const params = request.params as { id: string };
    const id = uuidSchema.parse(params.id);
    const query = listEntitiesQuerySchema.parse({
      ...(request.query as Record<string, unknown>),
      investigationId: id,
    });
    return graphService.listEntities(request.authSession!.user.id, query);
  });

  app.post(
    '/api/v1/investigations/:id/entities',
    { preHandler: requireAuth },
    async (request, reply) => {
      const params = request.params as { id: string };
      const id = uuidSchema.parse(params.id);
      const input = createEntitySchema.parse(request.body);
      const created = await graphService.createEntity(request.authSession!.user.id, id, input);
      return reply.status(201).send(created);
    },
  );

  app.get(
    '/api/v1/investigations/:id/entities/:entityId',
    { preHandler: requireAuth },
    async (request) => {
      const params = request.params as { id: string; entityId: string };
      const id = uuidSchema.parse(params.id);
      const entityId = uuidSchema.parse(params.entityId);
      return graphService.getEntityById(request.authSession!.user.id, id, entityId);
    },
  );

  app.patch(
    '/api/v1/investigations/:id/entities/:entityId',
    { preHandler: requireAuth },
    async (request) => {
      const params = request.params as { id: string; entityId: string };
      const id = uuidSchema.parse(params.id);
      const entityId = uuidSchema.parse(params.entityId);
      const input = updateEntitySchema.parse(request.body);
      return graphService.updateEntity(request.authSession!.user.id, id, entityId, input);
    },
  );

  app.delete(
    '/api/v1/investigations/:id/entities/:entityId',
    { preHandler: requireAuth },
    async (request) => {
      const params = request.params as { id: string; entityId: string };
      const id = uuidSchema.parse(params.id);
      const entityId = uuidSchema.parse(params.entityId);
      await graphService.deleteEntity(request.authSession!.user.id, id, entityId);
      return { ok: true };
    },
  );

  app.get('/api/v1/investigations/:id/graph', { preHandler: requireAuth }, async (request) => {
    const params = request.params as { id: string };
    const id = uuidSchema.parse(params.id);
    return graphService.getInvestigationGraph(request.authSession!.user.id, id);
  });

  app.put(
    '/api/v1/investigations/:id/graph/layout',
    { preHandler: requireAuth },
    async (request) => {
      const params = request.params as { id: string };
      const id = uuidSchema.parse(params.id);
      const input = saveGraphLayoutSchema.parse(request.body);
      return graphService.saveLayout(request.authSession!.user.id, id, input);
    },
  );

  app.post(
    '/api/v1/investigations/:id/relationships',
    { preHandler: requireAuth },
    async (request, reply) => {
      const params = request.params as { id: string };
      const id = uuidSchema.parse(params.id);
      const input = createRelationshipSchema.parse(request.body);
      const created = await graphService.createRelationship(
        request.authSession!.user.id,
        id,
        input,
      );
      return reply.status(201).send(created);
    },
  );

  app.patch(
    '/api/v1/investigations/:id/relationships/:relationshipId',
    { preHandler: requireAuth },
    async (request) => {
      const params = request.params as { id: string; relationshipId: string };
      const id = uuidSchema.parse(params.id);
      const relationshipId = uuidSchema.parse(params.relationshipId);
      const input = updateRelationshipSchema.parse(request.body);
      return graphService.updateRelationship(
        request.authSession!.user.id,
        id,
        relationshipId,
        input,
      );
    },
  );

  app.delete(
    '/api/v1/investigations/:id/relationships/:relationshipId',
    { preHandler: requireAuth },
    async (request) => {
      const params = request.params as { id: string; relationshipId: string };
      const id = uuidSchema.parse(params.id);
      const relationshipId = uuidSchema.parse(params.relationshipId);
      await graphService.deleteRelationship(request.authSession!.user.id, id, relationshipId);
      return { ok: true };
    },
  );
}
