import { Module } from '@nestjs/common';
import { ApprovalsController } from './approvals.controller';
import { AutomationController } from './automation.controller';
import { FieldsController } from './fields.controller';
import { ConfigExportController } from './export.controller';
import { ConfigImportController } from './import.controller';
import { ConfigHistoryController } from './history.controller';
import { NumberingController } from './numbering.controller';
import { WorkflowsController } from './workflows.controller';

@Module({
  controllers: [
    ApprovalsController,
    AutomationController,
    ConfigExportController,
    ConfigImportController,
    ConfigHistoryController,
    FieldsController,
    NumberingController,
    WorkflowsController,
  ],
})
export class ConfigEngineModule {}
