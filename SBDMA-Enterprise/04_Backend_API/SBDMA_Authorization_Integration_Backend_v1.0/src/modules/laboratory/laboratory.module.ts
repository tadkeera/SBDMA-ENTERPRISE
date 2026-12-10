import { Module } from '@nestjs/common';
import { AuthorizationCommandRunner } from '../../common/authz/authorization-command.runner';
import { LaboratoryCommandService } from './laboratory-command.service';
@Module({ providers: [AuthorizationCommandRunner, LaboratoryCommandService], exports: [LaboratoryCommandService] })
export class LaboratoryModule {}
