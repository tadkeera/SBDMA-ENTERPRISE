import { Module } from '@nestjs/common';
import { AuthorizationCommandRunner } from '../../common/authz/authorization-command.runner';
import { OutboxService } from '../../common/outbox/outbox.service';
import { DocumentsCommandService } from './documents-command.service';
import { DocumentsController } from './documents.controller';

@Module({
  controllers: [DocumentsController],
  providers: [AuthorizationCommandRunner, OutboxService, DocumentsCommandService],
  exports: [DocumentsCommandService],
})
export class DocumentsModule {}
