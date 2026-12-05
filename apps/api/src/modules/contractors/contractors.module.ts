import { Module } from '@nestjs/common';
import { AttachmentsModule } from '../attachments/attachments.module';
import { ContractorDocumentsController } from './contractor-documents.controller';
import { ContractorFilesController } from './contractor-files.controller';
import { DocumentRequestsController } from './document-requests.controller';
import { ContractorsController } from './contractors.controller';
import { RfqController } from './rfq.controller';
import { RfqPortalController } from './rfq-portal.controller';
import { SiteVisitsController } from './site-visits.controller';
import { SiteVisitsPortalController } from './site-visits-portal.controller';

@Module({
  imports: [AttachmentsModule],
  controllers: [
    ContractorsController,
    ContractorDocumentsController,
    ContractorFilesController,
    DocumentRequestsController,
    RfqController,
    RfqPortalController,
    SiteVisitsController,
    SiteVisitsPortalController,
  ],
})
export class ContractorsModule {}
