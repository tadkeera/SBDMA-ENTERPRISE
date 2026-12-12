import { Module } from '@nestjs/common';
import { AuthorizationCommandRunner } from '../../common/authz/authorization-command.runner';
import { OutboxService } from '../../common/outbox/outbox.service';
import { HoldsCommandService } from './holds-command.service';
@Module({ providers: [AuthorizationCommandRunner, OutboxService, HoldsCommandService], exports: [HoldsCommandService] })
export class HoldsModule {}
