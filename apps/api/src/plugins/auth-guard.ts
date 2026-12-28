import type { FastifyReply, FastifyRequest } from 'fastify';
import { ForbiddenError, UnauthorizedError } from '../errors/http-errors.js';
import type { AuthenticatedSession, AuthService } from '../services/auth-service.js';
import { timingSafeStringEqual } from '../utils/crypto.js';

declare module 'fastify' {
  interface FastifyRequest {
    authSession: AuthenticatedSession | null;
  }
}

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export function createAuthHooks(authService: AuthService, cookieName: string) {
  async function attachSession(request: FastifyRequest): Promise<void> {
    const rawToken = request.cookies[cookieName];
    request.authSession = await authService.authenticate(rawToken);
  }

  async function requireAuth(request: FastifyRequest, _reply: FastifyReply): Promise<void> {
    if (!request.authSession) {
      throw new UnauthorizedError('Sign in to continue.');
    }
    if (MUTATING_METHODS.has(request.method)) {
      const csrfHeader = request.headers['x-csrf-token'];
      const headerValue = Array.isArray(csrfHeader) ? csrfHeader[0] : csrfHeader;
      if (!headerValue || !timingSafeStringEqual(headerValue, request.authSession.csrfToken)) {
        throw new ForbiddenError('Your sign-in needs refreshing. Reload the page and try again.');
      }
    }
  }

  return { attachSession, requireAuth };
}
