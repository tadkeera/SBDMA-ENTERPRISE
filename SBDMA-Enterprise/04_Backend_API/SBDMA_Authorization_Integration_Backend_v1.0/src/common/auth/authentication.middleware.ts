import { Injectable, NestMiddleware } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { NextFunction, Request, Response } from 'express';
import { AuthService } from '../identity/auth.service';
import { IdentityError } from '../identity/identity-error';
import { SessionService } from '../identity/session.service';
import { AuthenticatedActor } from './actor.decorator';

type ActorRequest = Request & {
  actor?: AuthenticatedActor;
  sessionId?: string;
};

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const PUBLIC_ROUTES: Array<{ method: string; suffix: string }> = [
  { method: 'GET', suffix: '/health/live' },
  { method: 'POST', suffix: '/auth/login' },
  { method: 'POST', suffix: '/auth/login/mfa' },
  { method: 'POST', suffix: '/auth/password-reset/redeem' },
  { method: 'POST', suffix: '/auth/bootstrap-admin' },
];

/**
 * Fail-closed local session authentication (SEC-01). The bearer credential is
 * an opaque, database-backed session token; the actor is built server-side
 * from the linked local account. Identity fields in bodies or headers such
 * as X-User-Id are never read. Public routes are the liveness probe and the
 * credential-entry endpoints only; everything else requires a FULL session.
 */
@Injectable()
export class AuthenticationMiddleware implements NestMiddleware {
  constructor(
    private readonly sessions: SessionService,
    private readonly auth: AuthService,
  ) {}

  async use(
    req: ActorRequest,
    _res: Response,
    next: NextFunction,
  ): Promise<void> {
    if (this.isPublicPath(req)) {
      next();
      return;
    }
    try {
      const header = req.headers.authorization;
      if (!header) {
        throw new IdentityError('AUTHENTICATION_REQUIRED');
      }
      const match = /^Bearer\s+(.+)$/i.exec(header.trim());
      if (!match) {
        throw new IdentityError('INVALID_TOKEN');
      }
      const rawToken = match[1].trim();
      const session = await this.sessions.validateFull(rawToken);
      const headerRequestId = req.headers['x-request-id'];
      const requestId =
        typeof headerRequestId === 'string' &&
        UUID_PATTERN.test(headerRequestId)
          ? headerRequestId
          : randomUUID();
      const actor = await this.auth.loadActor(session.userId, requestId);
      req.actor = actor;
      req.sessionId = session.sessionId;
      try {
        await this.sessions.touch(session.sessionId);
      } catch {
        // Last-seen bookkeeping must not break a valid authentication.
      }
      next();
    } catch (error) {
      if (error instanceof IdentityError) {
        throw error.toHttpException();
      }
      throw error;
    }
  }

  private isPublicPath(req: ActorRequest): boolean {
    const method = (req.method ?? '').toUpperCase();
    const path = (req.path ?? req.url ?? '').split('?')[0];
    return PUBLIC_ROUTES.some(
      (route) =>
        route.method === method &&
        (path === route.suffix || path.endsWith(route.suffix)),
    );
  }
}
