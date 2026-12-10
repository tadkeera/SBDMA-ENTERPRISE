import { Controller, Get } from '@nestjs/common';
import { Actor, AuthenticatedActor } from '../../common/auth/actor.decorator';
import { AuthenticatedOnly } from '../../common/auth/public.decorator';

@Controller()
@AuthenticatedOnly()
export class MeController {
  @Get('me')
  me(@Actor() actor: AuthenticatedActor) {
    return {
      userId: actor.userId,
      staffId: actor.staffId,
      permissions: actor.permissions,
    };
  }

  @Get('me/permissions')
  permissions(@Actor() actor: AuthenticatedActor) {
    return { permissions: actor.permissions };
  }
}
