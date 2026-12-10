import { Module } from '@nestjs/common';
import { AuthorizationCommandRunner } from '../../common/authz/authorization-command.runner';
import { OutboxService } from '../../common/outbox/outbox.service';
import { LaboratoryController } from './laboratory.controller';
import { LaboratoryCommandService } from './laboratory-command.service';

@Module({
  controllers: [LaboratoryController],
  providers: [AuthorizationCommandRunner, OutboxService, LaboratoryCommandService],
  exports: [LaboratoryCommandService],
})
export class LaboratoryModule {}
