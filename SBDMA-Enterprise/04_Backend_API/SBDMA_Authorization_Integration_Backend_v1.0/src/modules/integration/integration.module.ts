import { Module } from '@nestjs/common';
import { AuthorizationCommandRunner } from '../../common/authz/authorization-command.runner';
import { OutboxService } from '../../common/outbox/outbox.service';
import { IntegrationController } from './integration.controller';
import { NotificationsService } from './notifications.service';
import { OutboxPublisherService } from './outbox-publisher.service';
import { SchedulerService } from './scheduler.service';
import { SiamedImportService } from './siamed-import.service';

@Module({
  controllers: [IntegrationController],
  providers: [
    AuthorizationCommandRunner,
    OutboxService,
    SiamedImportService,
    NotificationsService,
    OutboxPublisherService,
    SchedulerService,
  ],
  exports: [SiamedImportService, OutboxPublisherService],
})
export class IntegrationModule {}
