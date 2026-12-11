import { Module } from '@nestjs/common';
import { AuthorizationCommandRunner } from '../../common/authz/authorization-command.runner';
import { OutboxService } from '../../common/outbox/outbox.service';
import { RegulatoryCommandService } from './regulatory-command.service';
import { RegulatoryController } from './regulatory.controller';

@Module({
  controllers: [RegulatoryController],
  providers: [AuthorizationCommandRunner, OutboxService, RegulatoryCommandService],
  exports: [RegulatoryCommandService],
})
export class RegulatoryModule {}
