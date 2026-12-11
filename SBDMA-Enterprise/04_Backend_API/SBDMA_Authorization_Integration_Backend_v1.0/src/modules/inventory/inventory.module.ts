import { Module } from '@nestjs/common';
import { AuthorizationCommandRunner } from '../../common/authz/authorization-command.runner';
import { OutboxService } from '../../common/outbox/outbox.service';
import { HoldsModule } from '../holds/holds.module';
import { InventoryController } from './inventory.controller';
import { InventoryCommandService } from './inventory-command.service';

@Module({
  imports: [HoldsModule],
  controllers: [InventoryController],
  providers: [AuthorizationCommandRunner, OutboxService, InventoryCommandService],
  exports: [InventoryCommandService],
})
export class InventoryModule {}
