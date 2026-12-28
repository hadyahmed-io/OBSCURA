import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import multipart from '@fastify/multipart';
import rateLimit from '@fastify/rate-limit';
import { createDatabase, type ObscuraDatabase } from '@obscura/database';
import { LocalEvidenceStorage } from '@obscura/storage';
import Fastify, { type FastifyInstance } from 'fastify';
import { ZodError } from 'zod';
import { loadConfig, type AppConfig } from './config/env.js';
import { AppError } from './errors/http-errors.js';
import { createAuthHooks } from './plugins/auth-guard.js';
import { registerAnalysisAndSearchRoutes } from './routes/analysis-routes.js';
import { registerAuthRoutes } from './routes/auth-routes.js';
import { registerEvidenceRoutes } from './routes/evidence-routes.js';
import { registerGraphRoutes } from './routes/graph-routes.js';
import { registerHypothesisRoutes } from './routes/hypothesis-routes.js';
import { registerInvestigationRoutes } from './routes/investigation-routes.js';
import { registerReportAndDemoRoutes } from './routes/report-demo-routes.js';
import { registerTimelineRoutes } from './routes/timeline-routes.js';
import { AnalysisService } from './services/analysis-service.js';
import { AuditService } from './services/audit-service.js';
import { AuthService } from './services/auth-service.js';
import { DemoService } from './services/demo-service.js';
import { EvidenceService } from './services/evidence-service.js';
import { GraphService } from './services/graph-service.js';
import { HypothesisService } from './services/hypothesis-service.js';
import { InvestigationService } from './services/investigation-service.js';
import { ReportService } from './services/report-service.js';
import { SearchService } from './services/search-service.js';
import { TimelineService } from './services/timeline-service.js';

export interface BuildAppOptions {
  config?: Partial<AppConfig>;
  database?: ObscuraDatabase;
  storage?: LocalEvidenceStorage;
  logger?: boolean;
}

export interface BuiltApp {
  app: FastifyInstance;
  database: ObscuraDatabase;
  storage: LocalEvidenceStorage;
  config: AppConfig;
}

export async function buildApp(options: BuildAppOptions = {}): Promise<BuiltApp> {
  const config = loadConfig(options.config);
  const ownsDatabase = !options.database;
  const database =
    options.database ?? (await createDatabase({ connectionString: config.DATABASE_URL }));
  await database.migrate();
  const storage = options.storage ?? new LocalEvidenceStorage(config.STORAGE_ROOT);

  const startedAtMs = Date.now();

  const app = Fastify({
    // Uploads are streamed and have their own limit. Only restoring a backup needs more than this.
    bodyLimit: 5 * 1024 * 1024,
    logger:
      options.logger ??
      (config.NODE_ENV === 'development'
        ? { level: 'info' }
        : config.NODE_ENV === 'production'
          ? { level: 'warn' }
          : false),
  });

  await app.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:', 'blob:'],
        objectSrc: ["'none'"],
        frameAncestors: ["'none'"],
      },
    },
    frameguard: { action: 'deny' },
    referrerPolicy: { policy: 'no-referrer' },
  });

  await app.register(cors, {
    origin: config.CORS_ORIGIN.split(',').map((o) => o.trim()),
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'X-CSRF-Token'],
  });

  await app.register(cookie);

  await app.register(multipart, {
    limits: {
      files: 1,
      fields: 30,
      fileSize: config.MAX_UPLOAD_BYTES + 1024,
    },
  });

  await app.register(rateLimit, {
    max: config.NODE_ENV === 'test' ? 5000 : config.RATE_LIMIT_MAX,
    timeWindow: '1 minute',
  });

  const auditService = new AuditService(database);
  const authService = new AuthService(database, auditService, config.SESSION_TTL_HOURS);
  const investigationService = new InvestigationService(database, auditService, storage);
  const evidenceService = new EvidenceService(
    database,
    storage,
    auditService,
    config.MAX_UPLOAD_BYTES,
  );
  const graphService = new GraphService(database, auditService);
  const timelineService = new TimelineService(database, auditService);
  const searchService = new SearchService(database, investigationService, auditService);
  const analysisService = new AnalysisService(database, auditService);
  const hypothesisService = new HypothesisService(database, auditService);
  const reportService = new ReportService(
    database,
    auditService,
    investigationService,
    graphService,
    timelineService,
    analysisService,
    hypothesisService,
  );
  const demoService = new DemoService(database, auditService, analysisService, storage);
  const { attachSession, requireAuth } = createAuthHooks(authService, config.SESSION_COOKIE_NAME);

  app.decorateRequest('authSession', null);
  app.addHook('preHandler', attachSession);

  app.get('/api/v1/health', async () => {
    const healthy = await database.healthCheck();
    return {
      status: healthy ? 'ok' : 'degraded',
      service: 'obscura-api',
      databaseDriver: database.driver,
      uptimeSeconds: Math.floor((Date.now() - startedAtMs) / 1000),
      timestamp: new Date().toISOString(),
    };
  });

  registerAuthRoutes(app, authService, config, requireAuth);
  registerInvestigationRoutes(
    app,
    investigationService,
    auditService,
    database.driver,
    startedAtMs,
    requireAuth,
  );
  registerEvidenceRoutes(app, evidenceService, requireAuth);
  registerGraphRoutes(app, graphService, requireAuth);
  registerTimelineRoutes(app, timelineService, requireAuth);
  registerAnalysisAndSearchRoutes(app, searchService, analysisService, requireAuth);
  registerHypothesisRoutes(app, hypothesisService, requireAuth);
  registerReportAndDemoRoutes(app, reportService, demoService, requireAuth);

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof ZodError) {
      const fieldErrors: Record<string, string[]> = {};
      for (const issue of error.issues) {
        const key = issue.path.join('.') || '_root';
        const list = fieldErrors[key] ?? [];
        list.push(issue.message);
        fieldErrors[key] = list;
      }
      return reply.status(400).send({
        error: {
          code: 'VALIDATION_ERROR',
          message: error.issues[0]?.message ?? 'Request validation failed.',
          details: { fieldErrors },
        },
      });
    }

    if (error instanceof AppError) {
      return reply.status(error.statusCode).send({
        error: {
          code: error.code,
          message: error.message,
          ...(error.details ? { details: error.details } : {}),
        },
      });
    }

    const fastifyErr = error as { statusCode?: number; code?: string; message?: string };
    if (fastifyErr.statusCode === 429) {
      return reply.status(429).send({
        error: {
          code: 'RATE_LIMITED',
          message: 'Too many requests. Please wait before retrying.',
        },
      });
    }

    // Errors Fastify raises itself for requests it cannot read. They are the caller's to fix,
    // so they keep their own status instead of being reported as a server fault.
    const status = fastifyErr.statusCode;
    if (status !== undefined && status >= 400 && status < 500) {
      const known: Record<number, { code: string; message: string }> = {
        413: {
          code: 'PAYLOAD_TOO_LARGE',
          message: `This is larger than the server accepts. Files can be up to ${Math.round(config.MAX_UPLOAD_BYTES / (1024 * 1024))} MB.`,
        },
        415: { code: 'UNSUPPORTED_MEDIA_TYPE', message: 'The server cannot read this kind of request.' },
      };
      return reply.status(status).send({
        error: known[status] ?? { code: 'BAD_REQUEST', message: 'The request could not be read.' },
      });
    }

    request.log.error(error, 'Unhandled API error');
    return reply.status(500).send({
      error: {
        code: 'INTERNAL_SERVER_ERROR',
        message: 'An unexpected server error occurred.',
      },
    });
  });

  app.setNotFoundHandler((_request, reply) =>
    reply.status(404).send({
      error: { code: 'NOT_FOUND', message: 'There is nothing at this address.' },
    }),
  );

  if (ownsDatabase) {
    app.addHook('onClose', async () => {
      await database.close();
    });
  }

  return { app, database, storage, config };
}
