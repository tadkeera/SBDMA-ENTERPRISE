import { Module } from '@nestjs/common';
import { AuthorizationCommandRunner } from '../../common/authz/authorization-command.runner';
import { OutboxService } from '../../common/outbox/outbox.service';
import { ResourceAuthorizationService } from '../../common/authz/resource-authorization.service';
import { InspectionAuthorizationService } from './inspection-authorization.service';
import { InspectionCommandService } from './inspection-command.service';
import { InspectionController } from './inspection.controller';

@Module({
  controllers: [InspectionController],
  providers: [
    AuthorizationCommandRunner,
    ResourceAuthorizationService,
    InspectionAuthorizationService,
    OutboxService,
    InspectionCommandService,
  ],
  exports: [InspectionAuthorizationService, InspectionCommandService],
})
export class InspectionModule {}
