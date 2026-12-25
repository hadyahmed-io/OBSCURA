import type { FastifyInstance } from 'fastify';
import {
  createHypothesisSchema,
  linkHypothesisEvidenceSchema,
  listHypothesesQuerySchema,
  updateHypothesisSchema,
  uuidSchema,
} from '@obscura/shared';
import type { HypothesisService } from '../services/hypothesis-service.js';

export function registerHypothesisRoutes(
  app: FastifyInstance,
  hypothesisService: HypothesisService,
  requireAuth: (req: any, reply: any) => Promise<void>,
): void {
  app.get('/api/v1/hypotheses', { preHandler: requireAuth }, async (request) => {
    const query = listHypothesesQuerySchema.parse(request.query);
    return hypothesisService.list(request.authSession!.user.id, query);
  });

  app.get(
    '/api/v1/investigations/:id/hypotheses',
    { preHandler: requireAuth },
    async (request) => {
      const params = request.params as { id: string };
      const id = uuidSchema.parse(params.id);
      return hypothesisService.getInvestigationHypotheses(request.authSession!.user.id, id);
    },
  );

  app.post(
    '/api/v1/investigations/:id/hypotheses',
    { preHandler: requireAuth },
    async (request, reply) => {
      const params = request.params as { id: string };
      const id = uuidSchema.parse(params.id);
      const input = createHypothesisSchema.parse(request.body);
      const created = await hypothesisService.create(request.authSession!.user.id, id, input);
      return reply.status(201).send(created);
    },
  );

  app.get(
    '/api/v1/investigations/:id/hypotheses/:hypothesisId',
    { preHandler: requireAuth },
    async (request) => {
      const params = request.params as { id: string; hypothesisId: string };
      const id = uuidSchema.parse(params.id);
      const hypothesisId = uuidSchema.parse(params.hypothesisId);
      return hypothesisService.getById(request.authSession!.user.id, id, hypothesisId);
    },
  );

  app.patch(
    '/api/v1/investigations/:id/hypotheses/:hypothesisId',
    { preHandler: requireAuth },
    async (request) => {
      const params = request.params as { id: string; hypothesisId: string };
      const id = uuidSchema.parse(params.id);
      const hypothesisId = uuidSchema.parse(params.hypothesisId);
      const input = updateHypothesisSchema.parse(request.body);
      return hypothesisService.update(request.authSession!.user.id, id, hypothesisId, input);
    },
  );

  app.delete(
    '/api/v1/investigations/:id/hypotheses/:hypothesisId',
    { preHandler: requireAuth },
    async (request) => {
      const params = request.params as { id: string; hypothesisId: string };
      const id = uuidSchema.parse(params.id);
      const hypothesisId = uuidSchema.parse(params.hypothesisId);
      await hypothesisService.remove(request.authSession!.user.id, id, hypothesisId);
      return { ok: true };
    },
  );

  app.put(
    '/api/v1/investigations/:id/hypotheses/:hypothesisId/evidence',
    { preHandler: requireAuth },
    async (request) => {
      const params = request.params as { id: string; hypothesisId: string };
      const id = uuidSchema.parse(params.id);
      const hypothesisId = uuidSchema.parse(params.hypothesisId);
      const input = linkHypothesisEvidenceSchema.parse(request.body);
      return hypothesisService.linkEvidence(request.authSession!.user.id, id, hypothesisId, input);
    },
  );

  app.delete(
    '/api/v1/investigations/:id/hypotheses/:hypothesisId/evidence/:evidenceId',
    { preHandler: requireAuth },
    async (request) => {
      const params = request.params as { id: string; hypothesisId: string; evidenceId: string };
      const id = uuidSchema.parse(params.id);
      const hypothesisId = uuidSchema.parse(params.hypothesisId);
      const evidenceId = uuidSchema.parse(params.evidenceId);
      return hypothesisService.unlinkEvidence(
        request.authSession!.user.id,
        id,
        hypothesisId,
        evidenceId,
      );
    },
  );
}
