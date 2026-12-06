import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { CoreModule } from './core/core.module';
import { CsrfGuard } from './core/csrf.guard';
import { NulGuard } from './core/nul.guard';
import { HealthController } from './core/health.controller';
import { AuditModule } from './modules/audit/audit.module';
import { AdminModule } from './modules/admin/admin.module';
import { TeamsModule } from './modules/teams/teams.module';
import { AuthModule } from './modules/auth/auth.module';
import { ConfigEngineModule } from './modules/config/config.module';
import { AssetsModule } from './modules/assets/assets.module';
import { LocationsModule } from './modules/locations/locations.module';
import { HelpdeskModule } from './modules/helpdesk/helpdesk.module';
import { WorkOrdersModule } from './modules/work-orders/work-orders.module';
import { MobileModule } from './modules/mobile/mobile.module';
import { ComplianceModule } from './modules/compliance/compliance.module';
import { ContractorsModule } from './modules/contractors/contractors.module';
import { DocumentsModule } from './modules/documents/documents.module';
import { SafetyModule } from './modules/safety/safety.module';
import { ContractsModule } from './modules/contracts/contracts.module';
import { PpmModule } from './modules/ppm/ppm.module';
import { ViewsModule } from './modules/views/views.module';
import { RetentionModule } from './modules/retention/retention.module';
import { IntegrationModule } from './modules/integration/integration.module';
import { ReportsModule } from './modules/reports/reports.module';
import { PeopleModule } from './modules/people/people.module';
import { RolesModule } from './modules/roles/roles.module';
import { InspectionsModule } from './modules/inspections/inspections.module';

@Module({
  imports: [
    CoreModule,
    AuthModule,
    PeopleModule,
    RolesModule,
    InspectionsModule,
    AuditModule,
    AdminModule,
    TeamsModule,
    ConfigEngineModule,
    LocationsModule,
    AssetsModule,
    HelpdeskModule,
    WorkOrdersModule,
    MobileModule,
    PpmModule,
    ComplianceModule,
    ContractorsModule,
    DocumentsModule,
    SafetyModule,
    ContractsModule,
    ViewsModule,
    RetentionModule,
    IntegrationModule,
    ReportsModule,
  ],
  controllers: [HealthController],
  providers: [
    { provide: APP_GUARD, useClass: CsrfGuard },
    { provide: APP_GUARD, useClass: NulGuard },
  ],
})
export class AppModule {}
