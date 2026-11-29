import { Module } from '@nestjs/common';
import { InspectionTemplatesController } from './inspection-templates.controller';
import { InspectionsController } from './inspections.controller';

@Module({ controllers: [InspectionTemplatesController, InspectionsController] })
export class InspectionsModule {}
