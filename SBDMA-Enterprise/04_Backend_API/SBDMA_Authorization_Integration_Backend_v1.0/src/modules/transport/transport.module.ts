import { Module } from '@nestjs/common';
import { AuthorizationCommandRunner } from '../../common/authz/authorization-command.runner';
import { TransportCommandService } from './transport-command.service';
@Module({ providers: [AuthorizationCommandRunner, TransportCommandService], exports: [TransportCommandService] })
export class TransportModule {}
