import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { REQUIRED_PERMISSION } from './permission.decorator';
import { IS_AUTHENTICATED_ONLY_KEY, IS_PUBLIC_KEY } from './public.decorator';

/**
 * Deny-by-default guard (SEC-02). Authentication middleware must already have
 * set request.actor from a verified token; this guard never trusts client
 * supplied identity fields. Public routes (health live only) pass explicitly.
 * Non-public routes additionally require @RequirePermission metadata.
 * Final scoped authorization stays in PostgreSQL (require_permission).
 */
@Injectable()
export class PermissionGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const actor = context.switchToHttp().getRequest().actor;
    if (!actor?.userId || !actor?.staffId) {
      throw new UnauthorizedException({ code: 'AUTHENTICATION_REQUIRED' });
    }
    const required = this.reflector.getAllAndOverride<string>(
      REQUIRED_PERMISSION,
      [context.getHandler(), context.getClass()],
    );
    if (!required) {
      const authenticatedOnly = this.reflector.getAllAndOverride<boolean>(
        IS_AUTHENTICATED_ONLY_KEY,
        [context.getHandler(), context.getClass()],
      );
      if (authenticatedOnly) return true;
      throw new ForbiddenException({ code: 'PERMISSION_METADATA_REQUIRED' });
    }
    if (
      !Array.isArray(actor.permissions) ||
      !actor.permissions.includes(required)
    ) {
      throw new ForbiddenException({ code: 'PERMISSION_DENIED' });
    }
    return true;
  }
}
