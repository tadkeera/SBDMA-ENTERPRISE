import { createParamDecorator, ExecutionContext } from '@nestjs/common';
export interface AuthenticatedActor {
  userId: string;
  staffId: string;
  requestId: string;
  facilityId?: string;
  permissions: string[];
}
export const Actor = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): AuthenticatedActor | undefined =>
    ctx.switchToHttp().getRequest().actor,
);
