import { Module } from '@nestjs/common';
import { AuthorizationCommandRunner } from '../../common/authz/authorization-command.runner';
import { OutboxService } from '../../common/outbox/outbox.service';
import { WorkflowCommandService } from './workflow-command.service';
import { WorkflowController } from './workflow.controller';

@Module({
  controllers: [WorkflowController],
  providers: [AuthorizationCommandRunner, OutboxService, WorkflowCommandService],
  exports: [WorkflowCommandService],
})
export class WorkflowModule {}
