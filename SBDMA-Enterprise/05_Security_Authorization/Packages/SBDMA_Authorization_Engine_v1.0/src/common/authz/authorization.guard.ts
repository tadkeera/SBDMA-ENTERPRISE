import {
  CanActivate, ExecutionContext, Injectable, UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthorizationService } from './authorization.service';
import { REQUIRED_PERMISSION } from './require-permission.decorator';
import { AuthorizationActor } from './authorization.types';

@Injectable()
export class AuthorizationGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly authorization: AuthorizationService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const permission = this.reflector.getAllAndOverride<string>(REQUIRED_PERMISSION, [
      context.getHandler(), context.getClass(),
    ]);
    if (!permission) return true;

    const request = context.switchToHttp().getRequest();
    const actor = request.actor as AuthorizationActor | undefined;
    if (!actor?.userId || !actor?.requestId) {
      throw new UnauthorizedException({ code: 'AUTHENTICATED_ACTOR_REQUIRED' });
    }

    // This guard deliberately authorizes only global-scoped endpoints.
    // Resource-scoped endpoints must re-authorize in their command transaction.
    await this.authorization.assertGlobal(actor, permission);
    return true;
  }
}
