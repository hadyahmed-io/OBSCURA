import type { FastifyInstance } from 'fastify';
import {
  changePasswordSchema,
  loginSchema,
  registerSchema,
  uuidSchema,
} from '@obscura/shared';
import type { AppConfig } from '../config/env.js';
import type { AuthService } from '../services/auth-service.js';

export function registerAuthRoutes(
  app: FastifyInstance,
  authService: AuthService,
  config: AppConfig,
  requireAuth: (req: any, reply: any) => Promise<void>,
): void {
  const cookieOptions = {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: config.NODE_ENV === 'production',
    path: '/',
    maxAge: config.SESSION_TTL_HOURS * 3600,
  };

  app.post(
    '/api/v1/auth/register',
    {
      config: {
        rateLimit: {
          max: config.NODE_ENV === 'test' ? 200 : 10,
          timeWindow: '1 minute',
        },
      },
    },
    async (request, reply) => {
      const input = registerSchema.parse(request.body);
      const { payload, rawToken } = await authService.register(input, {
        ipAddress: request.ip,
        userAgent: request.headers['user-agent'],
      });
      reply.setCookie(config.SESSION_COOKIE_NAME, rawToken, cookieOptions);
      return reply.status(201).send(payload);
    },
  );

  app.post(
    '/api/v1/auth/login',
    {
      config: {
        rateLimit: {
          max: config.NODE_ENV === 'test' ? 200 : 15,
          timeWindow: '1 minute',
        },
      },
    },
    async (request, reply) => {
      const input = loginSchema.parse(request.body);
      const { payload, rawToken } = await authService.login(input, {
        ipAddress: request.ip,
        userAgent: request.headers['user-agent'],
      });
      reply.setCookie(config.SESSION_COOKIE_NAME, rawToken, cookieOptions);
      return reply.status(200).send(payload);
    },
  );

  app.get('/api/v1/auth/me', { preHandler: requireAuth }, async (request) => {
    const session = request.authSession!;
    return {
      user: session.user,
      csrfToken: session.csrfToken,
      expiresAt: session.expiresAt.toISOString(),
    };
  });

  app.post('/api/v1/auth/logout', { preHandler: requireAuth }, async (request, reply) => {
    const session = request.authSession!;
    await authService.logout(session.sessionId, session.user.id);
    reply.clearCookie(config.SESSION_COOKIE_NAME, { path: '/' });
    return reply.status(200).send({ ok: true });
  });

  app.get('/api/v1/auth/sessions', { preHandler: requireAuth }, async (request) => {
    const session = request.authSession!;
    const active = await authService.listActiveSessions(session.user.id, session.sessionId);
    return { sessions: active };
  });

  app.delete('/api/v1/auth/sessions/:sessionId', { preHandler: requireAuth }, async (request) => {
    const session = request.authSession!;
    const params = request.params as { sessionId: string };
    const targetId = uuidSchema.parse(params.sessionId);
    await authService.revokeSession(session.user.id, targetId);
    return { ok: true };
  });

  app.post('/api/v1/auth/change-password', { preHandler: requireAuth }, async (request) => {
    const session = request.authSession!;
    const input = changePasswordSchema.parse(request.body);
    await authService.changePassword(session.user.id, session.sessionId, input);
    return { ok: true };
  });
}
