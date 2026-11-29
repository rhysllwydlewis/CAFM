import { Module } from '@nestjs/common';
import { InspectionActionsController } from './inspection-actions.controller';
import { InspectionRoundsController } from './inspection-rounds.controller';
import { InspectionSchedulesController } from './inspection-schedules.controller';
import { InspectionTemplatesController } from './inspection-templates.controller';
import { InspectionsController } from './inspections.controller';

// The fixed paths (templates, schedules, actions, rounds) come before the controller that takes an id.
@Module({
  controllers: [
    InspectionTemplatesController,
    InspectionSchedulesController,
    InspectionActionsController,
    InspectionRoundsController,
    InspectionsController,
  ],
})
export class InspectionsModule {}
