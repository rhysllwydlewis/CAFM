import { Module } from '@nestjs/common';
import { AttachmentsModule } from '../attachments/attachments.module';
import { InspectionActionsController } from './inspection-actions.controller';
import { InspectionFilesController } from './inspection-files.controller';
import { InspectionRoundsController } from './inspection-rounds.controller';
import { InspectionSchedulesController } from './inspection-schedules.controller';
import { InspectionTemplatesController } from './inspection-templates.controller';
import { InspectionsController } from './inspections.controller';

// The fixed paths (templates, schedules, actions, rounds) come before the controllers that take an id.
@Module({
  imports: [AttachmentsModule],
  controllers: [
    InspectionTemplatesController,
    InspectionSchedulesController,
    InspectionActionsController,
    InspectionRoundsController,
    InspectionFilesController,
    InspectionsController,
  ],
})
export class InspectionsModule {}
