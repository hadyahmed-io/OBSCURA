import type { FastifyInstance } from 'fastify';
import {
  createTimelineEventSchema,
  listEventsQuerySchema,
  updateTimelineEventSchema,
  uuidSchema,
} from '@obscura/shared';
import type { TimelineService } from '../services/timeline-service.js';

export function registerTimelineRoutes(
  app: FastifyInstance,
  timelineService: TimelineService,
  requireAuth: (req: any, reply: any) => Promise<void>,
): void {
  app.get('/api/v1/events', { preHandler: requireAuth }, async (request) => {
    const query = listEventsQuerySchema.parse(request.query);
    return timelineService.listEvents(request.authSession!.user.id, query);
  });

  app.get('/api/v1/investigations/:id/timeline', { preHandler: requireAuth }, async (request) => {
    const params = request.params as { id: string };
    const id = uuidSchema.parse(params.id);
    return timelineService.getInvestigationTimeline(request.authSession!.user.id, id);
  });

  app.get('/api/v1/investigations/:id/events', { preHandler: requireAuth }, async (request) => {
    const params = request.params as { id: string };
    const id = uuidSchema.parse(params.id);
    const query = listEventsQuerySchema.parse({
      ...(request.query as Record<string, unknown>),
      investigationId: id,
    });
    return timelineService.listEvents(request.authSession!.user.id, query);
  });

  app.post(
    '/api/v1/investigations/:id/events',
    { preHandler: requireAuth },
    async (request, reply) => {
      const params = request.params as { id: string };
      const id = uuidSchema.parse(params.id);
      const input = createTimelineEventSchema.parse(request.body);
      const created = await timelineService.createEvent(request.authSession!.user.id, id, input);
      return reply.status(201).send(created);
    },
  );

  app.get(
    '/api/v1/investigations/:id/events/:eventId',
    { preHandler: requireAuth },
    async (request) => {
      const params = request.params as { id: string; eventId: string };
      const id = uuidSchema.parse(params.id);
      const eventId = uuidSchema.parse(params.eventId);
      return timelineService.getEventById(request.authSession!.user.id, id, eventId);
    },
  );

  app.patch(
    '/api/v1/investigations/:id/events/:eventId',
    { preHandler: requireAuth },
    async (request) => {
      const params = request.params as { id: string; eventId: string };
      const id = uuidSchema.parse(params.id);
      const eventId = uuidSchema.parse(params.eventId);
      const input = updateTimelineEventSchema.parse(request.body);
      return timelineService.updateEvent(request.authSession!.user.id, id, eventId, input);
    },
  );

  app.delete(
    '/api/v1/investigations/:id/events/:eventId',
    { preHandler: requireAuth },
    async (request) => {
      const params = request.params as { id: string; eventId: string };
      const id = uuidSchema.parse(params.id);
      const eventId = uuidSchema.parse(params.eventId);
      await timelineService.deleteEvent(request.authSession!.user.id, id, eventId);
      return { ok: true };
    },
  );
}
