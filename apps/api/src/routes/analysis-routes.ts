import type { FastifyInstance } from 'fastify';
import {
  createCustomRuleSchema,
  globalSearchQuerySchema,
  listInconsistenciesQuerySchema,
  reviewInconsistencySchema,
  searchSuggestQuerySchema,
  updateCustomRuleSchema,
  uuidSchema,
} from '@obscura/shared';
import type { AnalysisService } from '../services/analysis-service.js';
import type { SearchService } from '../services/search-service.js';

export function registerAnalysisAndSearchRoutes(
  app: FastifyInstance,
  searchService: SearchService,
  analysisService: AnalysisService,
  requireAuth: (req: any, reply: any) => Promise<void>,
): void {
  // ─── Upgraded Inverted-Index Global Search & Suggestions ───────────────────

  app.get('/api/v1/search', { preHandler: requireAuth }, async (request) => {
    const query = globalSearchQuerySchema.parse(request.query);
    return searchService.search(request.authSession!.user.id, query);
  });

  app.get('/api/v1/search/suggest', { preHandler: requireAuth }, async (request) => {
    const query = searchSuggestQuerySchema.parse(request.query);
    return searchService.suggest(request.authSession!.user.id, query);
  });

  // ─── Contradiction Detection & Inconsistency Review ────────────────────────

  app.get('/api/v1/inconsistencies', { preHandler: requireAuth }, async (request) => {
    const query = listInconsistenciesQuerySchema.parse(request.query);
    return analysisService.listInconsistencies(request.authSession!.user.id, query);
  });

  app.get(
    '/api/v1/investigations/:id/analysis',
    { preHandler: requireAuth },
    async (request) => {
      const params = request.params as { id: string };
      const id = uuidSchema.parse(params.id);
      return analysisService.getInvestigationAnalysis(request.authSession!.user.id, id);
    },
  );

  app.post(
    '/api/v1/investigations/:id/analysis/run',
    { preHandler: requireAuth },
    async (request) => {
      const params = request.params as { id: string };
      const id = uuidSchema.parse(params.id);
      return analysisService.runAnalysis(request.authSession!.user.id, id);
    },
  );

  app.patch(
    '/api/v1/investigations/:id/inconsistencies/:inconsistencyId',
    { preHandler: requireAuth },
    async (request) => {
      const params = request.params as { id: string; inconsistencyId: string };
      const id = uuidSchema.parse(params.id);
      const inconsistencyId = uuidSchema.parse(params.inconsistencyId);
      const input = reviewInconsistencySchema.parse(request.body);
      return analysisService.reviewInconsistency(
        request.authSession!.user.id,
        id,
        inconsistencyId,
        input,
      );
    },
  );

  // ─── Investigator-Defined Custom Rules ─────────────────────────────────────

  app.post(
    '/api/v1/investigations/:id/rules',
    { preHandler: requireAuth },
    async (request, reply) => {
      const params = request.params as { id: string };
      const id = uuidSchema.parse(params.id);
      const input = createCustomRuleSchema.parse(request.body);
      const created = await analysisService.createCustomRule(
        request.authSession!.user.id,
        id,
        input,
      );
      return reply.status(201).send(created);
    },
  );

  app.patch(
    '/api/v1/investigations/:id/rules/:ruleId',
    { preHandler: requireAuth },
    async (request) => {
      const params = request.params as { id: string; ruleId: string };
      const id = uuidSchema.parse(params.id);
      const ruleId = uuidSchema.parse(params.ruleId);
      const input = updateCustomRuleSchema.parse(request.body);
      return analysisService.updateCustomRule(request.authSession!.user.id, id, ruleId, input);
    },
  );

  app.delete(
    '/api/v1/investigations/:id/rules/:ruleId',
    { preHandler: requireAuth },
    async (request) => {
      const params = request.params as { id: string; ruleId: string };
      const id = uuidSchema.parse(params.id);
      const ruleId = uuidSchema.parse(params.ruleId);
      await analysisService.deleteCustomRule(request.authSession!.user.id, id, ruleId);
      return { ok: true };
    },
  );
}
