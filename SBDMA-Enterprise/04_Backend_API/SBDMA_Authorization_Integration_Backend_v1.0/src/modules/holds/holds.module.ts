import { Module } from '@nestjs/common';
import { AuthorizationCommandRunner } from '../../common/authz/authorization-command.runner';
import { HoldsCommandService } from './holds-command.service';
@Module({ providers: [AuthorizationCommandRunner, HoldsCommandService], exports: [HoldsCommandService] })
export class HoldsModule {}
