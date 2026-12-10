import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { DatabaseModule } from './common/database/database.module';
import { HealthModule } from './modules/health/health.module';
import { IdentityModule } from './modules/identity/identity.module';
import { WorkflowModule } from './modules/workflow/workflow.module';
import { InventoryModule } from './modules/inventory/inventory.module';
import { HoldsModule } from './modules/holds/holds.module';
import { TransportModule } from './modules/transport/transport.module';
import { LaboratoryModule } from './modules/laboratory/laboratory.module';
import { InspectionModule } from './modules/inspection/inspection.module';
import { ComplaintsModule } from './modules/complaints/complaints.module';
import { RecallModule } from './modules/recall/recall.module';
import { ReportingModule } from './modules/reporting/reporting.module';
import { IntegrationModule } from './modules/integration/integration.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    DatabaseModule, HealthModule, IdentityModule, WorkflowModule,
    InventoryModule, HoldsModule, TransportModule, LaboratoryModule,
    InspectionModule, ComplaintsModule, RecallModule, ReportingModule,
    IntegrationModule,
  ],
})
export class AppModule {}
