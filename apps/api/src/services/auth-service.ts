import { and, desc, eq, isNull, sessions, users, type ObscuraDatabase } from '@obscura/database';
import type {
  AuthSessionPayload,
  ChangePasswordInput,
  LoginInput,
  RegisterInput,
  UserPublic,
  UserRole,
} from '@obscura/shared';
import {
  ConflictError,
  NotFoundError,
  UnauthorizedError,
} from '../errors/http-errors.js';
import {
  generateOpaqueToken,
  hashPassword,
  hashToken,
  verifyPassword,
} from '../utils/crypto.js';
import type { AuditService } from './audit-service.js';

export interface AuthenticatedSession {
  sessionId: string;
  user: UserPublic;
  csrfToken: string;
  expiresAt: Date;
}

export interface SessionSummary {
  id: string;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: string;
  expiresAt: string;
  isCurrent: boolean;
}

export interface SessionMeta {
  ipAddress?: string;
  userAgent?: string;
}

function toPublicUser(row: typeof users.$inferSelect): UserPublic {
  return {
    id: row.id,
    email: row.email,
    displayName: row.displayName,
    role: row.role as UserRole,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export class AuthService {
  constructor(
    private readonly database: ObscuraDatabase,
    private readonly auditService: AuditService,
    private readonly sessionTtlHours: number,
  ) {}

  async register(
    input: RegisterInput,
    meta: SessionMeta,
  ): Promise<{ payload: AuthSessionPayload; rawToken: string }> {
    const db = this.database.db;

    const existing = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, input.email))
      .limit(1);

    if (existing.length > 0) {
      throw new ConflictError('An account with this email address already exists.');
    }

    const passwordHash = await hashPassword(input.password);
    const rawToken = generateOpaqueToken(32);
    const tokenHash = hashToken(rawToken);
    const csrfToken = generateOpaqueToken(32);
    const expiresAt = new Date(Date.now() + this.sessionTtlHours * 3600 * 1000);

    const createdUser = await db.transaction(async (tx) => {
      const [user] = await tx
        .insert(users)
        .values({
          email: input.email,
          displayName: input.displayName,
          passwordHash,
          role: 'investigator',
        })
        .returning();

      await tx.insert(sessions).values({
        userId: user!.id,
        tokenHash,
        csrfToken,
        expiresAt,
        ipAddress: meta.ipAddress ?? null,
        userAgent: meta.userAgent ?? null,
      });

      await this.auditService.record(
        {
          actorId: user!.id,
          actionType: 'auth.registered',
          targetType: 'user',
          targetId: user!.id,
          afterState: {
            email: user!.email,
            displayName: user!.displayName,
            role: user!.role,
          },
          metadata: { ipAddress: meta.ipAddress ?? null },
        },
        tx,
      );

      return user!;
    });

    return {
      rawToken,
      payload: {
        user: toPublicUser(createdUser),
        csrfToken,
        expiresAt: expiresAt.toISOString(),
      },
    };
  }

  async login(
    input: LoginInput,
    meta: SessionMeta,
  ): Promise<{ payload: AuthSessionPayload; rawToken: string }> {
    const db = this.database.db;

    const [user] = await db
      .select()
      .from(users)
      .where(eq(users.email, input.email))
      .limit(1);

    if (!user) {
      throw new UnauthorizedError('Invalid email or password.');
    }

    const valid = await verifyPassword(input.password, user.passwordHash);
    if (!valid) {
      throw new UnauthorizedError('Invalid email or password.');
    }

    const rawToken = generateOpaqueToken(32);
    const tokenHash = hashToken(rawToken);
    const csrfToken = generateOpaqueToken(32);
    const expiresAt = new Date(Date.now() + this.sessionTtlHours * 3600 * 1000);

    await db.transaction(async (tx) => {
      await tx.insert(sessions).values({
        userId: user.id,
        tokenHash,
        csrfToken,
        expiresAt,
        ipAddress: meta.ipAddress ?? null,
        userAgent: meta.userAgent ?? null,
      });

      await this.auditService.record(
        {
          actorId: user.id,
          actionType: 'auth.login',
          targetType: 'session',
          targetId: user.id,
          metadata: { ipAddress: meta.ipAddress ?? null },
        },
        tx,
      );
    });

    return {
      rawToken,
      payload: {
        user: toPublicUser(user),
        csrfToken,
        expiresAt: expiresAt.toISOString(),
      },
    };
  }

  async authenticate(rawToken: string | undefined): Promise<AuthenticatedSession | null> {
    if (!rawToken) {
      return null;
    }

    const tokenHash = hashToken(rawToken);
    const rows = await this.database.db
      .select({
        session: sessions,
        user: users,
      })
      .from(sessions)
      .innerJoin(users, eq(sessions.userId, users.id))
      .where(and(eq(sessions.tokenHash, tokenHash), isNull(sessions.revokedAt)))
      .limit(1);

    const match = rows[0];
    if (!match) {
      return null;
    }

    if (match.session.expiresAt.getTime() <= Date.now()) {
      return null;
    }

    return {
      sessionId: match.session.id,
      user: toPublicUser(match.user),
      csrfToken: match.session.csrfToken,
      expiresAt: match.session.expiresAt,
    };
  }

  async logout(sessionId: string, userId: string): Promise<void> {
    await this.database.db.transaction(async (tx) => {
      await tx
        .update(sessions)
        .set({ revokedAt: new Date() })
        .where(and(eq(sessions.id, sessionId), eq(sessions.userId, userId)));

      await this.auditService.record(
        {
          actorId: userId,
          actionType: 'auth.logout',
          targetType: 'session',
          targetId: sessionId,
        },
        tx,
      );
    });
  }

  async listActiveSessions(userId: string, currentSessionId: string): Promise<SessionSummary[]> {
    const rows = await this.database.db
      .select()
      .from(sessions)
      .where(and(eq(sessions.userId, userId), isNull(sessions.revokedAt)))
      .orderBy(desc(sessions.createdAt));

    const now = Date.now();
    return rows
      .filter((row) => row.expiresAt.getTime() > now)
      .map((row) => ({
        id: row.id,
        ipAddress: row.ipAddress,
        userAgent: row.userAgent,
        createdAt: row.createdAt.toISOString(),
        expiresAt: row.expiresAt.toISOString(),
        isCurrent: row.id === currentSessionId,
      }));
  }

  async revokeSession(userId: string, targetSessionId: string): Promise<void> {
    const updated = await this.database.db
      .update(sessions)
      .set({ revokedAt: new Date() })
      .where(
        and(
          eq(sessions.id, targetSessionId),
          eq(sessions.userId, userId),
          isNull(sessions.revokedAt),
        ),
      )
      .returning({ id: sessions.id });

    if (updated.length === 0) {
      throw new NotFoundError('Session not found or already revoked.');
    }
  }

  async changePassword(userId: string, input: ChangePasswordInput): Promise<void> {
    const db = this.database.db;
    const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
    if (!user) {
      throw new NotFoundError('User account not found.');
    }

    const matches = await verifyPassword(input.currentPassword, user.passwordHash);
    if (!matches) {
      throw new UnauthorizedError('Current password is incorrect.');
    }

    const nextHash = await hashPassword(input.newPassword);
    await db.transaction(async (tx) => {
      await tx
        .update(users)
        .set({ passwordHash: nextHash, updatedAt: new Date() })
        .where(eq(users.id, userId));

      await this.auditService.record(
        {
          actorId: userId,
          actionType: 'auth.password_changed',
          targetType: 'user',
          targetId: userId,
        },
        tx,
      );
    });
  }
}
