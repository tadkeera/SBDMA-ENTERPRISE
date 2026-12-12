import {
  MiddlewareConsumer,
  Module,
  NestModule,
  RequestMethod,
} from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AuthenticationMiddleware } from './common/auth/authentication.middleware';
import { PermissionGuard } from './common/auth/permission.guard';
import { AuthorizationModule } from './common/authz/authorization.module';
import { AllExceptionsFilter } from './common/errors/all-exceptions.filter';
import { DatabaseModule } from './common/database/database.module';
import { DocumentsModule } from './modules/documents/documents.module';
import { RegulatoryModule } from './modules/regulatory/regulatory.module';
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
import { ImportModule } from './modules/import/import.module';
import { RegistrationModule } from './modules/registration/registration.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    ThrottlerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => [
        {
          name: 'default',
          ttl: Number(config.get('THROTTLE_TTL_MS') ?? 60_000),
          limit: Number(config.get('THROTTLE_LIMIT') ?? 300),
        },
      ],
    }),
    DatabaseModule, HealthModule, IdentityModule, AuthorizationModule, DocumentsModule, RegulatoryModule,
    WorkflowModule, InventoryModule, HoldsModule, TransportModule,
    LaboratoryModule, InspectionModule, ComplaintsModule, RecallModule,
    ReportingModule, IntegrationModule, ImportModule, RegistrationModule,
  ],
  providers: [
    // Global flood protection runs before authentication/authorization work.
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: PermissionGuard },
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer
      .apply(AuthenticationMiddleware)
      .forRoutes({ path: '*', method: RequestMethod.ALL });
  }
}
