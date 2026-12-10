import { Module } from '@nestjs/common';
import { AuthorizationCommandRunner } from '../../common/authz/authorization-command.runner';
import { InventoryCommandService } from './inventory-command.service';
@Module({ providers: [AuthorizationCommandRunner, InventoryCommandService], exports: [InventoryCommandService] })
export class InventoryModule {}
