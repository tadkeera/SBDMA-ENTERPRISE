import { Module } from '@nestjs/common';
import { AuthorizationCommandRunner } from '../../common/authz/authorization-command.runner';
import { OutboxService } from '../../common/outbox/outbox.service';
import { ImportCommandService } from './import-command.service';
import { ImportController } from './import.controller';
import { ImportQueryService } from './import-query.service';

@Module({
  controllers: [ImportController],
  providers: [
    AuthorizationCommandRunner,
    OutboxService,
    ImportCommandService,
    ImportQueryService,
  ],
  exports: [ImportCommandService, ImportQueryService],
})
export class ImportModule {}
