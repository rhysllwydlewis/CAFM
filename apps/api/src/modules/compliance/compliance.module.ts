import { Module } from '@nestjs/common';
import { AttachmentsModule } from '../attachments/attachments.module';
import { ComplianceCertificateFilesController } from './compliance-certificate-files.controller';
import { ComplianceRemedialsController } from './compliance-remedials.controller';
import { ComplianceRequirementsController } from './compliance-requirements.controller';
import { ComplianceTypesController } from './compliance-types.controller';

@Module({
  imports: [AttachmentsModule],
  controllers: [
    ComplianceTypesController,
    ComplianceRequirementsController,
    ComplianceRemedialsController,
    ComplianceCertificateFilesController,
  ],
})
export class ComplianceModule {}
