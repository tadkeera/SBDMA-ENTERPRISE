import { Module } from '@nestjs/common';
import { AuthorizationCommandRunner } from '../../common/authz/authorization-command.runner';
import { OutboxService } from '../../common/outbox/outbox.service';
import { RecallCommandService } from './recall-command.service';
import { RecallController } from './recall.controller';

@Module({
  controllers: [RecallController],
  providers: [AuthorizationCommandRunner, OutboxService, RecallCommandService],
  exports: [RecallCommandService],
})
export class RecallModule {}
