import { Module } from '@nestjs/common';
import { ComplianceRemedialsController } from './compliance-remedials.controller';
import { ComplianceRequirementsController } from './compliance-requirements.controller';
import { ComplianceTypesController } from './compliance-types.controller';

@Module({
  controllers: [ComplianceTypesController, ComplianceRequirementsController, ComplianceRemedialsController],
})
export class ComplianceModule {}
