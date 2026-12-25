import type { FastifyInstance } from 'fastify';
import {
  reportSectionQuerySchema,
  restoreBackupSchema,
  sanitizeFilename,
  uuidSchema,
} from '@obscura/shared';
import type { DemoService } from '../services/demo-service.js';
import type { ReportService } from '../services/report-service.js';

export function registerReportAndDemoRoutes(
  app: FastifyInstance,
  reportService: ReportService,
  demoService: DemoService,
  requireAuth: (req: any, reply: any) => Promise<void>,
): void {
  // ─── Structured Investigation Reports (Preview, JSON Export, PDF Export) ───

  app.get(
    '/api/v1/investigations/:id/report',
    { preHandler: requireAuth },
    async (request) => {
      const params = request.params as { id: string };
      const id = uuidSchema.parse(params.id);
      return reportService.generateReport(request.authSession!.user.id, id, {
        recordAudit: false,
        format: 'preview',
      });
    },
  );

  app.get(
    '/api/v1/investigations/:id/report/json',
    { preHandler: requireAuth },
    async (request, reply) => {
      const params = request.params as { id: string };
      const id = uuidSchema.parse(params.id);
      const report = await reportService.generateReport(request.authSession!.user.id, id, {
        recordAudit: true,
        format: 'json',
      });
      const safeBase = sanitizeFilename(
        report.summary.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 60) || 'report',
      );
      reply.header('Content-Type', 'application/json; charset=utf-8');
      reply.header('Content-Disposition', `attachment; filename="obscura-report-${safeBase}.json"`);
      reply.header('X-Content-Type-Options', 'nosniff');
      return reply.send(JSON.stringify(report, null, 2));
    },
  );

  app.get(
    '/api/v1/investigations/:id/report/pdf',
    { preHandler: requireAuth },
    async (request, reply) => {
      const params = request.params as { id: string };
      const id = uuidSchema.parse(params.id);
      const sections = reportSectionQuerySchema.parse(request.query ?? {});
      const { bytes, filename } = await reportService.generatePdfReport(
        request.authSession!.user.id,
        id,
        sections,
      );
      reply.header('Content-Type', 'application/pdf');
      reply.header('Content-Disposition', `attachment; filename="${filename}"`);
      reply.header('Content-Length', String(bytes.byteLength));
      reply.header('X-Content-Type-Options', 'nosniff');
      reply.header('Cache-Control', 'no-store');
      return reply.send(Buffer.from(bytes));
    },
  );

  // ─── Secure Checksummed Investigation Backup & Restore ─────────────────────

  app.get(
    '/api/v1/investigations/:id/backup',
    { preHandler: requireAuth },
    async (request, reply) => {
      const params = request.params as { id: string };
      const id = uuidSchema.parse(params.id);
      const archive = await reportService.exportBackup(request.authSession!.user.id, id);
      const safeBase = sanitizeFilename(
        archive.payload.investigation.title
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .slice(0, 50) || 'case',
      );
      reply.header('Content-Type', 'application/json; charset=utf-8');
      reply.header(
        'Content-Disposition',
        `attachment; filename="obscura-backup-${safeBase}.json"`,
      );
      reply.header('X-Content-Type-Options', 'nosniff');
      return reply.send(JSON.stringify(archive, null, 2));
    },
  );

  app.post(
    '/api/v1/investigations/restore',
    { preHandler: requireAuth },
    async (request, reply) => {
      const rawBody = request.body as { payload?: unknown } | null | undefined;
      const archive = restoreBackupSchema.parse(request.body);
      const restored = await reportService.restoreBackup(
        request.authSession!.user.id,
        archive,
        rawBody?.payload,
      );
      return reply.status(201).send(restored);
    },
  );

  // ─── Fictional Demonstration Investigation Seeding & Reset ─────────────────

  app.post('/api/v1/demo/seed', { preHandler: requireAuth }, async (request, reply) => {
    const result = await demoService.seedDemo(request.authSession!.user.id);
    return reply.status(result.alreadyExisted ? 200 : 201).send(result);
  });

  app.post('/api/v1/demo/reset', { preHandler: requireAuth }, async (request, reply) => {
    const result = await demoService.resetDemo(request.authSession!.user.id);
    return reply.status(201).send(result);
  });
}
