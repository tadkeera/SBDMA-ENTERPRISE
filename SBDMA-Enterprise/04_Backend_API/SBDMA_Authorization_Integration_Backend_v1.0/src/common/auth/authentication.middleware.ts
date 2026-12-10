import { Inject, Injectable, NestMiddleware } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { NextFunction, Request, Response } from 'express';
import { DatabaseService } from '../database/database.service';
import { AccountLinker } from '../identity/account-linker.interface';
import { IdentityError } from '../identity/identity-error';
import { IdentityProviderAdapter } from '../identity/identity-provider.interface';
import {
  ACCOUNT_LINKER,
  IDENTITY_PROVIDER_ADAPTER,
} from '../identity/identity.tokens';
import { AuthenticatedActor } from './actor.decorator';

type ActorRequest = Request & { actor?: AuthenticatedActor };

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Fail-closed authentication (contract section 4, SEC-01). The actor is built
 * only from a verified token plus the server-side account link; identity
 * fields in bodies, headers like X-User-Id, or cookies are never read.
 * The only public path is GET health/live (liveness, no data).
 */
@Injectable()
export class AuthenticationMiddleware implements NestMiddleware {
  constructor(
    @Inject(IDENTITY_PROVIDER_ADAPTER)
    private readonly provider: IdentityProviderAdapter,
    @Inject(ACCOUNT_LINKER) private readonly linker: AccountLinker,
    private readonly db: DatabaseService,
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
      const identity = await this.provider.verifyToken(rawToken);
      const linked = await this.linker.findActiveUser(
        identity.issuer,
        identity.subject,
      );
      if (!linked) {
        throw new IdentityError('ACCOUNT_NOT_LINKED');
      }
      if (!linked.isActive) {
        throw new IdentityError('ACCOUNT_DISABLED');
      }
      const headerRequestId = req.headers['x-request-id'];
      const requestId =
        typeof headerRequestId === 'string' &&
        UUID_PATTERN.test(headerRequestId)
          ? headerRequestId
          : randomUUID();
      req.actor = {
        userId: linked.userId,
        staffId: linked.staffId,
        requestId,
        permissions: linked.permissions,
      };
      try {
        await this.linker.touchLastSeen(linked.identityId);
      } catch {
        // Last-seen bookkeeping must not break a valid authentication.
      }
      try {
        await this.db.query(
          `INSERT INTO audit.security_events(
             event_type, outcome, actor_user_id, external_identity_id,
             request_id, reason_code, details)
           VALUES ('IDENTITY_ACCEPTED', 'SUCCESS', $1, $2, $3, 'AUTHENTICATED', $4::jsonb)`,
          [
            linked.userId,
            linked.identityId,
            requestId,
            JSON.stringify({ issuer: identity.issuer }),
          ],
        );
      } catch {
        // Security-event recording is best-effort on the success path.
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
    if ((req.method ?? '').toUpperCase() !== 'GET') {
      return false;
    }
    const path = (req.path ?? req.url ?? '').split('?')[0];
    return path === '/health/live' || path.endsWith('/health/live');
  }
}
