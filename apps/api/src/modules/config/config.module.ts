import { Module } from '@nestjs/common';
import { FieldsController } from './fields.controller';
import { ConfigHistoryController } from './history.controller';
import { NumberingController } from './numbering.controller';
import { WorkflowsController } from './workflows.controller';

@Module({ controllers: [ConfigHistoryController, FieldsController, NumberingController, WorkflowsController] })
export class ConfigEngineModule {}
