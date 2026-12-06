import { Module } from '@nestjs/common';
import { AutomationController } from './automation.controller';
import { FieldsController } from './fields.controller';
import { ConfigExportController } from './export.controller';
import { ConfigImportController } from './import.controller';
import { ConfigHistoryController } from './history.controller';
import { NumberingController } from './numbering.controller';
import { WorkflowsController } from './workflows.controller';

@Module({
  controllers: [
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
