import { Module } from '@nestjs/common';
import { AuthorizationCommandRunner } from '../../common/authz/authorization-command.runner';
import { OutboxService } from '../../common/outbox/outbox.service';
import { ComplaintsCommandService } from './complaints-command.service';
import { ComplaintsController } from './complaints.controller';

@Module({
  controllers: [ComplaintsController],
  providers: [AuthorizationCommandRunner, OutboxService, ComplaintsCommandService],
  exports: [ComplaintsCommandService],
})
export class ComplaintsModule {}
