import { Module } from '@nestjs/common';
import { AuthorizationCommandRunner } from '../../common/authz/authorization-command.runner';
import { ResourceAuthorizationService } from '../../common/authz/resource-authorization.service';
import { InspectionAuthorizationService } from './inspection-authorization.service';
@Module({ providers: [AuthorizationCommandRunner, ResourceAuthorizationService, InspectionAuthorizationService], exports: [InspectionAuthorizationService] })
export class InspectionModule {}
