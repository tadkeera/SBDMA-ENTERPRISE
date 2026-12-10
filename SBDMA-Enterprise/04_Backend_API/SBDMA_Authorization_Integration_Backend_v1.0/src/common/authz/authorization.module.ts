import { Module } from '@nestjs/common';
import { AuthorizationCommandRunner } from './authorization-command.runner';
import { ResourceAuthorizationService } from './resource-authorization.service';

@Module({
  providers: [AuthorizationCommandRunner, ResourceAuthorizationService],
  exports: [AuthorizationCommandRunner, ResourceAuthorizationService],
})
export class AuthorizationModule {}
