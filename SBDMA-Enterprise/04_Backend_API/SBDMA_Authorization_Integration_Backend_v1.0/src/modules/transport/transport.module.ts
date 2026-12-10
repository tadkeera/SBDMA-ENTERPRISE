import { Module } from '@nestjs/common';
import { AuthorizationCommandRunner } from '../../common/authz/authorization-command.runner';
import { OutboxService } from '../../common/outbox/outbox.service';
import { TransportController } from './transport.controller';
import { TransportCommandService } from './transport-command.service';

@Module({
  controllers: [TransportController],
  providers: [AuthorizationCommandRunner, OutboxService, TransportCommandService],
  exports: [TransportCommandService],
})
export class TransportModule {}
