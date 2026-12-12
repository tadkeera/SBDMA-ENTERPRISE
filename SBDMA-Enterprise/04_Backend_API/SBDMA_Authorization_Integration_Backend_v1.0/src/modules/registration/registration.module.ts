import { Module } from '@nestjs/common';
import { AuthorizationCommandRunner } from '../../common/authz/authorization-command.runner';
import { OutboxService } from '../../common/outbox/outbox.service';
import { RegistrationCommandService } from './registration-command.service';
import { RegistrationController } from './registration.controller';
import { RegistrationQueryService } from './registration-query.service';

@Module({
  controllers: [RegistrationController],
  providers: [
    AuthorizationCommandRunner,
    OutboxService,
    RegistrationCommandService,
    RegistrationQueryService,
  ],
  exports: [RegistrationCommandService, RegistrationQueryService],
})
export class RegistrationModule {}
