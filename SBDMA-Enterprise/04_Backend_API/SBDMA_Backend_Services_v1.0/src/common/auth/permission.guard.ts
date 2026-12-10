import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { REQUIRED_PERMISSION } from './permission.decorator';

/**
 * Fail-closed guard. Authentication middleware must validate issuer, audience,
 * signature, expiry and map subject to core.app_users before setting request.actor.
 */
@Injectable()
export class PermissionGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}
  canActivate(context: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<string>(REQUIRED_PERMISSION, [
      context.getHandler(), context.getClass(),
    ]);
    if (!required) return true;
    const actor = context.switchToHttp().getRequest().actor;
    if (!actor?.userId || !Array.isArray(actor.permissions) ||
        !actor.permissions.includes(required)) {
      throw new ForbiddenException({ code: 'PERMISSION_DENIED' });
    }
    return true;
  }
}
